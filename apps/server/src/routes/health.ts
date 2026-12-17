import type { FastifyInstance } from 'fastify';
import type { SqliteDatabase } from '../db/client.js';

export interface HealthRoutesOptions {
  sqlite: SqliteDatabase;
}

export async function healthRoutes(
  app: FastifyInstance,
  options: HealthRoutesOptions,
): Promise<void> {
  app.get('/api/health', { config: { public: true } }, async (_request, reply) => {
    try {
      options.sqlite.prepare('SELECT 1').get();
      return { status: 'ok', db: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'error', db: 'error' });
    }
  });
}
