import {
  batchAddKeywordsSchema,
  batchDeleteSchema,
  batchImportAnalyzeSchema,
  batchMonochromeConfirmSchema,
  batchMonochromePreviewSchema,
  batchMoveGroupSchema,
  copyAnalyzeSchema,
  copyCommitSchema,
  deleteIconQuerySchema,
  downloadSvgQuerySchema,
  draftSvgExportSchema,
  importAnalyzeSchema,
  importBatchCommitSchema,
  importCommitSchema,
  listIconsQuerySchema,
  monochromeConfirmSchema,
  replaceIconSchema,
  setIconModeSchema,
  transformIconSchema,
  transformResetSchema,
  updateIconSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { CopyIconsService } from './copy-service.js';
import type { IconsService } from './service.js';

export interface IconsRoutesOptions {
  iconsService: IconsService;
  copyIconsService?: CopyIconsService;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function iconsRoutes(
  app: FastifyInstance,
  options: IconsRoutesOptions,
): Promise<void> {
  const { iconsService, copyIconsService } = options;

  if (copyIconsService) {
    app.post<{ Params: { id: string } }>(
      '/api/projects/:id/copy/analyze',
      async (request) => {
        const input = parseInput(copyAnalyzeSchema, request.body);
        return copyIconsService.analyzeCopy(request.params.id, input);
      },
    );

    app.post<{ Params: { id: string } }>(
      '/api/projects/:id/copy/commit',
      async (request) => {
        const actor = requireAuthUser(request);
        const input = parseInput(copyCommitSchema, request.body);
        return copyIconsService.commitCopy(request.params.id, actor, input);
      },
    );
  }

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/imports/analyze',
    async (request) => {
      const body = request.body;
      if (isRecord(body) && Array.isArray(body.items)) {
        const input = parseInput(batchImportAnalyzeSchema, body);
        return { items: iconsService.analyzeImportBatch(request.params.id, input.items) };
      }
      const input = parseInput(importAnalyzeSchema, body);
      return { analysis: iconsService.analyzeImport(request.params.id, input) };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/imports/commit',
    async (request, reply) => {
      const actor = requireAuthUser(request);
      const body = request.body;
      if (isRecord(body) && Array.isArray(body.items)) {
        const input = parseInput(importBatchCommitSchema, body);
        const result = iconsService.commitImportBatch(request.params.id, actor, input.items);
        return reply.code(200).send(result);
      }
      const input = parseInput(importCommitSchema, body);
      const icon = iconsService.commitImport(request.params.id, actor, input);
      return reply.code(201).send({ icon });
    },
  );

  app.post<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/monochrome-preview',
    async (request) => {
      return iconsService.previewMonochrome(request.params.id, request.params.iconId);
    },
  );

  app.post<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/monochrome-confirm',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(monochromeConfirmSchema, request.body);
      return {
        icon: iconsService.confirmMonochrome(
          request.params.id,
          actor,
          request.params.iconId,
          input,
        ),
      };
    },
  );

  app.post<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/mode',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(setIconModeSchema, request.body);
      return {
        icon: iconsService.setIconMode(
          request.params.id,
          actor,
          request.params.iconId,
          input,
        ),
      };
    },
  );

  app.get<{ Params: { id: string } }>('/api/projects/:id/icons', async (request) => {
    const query = parseInput(listIconsQuerySchema, request.query);
    return iconsService.listIcons(request.params.id, query);
  });

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/icons/batch/move-group',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(batchMoveGroupSchema, request.body);
      return iconsService.moveGroupBatch(request.params.id, actor, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/icons/batch/add-keywords',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(batchAddKeywordsSchema, request.body);
      return iconsService.addKeywordsBatch(request.params.id, actor, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/icons/batch/delete-preview',
    async (request) => {
      const input = parseInput(batchDeleteSchema, request.body);
      return iconsService.previewDeleteBatch(request.params.id, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/icons/batch/delete',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(batchDeleteSchema, request.body);
      return iconsService.deleteBatch(request.params.id, actor, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/icons/batch/monochrome-preview',
    async (request) => {
      const input = parseInput(batchMonochromePreviewSchema, request.body);
      return iconsService.previewMonochromeBatch(request.params.id, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/icons/batch/monochrome-confirm',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(batchMonochromeConfirmSchema, request.body);
      return iconsService.confirmMonochromeBatch(request.params.id, actor, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/svg-export',
    async (request, reply) => {
      const input = parseInput(draftSvgExportSchema, request.body);
      const result = iconsService.exportDraftSvgs(request.params.id, input);
      return reply
        .type('application/zip')
        .header('Content-Disposition', `attachment; filename="${result.filename}"`)
        .send(Buffer.from(result.data));
    },
  );

  app.get<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/svg',
    async (request, reply) => {
      const query = parseInput(downloadSvgQuerySchema, request.query);
      const result = iconsService.getIconSvg(
        request.params.id,
        request.params.iconId,
        query.variant,
      );
      return reply
        .type('image/svg+xml; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${result.filename}"`)
        .send(result.svg);
    },
  );

  app.get<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId',
    async (request) => {
      return { icon: iconsService.getIcon(request.params.id, request.params.iconId) };
    },
  );

  app.patch<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(updateIconSchema, request.body);
      return {
        icon: iconsService.updateIcon(request.params.id, actor, request.params.iconId, input),
      };
    },
  );

  app.delete<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId',
    async (request, reply) => {
      const actor = requireAuthUser(request);
      const query = parseInput(deleteIconQuerySchema, request.query);
      iconsService.deleteIcon(
        request.params.id,
        actor,
        request.params.iconId,
        query.expectedVersion,
      );
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/replace',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(replaceIconSchema, request.body);
      return {
        icon: iconsService.replaceIcon(request.params.id, actor, request.params.iconId, input),
      };
    },
  );

  app.post<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/transform',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(transformIconSchema, request.body);
      return {
        icon: iconsService.updateTransform(
          request.params.id,
          actor,
          request.params.iconId,
          input,
        ),
      };
    },
  );

  app.post<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId/transform/reset',
    async (request) => {
      const actor = requireAuthUser(request);
      const input = parseInput(transformResetSchema, request.body);
      return {
        icon: iconsService.resetTransform(
          request.params.id,
          actor,
          request.params.iconId,
          input,
        ),
      };
    },
  );
}
