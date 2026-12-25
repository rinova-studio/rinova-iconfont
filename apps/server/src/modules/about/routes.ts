import { ERROR_CODES, markReleaseReadSchema } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../errors.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { AboutService } from './service.js';

export interface AboutRoutesOptions {
  aboutService: AboutService;
}

export async function aboutRoutes(
  app: FastifyInstance,
  options: AboutRoutesOptions,
): Promise<void> {
  const { aboutService } = options;

  app.get('/api/about/status', async (request) => {
    const user = requireAuthUser(request);
    if (!request.sessionId) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '该接口仅支持浏览器登录会话访问');
    }
    return aboutService.getStatus(user.id);
  });

  app.get('/api/about', async (request) => {
    const user = requireAuthUser(request);
    if (!request.sessionId) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '该接口仅支持浏览器登录会话访问');
    }
    return aboutService.getAbout(user.id);
  });

  app.post('/api/about/read', async (request) => {
    const user = requireAuthUser(request);
    if (!request.sessionId) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '该接口仅支持浏览器登录会话访问');
    }
    const input = parseInput(markReleaseReadSchema, request.body);
    return aboutService.markRead(user.id, input.version);
  });
}
