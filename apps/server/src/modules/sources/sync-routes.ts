import {
  offlineSyncSettingSchema,
  updateSourceScheduleSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config.js';
import type { OrmDatabase } from '../../db/client.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import { assertAdminActor } from './admin-service.js';
import { getOfflineSyncEnabled, setOfflineSyncEnabled } from './settings.js';
import type { SyncService } from './sync-service.js';

export interface SyncRoutesOptions {
  syncService: SyncService;
  orm?: OrmDatabase;
  config?: Pick<AppConfig, 'offlineMode'>;
}

export async function syncRoutes(
  app: FastifyInstance,
  options: SyncRoutesOptions,
): Promise<void> {
  const { syncService, orm, config } = options;

  if (orm) {
    app.get('/api/admin/settings/offline-sync', async (request) => {
      assertAdminActor(requireAuthUser(request));
      return {
        enabled: getOfflineSyncEnabled(orm),
        offlineMode: config?.offlineMode ?? false,
      };
    });

    app.put('/api/admin/settings/offline-sync', async (request) => {
      assertAdminActor(requireAuthUser(request));
      const input = parseInput(offlineSyncSettingSchema, request.body);
      const enabled = setOfflineSyncEnabled(orm, input.enabled);
      return {
        enabled,
        offlineMode: config?.offlineMode ?? false,
      };
    });
  }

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
