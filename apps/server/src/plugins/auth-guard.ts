import { ERROR_CODES, type AuthUser } from '@rinova/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import { SESSION_COOKIE_NAME } from '../modules/auth/session.js';
import type { AuthService } from '../modules/auth/service.js';
import type { TokensService } from '../modules/tokens/service.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    public?: boolean;
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
    sessionId: string | null;
    authKind: 'session' | 'token' | null;
  }
}

export interface AuthGuardOptions {
  authService: AuthService;
  tokensService?: TokensService;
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

function readBearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) {
    return undefined;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return match?.[1]?.trim() || undefined;
}

function isReadOnlyTokenRoute(method: string, pathname: string): boolean {
  if (pathname === '/api/mcp' && (method === 'POST' || method === 'GET')) {
    return true;
  }
  if (
    method === 'GET' &&
    /^\/api\/projects\/[^/]+\/releases\/[^/]+\/download$/.test(pathname)
  ) {
    return true;
  }
  return false;
}

export function registerAuthGuard(app: FastifyInstance, options: AuthGuardOptions): void {
  app.decorateRequest('authUser', null);
  app.decorateRequest('sessionId', null);
  app.decorateRequest('authKind', null);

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

    const bearer = readBearerToken(request.headers.authorization);
    if (bearer && options.tokensService) {
      const resolvedToken = options.tokensService.resolveToken(bearer);
      if (!resolvedToken) {
        request.authFailure = 'invalid_token';
        throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '访问令牌无效或已失效，请重新认证');
      }
      if (!resolvedToken.isActive) {
        request.authFailure = 'disabled_account';
        throw new AppError(401, ERROR_CODES.ACCOUNT_DISABLED, '账号已停用，无法访问');
      }
      if (!isReadOnlyTokenRoute(request.method.toUpperCase(), pathname)) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'MCP 只读令牌仅允许访问只读图标服务与版本包下载',
        );
      }
      request.authUser = resolvedToken.user;
      request.sessionId = null;
      request.authKind = 'token';
      return;
    }

    const token = readCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    if (!token) {
      request.authFailure = 'missing_credentials';
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
    }

    const userAgent =
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const resolved = options.authService.resolveSession(
      token,
      () => {
        request.authFailure = 'expired_session';
      },
      userAgent,
    );
    if (!resolved) {
      request.authFailure ??= 'invalid_session';
      throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
    }
    if (!resolved.isActive) {
      request.authFailure = 'disabled_account';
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
    request.authKind = 'session';
  });
}
