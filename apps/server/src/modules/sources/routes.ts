import {
  iconifyCompareSchema,
  iconifyPreviewSchema,
  sourceFetchIconsSchema,
  sourceSearchSchema,
  updateSearchScopeSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import { customUrlSourceRequestSchema, readUploadedFile } from './admin-routes.js';
import type { AdminSourcesService } from './admin-service.js';
import type { SourcesService } from './search-service.js';
import type { SyncService } from './sync-service.js';

export interface SourcesRoutesOptions {
  sourcesService: SourcesService;
  adminSourcesService?: AdminSourcesService;
  syncService?: SyncService;
  config?: Pick<AppConfig, 'maxUploadMb'>;
}

export async function sourcesRoutes(
  app: FastifyInstance,
  options: SourcesRoutesOptions,
): Promise<void> {
  const { sourcesService, adminSourcesService, syncService, config } = options;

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

  if (adminSourcesService) {
    app.post('/api/sources/iconify/preview', async (request) => {
      requireAuthUser(request);
      return adminSourcesService.previewIconify(parseInput(iconifyPreviewSchema, request.body));
    });

    app.post('/api/sources/iconify/compare', async (request) => {
      requireAuthUser(request);
      const { query } = parseInput(iconifyCompareSchema, request.body);
      return adminSourcesService.compareIconify(query);
    });

    app.get<{ Querystring: { q?: string } }>(
      '/api/sources/iconify/catalog',
      async (request) => {
        requireAuthUser(request);
        const query = typeof request.query.q === 'string' ? request.query.q : '';
        return adminSourcesService.getIconifyCatalog(query);
      },
    );

    app.post<{ Params: { prefix: string } }>(
      '/api/sources/iconify/:prefix/enable',
      async (request) => {
        requireAuthUser(request);
        const source = await adminSourcesService.enableIconifySource(request.params.prefix);
        return { source };
      },
    );

    if (syncService) {
      app.post<{ Params: { prefix: string } }>(
        '/api/sources/iconify/:prefix/sync',
        async (request) => {
          requireAuthUser(request);
          return adminSourcesService.syncIconifySourceByPrefix(
            request.params.prefix,
            syncService,
          );
        },
      );
    }

    app.post('/api/sources/custom-url', async (request, reply) => {
      requireAuthUser(request);
      const input = parseInput(customUrlSourceRequestSchema, request.body);
      const source = await adminSourcesService.addCustomUrlSource(input.baseUrl);
      return reply.code(201).send({ source });
    });

    if (config) {
      app.post('/api/sources/local-json', async (request, reply) => {
        requireAuthUser(request);
        const file = await readUploadedFile(request, config, '.json', '本地 JSON 图标库');
        const source = adminSourcesService.importLocalJsonSource(file.buffer);
        return reply.code(201).send({ source });
      });

      app.post('/api/sources/local-zip', async (request, reply) => {
        requireAuthUser(request);
        const file = await readUploadedFile(request, config, '.zip', '本地 ZIP 图标库');
        const source = adminSourcesService.importLocalZipSource(file.buffer);
        return reply.code(201).send({ source });
      });
    }
  }
}
