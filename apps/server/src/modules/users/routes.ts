import fs from 'node:fs';
import path from 'node:path';
import {
  ERROR_CODES,
  adminCreateUserSchema,
  changePasswordSchema,
  setUserStatusSchema,
  updateProfileSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config.js';
import { AppError } from '../../errors.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { getDataPaths } from '../../storage/paths.js';
import { parseInput } from '../../validation.js';
import { setSessionCookie } from '../auth/cookies.js';
import { AVATAR_MAX_BYTES, isSafeAvatarFilename, avatarContentType } from './avatar.js';
import type { UsersService } from './service.js';

export interface UsersRoutesOptions {
  config: AppConfig;
  usersService: UsersService;
}

export async function usersRoutes(
  app: FastifyInstance,
  options: UsersRoutesOptions,
): Promise<void> {
  const { config, usersService } = options;
  const paths = getDataPaths(config.dataDir);

  app.patch('/api/profile', async (request) => {
    const user = requireAuthUser(request);
    const input = parseInput(updateProfileSchema, request.body);
    return { user: usersService.updateProfile(user.id, input) };
  });

  app.post('/api/profile/avatar', async (request) => {
    const user = requireAuthUser(request);
    if (!request.isMultipart()) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请使用 multipart/form-data 上传头像');
    }

    let buffer: Buffer;
    try {
      const file = await request.file({ limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } });
      if (!file) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请选择头像文件');
      }
      if (file.fieldname !== 'avatar') {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请使用 avatar 字段上传头像');
      }
      buffer = await file.toBuffer();
      if (buffer.length > AVATAR_MAX_BYTES) {
        throw new AppError(413, ERROR_CODES.AVATAR_TOO_LARGE, '头像文件不能超过 1 MB');
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined;
      if (code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new AppError(413, ERROR_CODES.AVATAR_TOO_LARGE, '头像文件不能超过 1 MB');
      }
      throw error;
    }

    return { user: usersService.updateAvatar(user.id, buffer) };
  });

  app.delete('/api/profile/avatar', async (request) => {
    const user = requireAuthUser(request);
    return { user: usersService.removeAvatar(user.id) };
  });

  app.post('/api/profile/password', async (request, reply) => {
    const user = requireAuthUser(request);
    const input = parseInput(changePasswordSchema, request.body);
    const userAgent =
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const result = await usersService.changePassword(user.id, input, { userAgent });
    setSessionCookie(config, request, reply, result.token);
    return reply.code(200).send({ user: result.user });
  });

  app.get('/api/profile/sessions', async (request) => {
    const user = requireAuthUser(request);
    if (!request.sessionId) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '该接口仅支持浏览器登录会话访问');
    }
    return { sessions: usersService.listSessions(user.id, request.sessionId) };
  });

  app.delete<{ Params: { id: string } }>('/api/profile/sessions/:id', async (request, reply) => {
    const user = requireAuthUser(request);
    if (!request.sessionId) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '该接口仅支持浏览器登录会话访问');
    }
    usersService.revokeSession(user.id, request.sessionId, request.params.id);
    return reply.code(204).send();
  });

  app.get<{ Params: { filename: string } }>('/api/avatars/:filename', async (request, reply) => {
    const { filename } = request.params;
    const contentType = isSafeAvatarFilename(filename) ? avatarContentType(filename) : null;
    if (!contentType) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, '头像不存在');
    }
    const filePath = path.join(paths.avatarsDir, filename);
    if (!fs.existsSync(filePath)) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, '头像不存在');
    }
    return reply
      .type(contentType)
      .header('Cache-Control', 'private, max-age=86400')
      .send(fs.readFileSync(filePath));
  });

  app.get('/api/admin/users', async () => {
    return { users: usersService.listUsers() };
  });

  app.post('/api/admin/users', async (request, reply) => {
    const input = parseInput(adminCreateUserSchema, request.body);
    const result = await usersService.createUser(input);
    return reply.code(201).send(result);
  });

  app.patch<{ Params: { id: string } }>('/api/admin/users/:id/status', async (request) => {
    const user = requireAuthUser(request);
    const input = parseInput(setUserStatusSchema, request.body);
    return {
      user: usersService.setUserActive(user.id, request.params.id, input.isActive),
    };
  });

  app.post<{ Params: { id: string } }>(
    '/api/admin/users/:id/reset-password',
    async (request) => {
      return usersService.resetPassword(request.params.id);
    },
  );
}
