import { existsSync } from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ERROR_CODES } from '@rinova/shared';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { AppConfig } from './config.js';
import type { SqliteDatabase } from './db/client.js';
import { createDatabaseConnectionHolder } from './db/connection-holder.js';
import { AppError, errorBody } from './errors.js';
import { authRoutes } from './modules/auth/routes.js';
import { createAuthService } from './modules/auth/service.js';
import { backupsRoutes } from './modules/backups/routes.js';
import { createBackupsService } from './modules/backups/service.js';
import { createSiteBackupService, type SiteBackupHooks } from './modules/backups/site-backup.js';
import { groupsRoutes } from './modules/groups/routes.js';
import { createGroupsService } from './modules/groups/service.js';
import { iconsRoutes } from './modules/icons/routes.js';
import { createIconsService } from './modules/icons/service.js';
import { projectsRoutes } from './modules/projects/routes.js';
import { releasesRoutes } from './modules/releases/routes.js';
import { createReleasesService } from './modules/releases/service.js';
import { createProjectsService } from './modules/projects/service.js';
import { usersRoutes } from './modules/users/routes.js';
import { createUsersService } from './modules/users/service.js';
import { registerAuthGuard } from './plugins/auth-guard.js';
import { registerMaintenanceGuard } from './plugins/maintenance.js';
import { sourcesRoutes } from './modules/sources/routes.js';
import { adminSourcesRoutes } from './modules/sources/admin-routes.js';
import { createAdminSourcesService } from './modules/sources/admin-service.js';
import { createSourcesService } from './modules/sources/search-service.js';
import { syncRoutes } from './modules/sources/sync-routes.js';
import { createSyncService } from './modules/sources/sync-service.js';
import { createSyncScheduler } from './jobs/sync-scheduler.js';
import { getDataPaths } from './storage/paths.js';
import { healthRoutes } from './routes/health.js';

export interface BuildAppOptions {
  config: AppConfig;
  sqlite: SqliteDatabase;
  logger?: boolean;
  siteBackupHooks?: SiteBackupHooks;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { config } = options;
  const app = Fastify({
    logger: options.logger ?? true,
    trustProxy: config.trustProxy,
    bodyLimit: config.maxUploadMb * 1024 * 1024,
  });

  const databaseHolder = createDatabaseConnectionHolder(options.sqlite);
  const sqlite = databaseHolder.sqlite;
  const orm = databaseHolder.orm;
  app.decorate('databaseHolder', databaseHolder);
  const authService = createAuthService({ sqlite, orm, config });
  const usersService = createUsersService({ sqlite, orm, config });
  const dataPaths = getDataPaths(config.dataDir);
  const projectsService = createProjectsService({
    sqlite,
    orm,
    releasesDir: dataPaths.releasesDir,
  });
  const groupsService = createGroupsService({ sqlite, orm });
  const iconsService = createIconsService({ sqlite, orm });
  const releasesService = createReleasesService({ sqlite, orm, paths: dataPaths });
  const backupsService = createBackupsService({ sqlite, orm, paths: dataPaths });
  const sourcesService = createSourcesService({ sqlite, orm, config });
  const adminSourcesService = createAdminSourcesService({ sqlite, orm, config });
  const syncService = createSyncService({ sqlite, orm, config });
  const syncScheduler = createSyncScheduler({ orm, syncService });
  const siteBackupService = createSiteBackupService({
    config,
    paths: dataPaths,
    holder: databaseHolder,
    scheduler: syncScheduler,
    hooks: options.siteBackupHooks,
  });
  const hasProjectsTable = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'projects'")
    .get();
  if (hasProjectsTable) {
    sqlite.prepare('UPDATE projects SET is_publishing = 0 WHERE is_publishing = 1').run();
  }

  app.register(cookie);
  app.register(multipart, {
    limits: {
      fileSize: config.maxUploadMb * 1024 * 1024,
      files: 1,
      fields: 20,
      fieldSize: 64 * 1024,
      parts: 30,
    },
  });

  const serveStaticWeb = existsSync(path.join(config.webDistDir, 'index.html'));
  if (serveStaticWeb) {
    app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
    });
  }

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    const pathname = request.url.split('?')[0] ?? '';
    const isApiRequest = pathname === '/api' || pathname.startsWith('/api/');
    if (
      serveStaticWeb &&
      request.method === 'GET' &&
      !isApiRequest &&
      !pathname.startsWith('/assets/')
    ) {
      return reply.type('text/html; charset=utf-8').sendFile('index.html');
    }
    return reply.code(404).send(errorBody(ERROR_CODES.NOT_FOUND, '资源不存在'));
  });

  app.setErrorHandler((error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(errorBody(error.code, error.message, error.details));
    }

    if (error.validation) {
      return reply
        .code(400)
        .send(errorBody(ERROR_CODES.VALIDATION_ERROR, '请求参数不合法', error.validation));
    }

    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply
        .code(statusCode)
        .send(errorBody(error.code ?? ERROR_CODES.BAD_REQUEST, error.message));
    }

    request.log.error({ err: error }, '未处理的服务器错误');
    return reply.code(500).send(errorBody(ERROR_CODES.INTERNAL_ERROR, '服务器内部错误'));
  });

  registerMaintenanceGuard(app);
  registerAuthGuard(app, { authService });

  app.register(healthRoutes, { sqlite });
  app.register(authRoutes, { config, authService });
  app.register(usersRoutes, { config, usersService });
  app.register(projectsRoutes, { projectsService });
  app.register(groupsRoutes, { groupsService });
  app.register(iconsRoutes, { iconsService });
  app.register(releasesRoutes, { releasesService });
  app.register(backupsRoutes, { config, backupsService, siteBackupService });
  app.register(sourcesRoutes, { sourcesService, adminSourcesService, config });
  app.register(adminSourcesRoutes, { adminService: adminSourcesService, config });
  app.register(syncRoutes, { syncService, orm, config });
  syncScheduler.start();
  app.addHook('onClose', async () => {
    syncScheduler.stop();
  });

  return app;
}
