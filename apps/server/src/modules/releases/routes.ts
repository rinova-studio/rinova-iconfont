import {
  publishReleaseSchema,
  releaseDetailQuerySchema,
  releaseSvgExportSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { ReleasesService } from './service.js';

export interface ReleasesRoutesOptions {
  releasesService: ReleasesService;
}

export async function releasesRoutes(
  app: FastifyInstance,
  options: ReleasesRoutesOptions,
): Promise<void> {
  const { releasesService } = options;

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/releases/preview',
    async (request) => {
      return releasesService.previewRelease(request.params.id);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/releases',
    async (request, reply) => {
      const actor = requireAuthUser(request);
      const input = parseInput(publishReleaseSchema, request.body);
      const result = await releasesService.publishRelease(request.params.id, actor, input);
      return reply.code(201).send(result);
    },
  );

  app.get<{ Params: { id: string } }>('/api/projects/:id/releases', async (request) => {
    return releasesService.listReleases(request.params.id);
  });

  app.get<{ Params: { id: string; releaseId: string } }>(
    '/api/projects/:id/releases/:releaseId',
    async (request) => {
      const query = parseInput(releaseDetailQuerySchema, request.query);
      return releasesService.getRelease(request.params.id, request.params.releaseId, query);
    },
  );

  app.get<{ Params: { id: string; releaseId: string } }>(
    '/api/projects/:id/releases/:releaseId/download',
    async (request, reply) => {
      const result = releasesService.downloadReleaseZip(
        request.params.id,
        request.params.releaseId,
      );
      return reply
        .type('application/zip')
        .header('Content-Disposition', `attachment; filename="${result.filename}"`)
        .header('X-Content-SHA256', result.sha256)
        .send(result.data);
    },
  );

  app.post<{ Params: { id: string; releaseId: string } }>(
    '/api/projects/:id/releases/:releaseId/svg-export',
    async (request, reply) => {
      const input = parseInput(releaseSvgExportSchema, request.body);
      const result = releasesService.exportReleaseSvgs(
        request.params.id,
        request.params.releaseId,
        input,
      );
      return reply
        .type('application/zip')
        .header('Content-Disposition', `attachment; filename="${result.filename}"`)
        .send(Buffer.from(result.data));
    },
  );
}
