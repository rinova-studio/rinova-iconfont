import { ERROR_CODES, projectNameSchema } from '@rinova/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import { AppError } from '../../errors.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import { BACKUP_ERROR_CODES } from './codes.js';
import type { BackupImportInput, BackupsService } from './service.js';
import type { SiteBackupService } from './site-backup.js';

export interface BackupsRoutesOptions {
  config: AppConfig;
  backupsService: BackupsService;
  siteBackupService: SiteBackupService;
}

function emptyToUndefined(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

const idFieldSchema = z
  .string()
  .trim()
  .min(1, '标识不能为空')
  .max(64, '标识不能超过 64 个字符');

const nonNegativeIntFieldSchema = z.preprocess(
  (value) =>
    typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value,
  z.number().int('必须为非负整数').min(0, '必须为非负整数'),
);

const backupImportFieldsSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('new'),
    name: z.preprocess(emptyToUndefined, projectNameSchema.optional()),
    creatorId: z.preprocess(emptyToUndefined, idFieldSchema.optional()),
  }),
  z.object({
    mode: z.literal('overwrite'),
    projectId: z.preprocess(emptyToUndefined, idFieldSchema),
    expectedDraftRevision: nonNegativeIntFieldSchema,
    expectedReleaseCount: nonNegativeIntFieldSchema,
  }),
]);

const autoBackupListQuerySchema = z.object({
  kind: z.enum(['project', 'site']).optional(),
  projectId: z.preprocess(emptyToUndefined, idFieldSchema.optional()),
});

interface UploadedBackup {
  buffer: Buffer;
  fields: Record<string, string>;
}

async function readBackupUpload(
  request: FastifyRequest,
  config: AppConfig,
): Promise<UploadedBackup> {
  if (!request.isMultipart()) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      '请使用 multipart/form-data 上传备份文件',
    );
  }
  const fields: Record<string, string> = {};
  let buffer: Buffer | null = null;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'backup') {
          part.file.resume();
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            '请使用 backup 字段上传备份文件',
          );
        }
        if (buffer !== null) {
          part.file.resume();
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            '一次只能上传一个备份文件',
          );
        }
        buffer = await part.toBuffer();
      } else {
        fields[part.fieldname] =
          typeof part.value === 'string' ? part.value : String(part.value);
      }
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
      throw new AppError(
        413,
        BACKUP_ERROR_CODES.BACKUP_TOO_LARGE,
        `备份文件不能超过 ${config.maxUploadMb} MB`,
      );
    }
    if (
      code === 'FST_FILES_LIMIT' ||
      code === 'FST_FIELDS_LIMIT' ||
      code === 'FST_PARTS_LIMIT'
    ) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        '上传的表单内容不符合要求',
      );
    }
    throw error;
  }
  if (!buffer) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请选择备份文件');
  }
  return { buffer, fields };
}

export async function backupsRoutes(
  app: FastifyInstance,
  options: BackupsRoutesOptions,
): Promise<void> {
  const { config, backupsService, siteBackupService } = options;

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/backup/export',
    async (request, reply) => {
      const actor = requireAuthUser(request);
      const result = backupsService.exportProjectBackup(request.params.id, actor);
      return reply
        .type('application/zip')
        .header('Content-Disposition', `attachment; filename="${result.filename}"`)
        .send(result.data);
    },
  );

  app.post('/api/projects/backup/analyze', async (request) => {
    requireAuthUser(request);
    const upload = await readBackupUpload(request, config);
    return backupsService.analyzeBackup(upload.buffer);
  });

  app.post('/api/projects/backup/import', async (request, reply) => {
    const actor = requireAuthUser(request);
    const upload = await readBackupUpload(request, config);
    const fields = parseInput(backupImportFieldsSchema, upload.fields);
    const input: BackupImportInput = { mode: fields.mode };
    if (fields.mode === 'new') {
      if (fields.name !== undefined) {
        input.name = fields.name;
      }
      if (fields.creatorId !== undefined) {
        input.creatorId = fields.creatorId;
      }
    } else {
      input.projectId = fields.projectId;
      input.expectedDraftRevision = fields.expectedDraftRevision;
      input.expectedReleaseCount = fields.expectedReleaseCount;
    }
    const result = backupsService.importBackup(actor, upload.buffer, input);
    return reply.code(result.mode === 'new' ? 201 : 200).send(result);
  });

  app.post('/api/admin/site-backup/export', async (request, reply) => {
    const actor = requireAuthUser(request);
    const result = await siteBackupService.exportSiteBackup(actor);
    return reply
      .type('application/gzip')
      .header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .header('X-Content-SHA256', result.sha256)
      .header('X-Backup-Size', String(result.size))
      .send(result.data);
  });

  app.post('/api/admin/site-backup/analyze', async (request) => {
    requireAuthUser(request);
    const upload = await readBackupUpload(request, config);
    return siteBackupService.analyzeSiteBackup(upload.buffer);
  });

  app.post('/api/admin/site-backup/restore', async (request) => {
    const actor = requireAuthUser(request);
    const upload = await readBackupUpload(request, config);
    return siteBackupService.restoreSiteBackup(actor, upload.buffer, {
      sourceAutoBackupId: null,
    });
  });

  app.get('/api/admin/auto-backups', async (request) => {
    const query = parseInput(autoBackupListQuerySchema, request.query);
    return backupsService.listAutoBackups(query);
  });

  app.post<{ Params: { id: string } }>(
    '/api/admin/auto-backups/:id/restore',
    async (request) => {
      const actor = requireAuthUser(request);
      const entry = backupsService.getAutoBackupEntry(request.params.id);
      if (entry?.kind === 'site') {
        return siteBackupService.restoreSiteAutoBackup(request.params.id, actor);
      }
      return backupsService.restoreAutoBackup(request.params.id, actor);
    },
  );
}
