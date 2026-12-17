import { ERROR_CODES, loginSchema, setupSchema, type AuthUser } from '@rinova/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { AppConfig } from '../../config.js';
import { AppError } from '../../errors.js';
import { SESSION_COOKIE_NAME } from './session.js';
import type { AuthService } from './service.js';

export interface AuthRoutesOptions {
  config: AppConfig;
  authService: AuthService;
}

interface ValidationIssue {
  path: string;
  message: string;
}

function parseInput<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请求参数不合法', issues);
  }
  return result.data;
}

function isSecureRequest(config: AppConfig, request: FastifyRequest): boolean {
  if (config.publicOrigin) {
    return config.publicOrigin.startsWith('https://');
  }
  return request.protocol === 'https';
}

function baseCookieOptions(config: AppConfig, request: FastifyRequest) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: isSecureRequest(config, request),
  };
}

function setSessionCookie(
  config: AppConfig,
  request: FastifyRequest,
  reply: FastifyReply,
  token: string,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    ...baseCookieOptions(config, request),
    maxAge: config.sessionTtlHours * 60 * 60,
  });
}

function clearSessionCookie(
  config: AppConfig,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  reply.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions(config, request));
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
    const result = await authService.setupAdmin(input);
    setSessionCookie(config, request, reply, result.token);
    return reply.code(201).send({ user: result.user });
  });

  app.post('/api/auth/login', { config: { public: true } }, async (request, reply) => {
    const input = parseInput(loginSchema, request.body);
    const result = await authService.login(input);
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
