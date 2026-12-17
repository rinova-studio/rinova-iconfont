import {
  importAnalyzeSchema,
  importCommitSchema,
  listIconsQuerySchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { IconsService } from './service.js';

export interface IconsRoutesOptions {
  iconsService: IconsService;
}

export async function iconsRoutes(
  app: FastifyInstance,
  options: IconsRoutesOptions,
): Promise<void> {
  const { iconsService } = options;

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/imports/analyze',
    async (request) => {
      const input = parseInput(importAnalyzeSchema, request.body);
      return { analysis: iconsService.analyzeImport(request.params.id, input) };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/imports/commit',
    async (request, reply) => {
      const actor = requireAuthUser(request);
      const input = parseInput(importCommitSchema, request.body);
      const icon = iconsService.commitImport(request.params.id, actor, input);
      return reply.code(201).send({ icon });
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
