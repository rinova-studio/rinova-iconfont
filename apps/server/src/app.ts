import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ERROR_CODES, type PlatformReleaseNote } from '@rinova/shared';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { AppConfig } from './config.js';
import type { SqliteDatabase } from './db/client.js';
import { createDatabaseConnectionHolder } from './db/connection-holder.js';
import { registerDiagnostics } from './diagnostics.js';
import { AppError, errorBody } from './errors.js';
import { aboutRoutes } from './modules/about/routes.js';
import { createAboutService } from './modules/about/service.js';
import { aiConversationRoutes } from './modules/ai/conversation-routes.js';
import { createConversationsService } from './modules/ai/conversations.js';
import { aiRoutes } from './modules/ai/routes.js';
import { createAiService } from './modules/ai/service.js';
import { createTurnRunner } from './modules/ai/turns.js';
import type { AiFetchFn } from './modules/ai/provider.js';
import { authRoutes } from './modules/auth/routes.js';
import { createAuthService, type LoginBeforeCheck } from './modules/auth/service.js';
import { loginLogsRoutes } from './modules/login-logs/routes.js';
import {
  createLoginLogsCleanupScheduler,
  createLoginLogsService,
} from './modules/login-logs/service.js';
import { backupsRoutes } from './modules/backups/routes.js';
import { createBackupsService } from './modules/backups/service.js';
import { createSiteBackupService, type SiteBackupHooks } from './modules/backups/site-backup.js';
import { groupsRoutes } from './modules/groups/routes.js';
import { createGroupsService } from './modules/groups/service.js';
import { createCopyIconsService } from './modules/icons/copy-service.js';
import { iconsRoutes } from './modules/icons/routes.js';
import { createIconsService } from './modules/icons/service.js';
import { mcpRoutes } from './modules/mcp/routes.js';
import { createMcpService } from './modules/mcp/service.js';
import { createHomeGalleryService } from './modules/projects/home-gallery.js';
import { projectsRoutes } from './modules/projects/routes.js';
import { releasesRoutes } from './modules/releases/routes.js';
import { createReleasesService } from './modules/releases/service.js';
import { createProjectsService } from './modules/projects/service.js';
import { tokensRoutes } from './modules/tokens/routes.js';
import { createTokensService } from './modules/tokens/service.js';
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
import { resolveSessionSecret } from './storage/secret.js';
import { healthRoutes } from './routes/health.js';

export interface BuildAppOptions {
  config: AppConfig;
  sqlite: SqliteDatabase;
  logger?: boolean;
  siteBackupHooks?: SiteBackupHooks;
  aiFetchFn?: AiFetchFn;
  beforeLogin?: LoginBeforeCheck;
  loginLogsNow?: () => number;
  loginLogsCleanupIntervalMs?: number;
  aboutCurrentVersion?: string;
  aboutReleases?: readonly PlatformReleaseNote[];
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { config } = options;
  const app = Fastify({
    logger: options.logger ?? true,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    // Fastify 默认请求日志会写入完整 URL 和客户端地址。
    disableRequestLogging: true,
    trustProxy: config.trustProxy,
    bodyLimit: config.maxUploadMb * 1024 * 1024,
  });

  const databaseHolder = createDatabaseConnectionHolder(options.sqlite);
  const sqlite = databaseHolder.sqlite;
  const orm = databaseHolder.orm;
  app.decorate('databaseHolder', databaseHolder);
  const loginLogsService = createLoginLogsService({
    orm,
    now: options.loginLogsNow,
  });
  const loginLogsCleanupScheduler = createLoginLogsCleanupScheduler({
    loginLogsService,
    intervalMs: options.loginLogsCleanupIntervalMs,
    now: options.loginLogsNow,
    onError: (error) => {
      app.log.warn({ err: error }, '登录日志定期清理失败');
    },
  });
  const authService = createAuthService({
    sqlite,
    orm,
    config,
    loginLogsService,
    beforeLogin: options.beforeLogin,
  });
  const tokensService = createTokensService({ sqlite, orm });
  const usersService = createUsersService({ sqlite, orm, config });
  const aboutService = createAboutService({
    orm,
    currentVersion: options.aboutCurrentVersion,
    releases: options.aboutReleases,
  });
  const dataPaths = getDataPaths(config.dataDir);
  const appSecret = resolveSessionSecret(config.dataDir, config.sessionSecret);
  const projectsService = createProjectsService({
    sqlite,
    orm,
    releasesDir: dataPaths.releasesDir,
  });
  const homeGalleryService = createHomeGalleryService({ orm });
  const groupsService = createGroupsService({ sqlite, orm });
  const iconsService = createIconsService({ sqlite, orm });
  const copyIconsService = createCopyIconsService({ sqlite, orm });
  const releasesService = createReleasesService({ sqlite, orm, paths: dataPaths });
  const aiService = createAiService({
    sqlite,
    orm,
    secret: appSecret,
    fetchFn: options.aiFetchFn,
  });
  const conversations = createConversationsService({ sqlite, orm, iconsService });
  const turnRunner = createTurnRunner({ aiService, conversations });
  const mcpService = createMcpService({
    orm,
    paths: dataPaths,
    publicOrigin: config.publicOrigin,
  });
  const backupsService = createBackupsService({ sqlite, orm, paths: dataPaths });
  const sourcesService = createSourcesService({ sqlite, orm, config });
  const adminSourcesService = createAdminSourcesService({ sqlite, orm, config });
  const syncService = createSyncService({ sqlite, orm, config });
  const syncScheduler = createSyncScheduler({ orm, syncService });
  const backgroundScheduler = {
    start() {
      syncScheduler.start();
      loginLogsCleanupScheduler.start();
    },
    stop() {
      syncScheduler.stop();
      loginLogsCleanupScheduler.stop();
    },
    isRunning() {
      return syncScheduler.isRunning() || loginLogsCleanupScheduler.isRunning();
    },
  };
  const siteBackupService = createSiteBackupService({
    config,
    paths: dataPaths,
    holder: databaseHolder,
    scheduler: backgroundScheduler,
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

    request.log.error({ statusCode: 500 }, '未处理的服务器错误');
    return reply.code(500).send(errorBody(ERROR_CODES.INTERNAL_ERROR, '服务器内部错误'));
  });

  registerDiagnostics(app, config.dataDir);
  registerMaintenanceGuard(app);
  registerAuthGuard(app, { authService, tokensService });

  app.register(healthRoutes, { sqlite });
  app.register(aboutRoutes, { aboutService });
  app.register(authRoutes, { config, authService });
  app.register(loginLogsRoutes, { loginLogsService });
  app.register(tokensRoutes, { tokensService });
  app.register(usersRoutes, { config, usersService });
  app.register(projectsRoutes, { projectsService, homeGalleryService });
  app.register(groupsRoutes, { groupsService });
  app.register(iconsRoutes, { iconsService, copyIconsService });
  app.register(releasesRoutes, { releasesService });
  app.register(aiRoutes, { aiService, turnRunner });
  app.register(aiConversationRoutes, { conversations });
  app.register(mcpRoutes, { mcpService });
  app.register(backupsRoutes, { config, backupsService, siteBackupService });
  app.register(sourcesRoutes, { sourcesService, adminSourcesService, syncService, config });
  app.register(adminSourcesRoutes, { adminService: adminSourcesService, config });
  app.register(syncRoutes, { syncService, orm, config });
  backgroundScheduler.start();
  app.addHook('onClose', async () => {
    backgroundScheduler.stop();
  });

  return app;
}
