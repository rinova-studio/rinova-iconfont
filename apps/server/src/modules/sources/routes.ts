import {
  sourceFetchIconsSchema,
  sourceSearchSchema,
  updateSearchScopeSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { SourcesService } from './search-service.js';

export interface SourcesRoutesOptions {
  sourcesService: SourcesService;
}

export async function sourcesRoutes(
  app: FastifyInstance,
  options: SourcesRoutesOptions,
): Promise<void> {
  const { sourcesService } = options;

  app.get('/api/sources', async (request) => {
    const actor = requireAuthUser(request);
    return sourcesService.listMemberSources(actor.id);
  });

  app.get('/api/sources/my-scope', async (request) => {
    const actor = requireAuthUser(request);
    return sourcesService.getScope(actor.id);
  });

  app.put('/api/sources/my-scope', async (request) => {
    const actor = requireAuthUser(request);
    const input = parseInput(updateSearchScopeSchema, request.body);
    return sourcesService.updateScope(actor.id, input);
  });

  app.post('/api/sources/search', async (request) => {
    const actor = requireAuthUser(request);
    const input = parseInput(sourceSearchSchema, request.body);
    return sourcesService.search(actor.id, input);
  });

  app.post('/api/sources/fetch-icons', async (request) => {
    const actor = requireAuthUser(request);
    void actor;
    const input = parseInput(sourceFetchIconsSchema, request.body);
    return sourcesService.fetchIcons(input);
  });
}
