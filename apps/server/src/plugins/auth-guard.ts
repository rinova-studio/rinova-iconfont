import { ERROR_CODES, type AuthUser } from '@rinova/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import { SESSION_COOKIE_NAME } from '../modules/auth/session.js';
import type { AuthService } from '../modules/auth/service.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    public?: boolean;
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
    sessionId: string | null;
  }
}

export interface AuthGuardOptions {
  authService: AuthService;
}

export function requireAuthUser(request: FastifyRequest): AuthUser {
  if (!request.authUser) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
  }
  return request.authUser;
}

function readCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() !== name) {
      continue;
    }
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function registerAuthGuard(app: FastifyInstance, options: AuthGuardOptions): void {
  app.decorateRequest('authUser', null);
  app.decorateRequest('sessionId', null);

  app.addHook('onRequest', async (request: FastifyRequest, _reply: FastifyReply) => {
    if (request.routeOptions.config?.public === true) {
      return;
    }
    if (request.is404) {
      return;
    }
    const pathname = request.url.split('?')[0] ?? '';
    if (!pathname.startsWith('/api/')) {
      return;
    }

    const token = readCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    if (!token) {
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
    }

    const resolved = options.authService.resolveSession(token);
    if (!resolved) {
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
    }
    if (!resolved.isActive) {
      throw new AppError(401, ERROR_CODES.ACCOUNT_DISABLED, '账号已停用，无法访问');
    }

    if (
      (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) &&
      resolved.user.role !== 'admin'
    ) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '需要管理员权限');
    }

    request.authUser = resolved.user;
    request.sessionId = resolved.sessionId;
  });
}
