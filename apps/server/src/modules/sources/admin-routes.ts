import { ERROR_CODES, updateIconSourceSchema } from '@rinova/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import { AppError } from '../../errors.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import { assertAdminActor, type AdminSourcesService } from './admin-service.js';
import { SOURCE_ADMIN_ERROR_CODES } from './custom-source.js';

const CUSTOM_URL_BASE_MESSAGE = '请输入有效的 http 或 https 图标库地址';

export const customUrlSourceRequestSchema = z.object({
  baseUrl: z
    .string()
    .trim()
    .min(1, '请填写图标库地址')
    .max(2000, '图标库地址不能超过 2000 个字符')
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          (url.protocol === 'http:' || url.protocol === 'https:') &&
          url.username === '' &&
          url.password === ''
        );
      } catch {
        return false;
      }
    }, CUSTOM_URL_BASE_MESSAGE),
});

export interface AdminSourcesRoutesOptions {
  adminService: AdminSourcesService;
  config: Pick<AppConfig, 'maxUploadMb'>;
}

interface UploadedFile {
  filename: string;
  buffer: Buffer;
}

export async function readUploadedFile(
  request: FastifyRequest,
  config: Pick<AppConfig, 'maxUploadMb'>,
  requiredExtension: '.json' | '.zip',
  label: string,
): Promise<UploadedFile> {
  if (!request.isMultipart()) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `请使用 multipart/form-data 上传${label}文件`,
    );
  }
  const maxUploadMb = Math.max(1, config.maxUploadMb);
  const maxBytes = maxUploadMb * 1024 * 1024;
  let filename = '';
  let buffer: Buffer;
  try {
    const file = await request.file({
      limits: { fileSize: maxBytes, files: 1 },
    });
    if (!file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请选择要上传的文件');
    }
    if (file.fieldname !== 'file') {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        '请使用 file 字段上传图标库文件',
      );
    }
    filename = file.filename ?? '';
    if (!filename.toLowerCase().endsWith(requiredExtension)) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `${label}仅支持 ${requiredExtension} 文件`,
      );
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
      throw new AppError(
        413,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_UPLOAD_TOO_LARGE,
        `图标库文件不能超过 ${maxUploadMb} MB`,
        { maxUploadMb },
      );
    }
    if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT') {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        '一次只能上传一个图标库文件',
      );
    }
    throw error;
  }
  if (buffer.byteLength > maxBytes) {
    throw new AppError(
      413,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_UPLOAD_TOO_LARGE,
      `图标库文件不能超过 ${maxUploadMb} MB`,
      { maxUploadMb },
    );
  }
  if (buffer.byteLength === 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '上传的文件为空');
  }
  return { filename, buffer };
}

export async function adminSourcesRoutes(
  app: FastifyInstance,
  options: AdminSourcesRoutesOptions,
): Promise<void> {
  const { adminService, config } = options;

  function requireAdmin(request: FastifyRequest) {
    const actor = requireAuthUser(request);
    assertAdminActor(actor);
    return actor;
  }

  app.get('/api/admin/sources', async (request) => {
    requireAdmin(request);
    return adminService.listAdminSources();
  });

  app.get<{ Querystring: { q?: string } }>(
    '/api/admin/sources/iconify/catalog',
    async (request) => {
      requireAdmin(request);
      const query = typeof request.query.q === 'string' ? request.query.q : '';
      return adminService.getIconifyCatalog(query);
    },
  );

  app.post<{ Params: { prefix: string } }>(
    '/api/admin/sources/iconify/:prefix/enable',
    async (request) => {
      requireAdmin(request);
      const source = await adminService.enableIconifySource(request.params.prefix);
      return { source };
    },
  );

  app.post('/api/admin/sources/custom-url', async (request, reply) => {
    requireAdmin(request);
    const input = parseInput(customUrlSourceRequestSchema, request.body);
    const source = await adminService.addCustomUrlSource(input.baseUrl);
    return reply.code(201).send({ source });
  });

  app.post('/api/admin/sources/local-json', async (request, reply) => {
    requireAdmin(request);
    const file = await readUploadedFile(request, config, '.json', '本地 JSON 图标库');
    const source = adminService.importLocalJsonSource(file.buffer);
    return reply.code(201).send({ source });
  });

  app.post('/api/admin/sources/local-zip', async (request, reply) => {
    requireAdmin(request);
    const file = await readUploadedFile(request, config, '.zip', '本地 ZIP 图标库');
    const source = adminService.importLocalZipSource(file.buffer);
    return reply.code(201).send({ source });
  });

  app.patch<{ Params: { id: string } }>('/api/admin/sources/:id', async (request) => {
    requireAdmin(request);
    const input = parseInput(updateIconSourceSchema, request.body);
    const source = adminService.updateSource(request.params.id, input);
    return { source };
  });
}
