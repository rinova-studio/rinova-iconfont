import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { defaultMigrationsDir } from '../config.js';
import { createOrm, type SqliteDatabase } from './client.js';

export function runMigrations(
  sqlite: SqliteDatabase,
  migrationsDir: string = defaultMigrationsDir,
): void {
  migrate(createOrm(sqlite), { migrationsFolder: path.resolve(migrationsDir) });
}
