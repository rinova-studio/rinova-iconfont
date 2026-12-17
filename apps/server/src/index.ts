import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openSqliteDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { recoverInterruptedSiteRestore } from './modules/backups/site-backup.js';
import { initDataDirs } from './storage/paths.js';
import { resolveSessionSecret } from './storage/secret.js';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const paths = initDataDirs(config.dataDir);
  recoverInterruptedSiteRestore(paths);
  const sessionSecret = resolveSessionSecret(config.dataDir, config.sessionSecret);
  const sqlite = openSqliteDatabase(paths.dbFile);
  runMigrations(sqlite, config.migrationsDir);

  const app = buildApp({ config: { ...config, sessionSecret }, sqlite });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, '正在关闭服务');
    void app.close().finally(() => {
      app.databaseHolder.closeCurrent();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await app.listen({ port: config.port, host: config.host });
  } catch (error) {
    app.log.error(error);
    app.databaseHolder.closeCurrent();
    process.exit(1);
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
