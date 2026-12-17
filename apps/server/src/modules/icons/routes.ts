import {
  batchImportAnalyzeSchema,
  importAnalyzeSchema,
  importBatchCommitSchema,
  importCommitSchema,
  listIconsQuerySchema,
  monochromeConfirmSchema,
  setIconModeSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { IconsService } from './service.js';

export interface IconsRoutesOptions {
  iconsService: IconsService;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function iconsRoutes(
  app: FastifyInstance,
  options: IconsRoutesOptions,
): Promise<void> {
  const { iconsService } = options;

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

  app.get<{ Params: { id: string; iconId: string } }>(
    '/api/projects/:id/icons/:iconId',
    async (request) => {
      return { icon: iconsService.getIcon(request.params.id, request.params.iconId) };
    },
  );
}
