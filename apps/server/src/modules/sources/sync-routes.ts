import { updateSourceScheduleSchema } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { parseInput } from '../../validation.js';
import type { SyncService } from './sync-service.js';

export interface SyncRoutesOptions {
  syncService: SyncService;
}

export async function syncRoutes(
  app: FastifyInstance,
  options: SyncRoutesOptions,
): Promise<void> {
  const { syncService } = options;

  app.post<{ Params: { id: string } }>('/api/admin/sources/:id/sync', async (request) => {
    return syncService.syncIconifySource(request.params.id);
  });

  app.put<{ Params: { id: string } }>(
    '/api/admin/sources/:id/schedule',
    async (request) => {
      const input = parseInput(updateSourceScheduleSchema, request.body);
      const source = syncService.updateSchedule(request.params.id, input);
      return { source };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/admin/sources/:id/sync-status',
    async (request) => {
      return syncService.getSyncStatus(request.params.id);
    },
  );
}
