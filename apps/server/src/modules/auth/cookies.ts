import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config.js';
import { SESSION_COOKIE_NAME } from './session.js';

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

export function setSessionCookie(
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

export function clearSessionCookie(
  config: AppConfig,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  reply.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions(config, request));
}
