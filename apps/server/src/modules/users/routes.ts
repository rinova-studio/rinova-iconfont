import fs from 'node:fs';
import path from 'node:path';
import {
  ERROR_CODES,
  adminCreateUserSchema,
  changePasswordSchema,
  setUserStatusSchema,
  updateProfileSchema,
  type AuthUser,
} from '@rinova/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config.js';
import { AppError } from '../../errors.js';
import { getDataPaths } from '../../storage/paths.js';
import { parseInput } from '../../validation.js';
import { setSessionCookie } from '../auth/cookies.js';
import { isSafeAvatarFilename, avatarContentType } from './avatar.js';
import type { UsersService } from './service.js';

export interface UsersRoutesOptions {
  config: AppConfig;
  usersService: UsersService;
}

function requireUser(request: FastifyRequest): AuthUser {
  if (!request.authUser) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, '未登录或会话已过期');
  }
  return request.authUser;
}

export async function usersRoutes(
  app: FastifyInstance,
  options: UsersRoutesOptions,
): Promise<void> {
  const { config, usersService } = options;
  const paths = getDataPaths(config.dataDir);

  app.patch('/api/profile', async (request) => {
    const user = requireUser(request);
    const input = parseInput(updateProfileSchema, request.body);
    return { user: usersService.updateProfile(user.id, input) };
  });

  app.post('/api/profile/avatar', async (request) => {
    const user = requireUser(request);
    if (!request.isMultipart()) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请使用 multipart/form-data 上传头像');
    }

    let buffer: Buffer;
    try {
      const file = await request.file();
      if (!file) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请选择头像文件');
      }
      if (file.fieldname !== 'avatar') {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请使用 avatar 字段上传头像');
      }
      buffer = await file.toBuffer();
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined;
      if (code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new AppError(413, ERROR_CODES.AVATAR_TOO_LARGE, '头像文件不能超过 2 MB');
      }
      throw error;
    }

    return { user: usersService.updateAvatar(user.id, buffer) };
  });

  app.post('/api/profile/password', async (request, reply) => {
    const user = requireUser(request);
    const input = parseInput(changePasswordSchema, request.body);
    const result = await usersService.changePassword(user.id, input);
    setSessionCookie(config, request, reply, result.token);
    return reply.code(200).send({ user: result.user });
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
    const user = requireUser(request);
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
