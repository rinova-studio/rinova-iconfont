import { ERROR_CODES, loginSchema, setupSchema, type AuthUser } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config.js';
import { AppError } from '../../errors.js';
import { parseInput } from '../../validation.js';
import { clearSessionCookie, setSessionCookie } from './cookies.js';
import type { AuthService } from './service.js';

export interface AuthRoutesOptions {
  config: AppConfig;
  authService: AuthService;
}

export async function authRoutes(
  app: FastifyInstance,
  options: AuthRoutesOptions,
): Promise<void> {
  const { config, authService } = options;

  app.get('/api/auth/status', { config: { public: true } }, async () => {
    return { initialized: authService.isInitialized() };
  });

  app.post('/api/auth/setup', { config: { public: true } }, async (request, reply) => {
    const input = parseInput(setupSchema, request.body);
    const userAgent = typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const result = await authService.setupAdmin(input, { userAgent });
    setSessionCookie(config, request, reply, result.token);
    return reply.code(201).send({ user: result.user });
  });

  app.post('/api/auth/login', { config: { public: true } }, async (request, reply) => {
    const input = parseInput(loginSchema, request.body);
    const userAgent = typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const ipAddress = typeof request.ip === 'string' ? request.ip : undefined;
    const result = await authService.login(input, { userAgent, ipAddress });
    setSessionCookie(config, request, reply, result.token);
    return reply.code(200).send({ user: result.user });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    if (request.sessionId) {
      authService.logout(request.sessionId);
    }
    clearSessionCookie(config, request, reply);
    return reply.code(204).send();
  });

  app.get('/api/auth/me', async (request) => {
    if (!request.authUser) {
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
    }
    const user: AuthUser = request.authUser;
    return { user };
  });
}
