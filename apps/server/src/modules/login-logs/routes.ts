import { loginLogsQuerySchema } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { parseInput } from '../../validation.js';
import type { LoginLogsService } from './service.js';

export interface LoginLogsRoutesOptions {
  loginLogsService: LoginLogsService;
}

export async function loginLogsRoutes(
  app: FastifyInstance,
  options: LoginLogsRoutesOptions,
): Promise<void> {
  const { loginLogsService } = options;

  app.get('/api/admin/login-logs', async (request) => {
    const query = parseInput(loginLogsQuerySchema, request.query ?? {});
    return loginLogsService.listLogs(query);
  });
}
