import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { AppConfig } from './config.js';
import type { SqliteDatabase } from './db/client.js';
import { AppError, errorBody } from './errors.js';
import { healthRoutes } from './routes/health.js';

export interface BuildAppOptions {
  config: AppConfig;
  sqlite: SqliteDatabase;
  logger?: boolean;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { config, sqlite } = options;
  const app = Fastify({
    logger: options.logger ?? true,
    trustProxy: config.trustProxy,
    bodyLimit: config.maxUploadMb * 1024 * 1024,
  });

  app.setNotFoundHandler((_request: FastifyRequest, reply: FastifyReply) => {
    return reply.code(404).send(errorBody('NOT_FOUND', '资源不存在'));
  });

  app.setErrorHandler((error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(errorBody(error.code, error.message, error.details));
    }

    if (error.validation) {
      return reply.code(400).send(errorBody('VALIDATION_ERROR', '请求参数不合法', error.validation));
    }

    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send(errorBody(error.code ?? 'BAD_REQUEST', error.message));
    }

    request.log.error({ err: error }, '未处理的服务器错误');
    return reply.code(500).send(errorBody('INTERNAL_ERROR', '服务器内部错误'));
  });

  app.register(healthRoutes, { sqlite });

  return app;
}
