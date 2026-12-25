import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createOrm,
  openSqliteDatabase,
  type OrmDatabase,
  type SqliteDatabase,
} from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { errorBody, AppError } from '@src/server/errors.js';
import { createSourceRecord } from '@src/server/modules/sources/repository.js';
import {
  createSyncService,
  SYNC_SCHEDULE_CRON,
  SYNC_SCHEDULE_FREQUENCY_MS,
  type SyncService,
  type SyncServiceOptions,
} from '@src/server/modules/sources/sync-service.js';
import { syncRoutes } from '@src/server/modules/sources/sync-routes.js';

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;
let app: FastifyInstance | null;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-sync-routes-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  orm = createOrm(sqlite);
  app = null;
});

afterEach(async () => {
  if (app) {
    await app.close();
    app = null;
  }
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fetchUrl(input: FetchInput): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function createIconifyServer(options: {
  prefix: string;
  icons: Record<string, { body: string }>;
}): { fetchImpl: typeof fetch; requests: string[] } {
  const requests: string[] = [];
  const fetchImpl = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
    void init;
    const urlString = fetchUrl(input);
    requests.push(urlString);
    const url = new URL(urlString);
    if (url.pathname === '/collection') {
      const names = Object.keys(options.icons);
      return jsonResponse({
        prefix: options.prefix,
        total: names.length,
        uncategorized: names,
        hidden: [],
        aliases: {},
      });
    }
    if (url.pathname === `/${encodeURIComponent(options.prefix)}.json`) {
      const names = (url.searchParams.get('icons') ?? '').split(',').filter(Boolean);
      const payload: Record<string, { body: string }> = {};
      for (const name of names) {
        const icon = options.icons[name];
        if (icon) {
          payload[name] = icon;
        }
      }
      return jsonResponse({
        prefix: options.prefix,
        width: 24,
        height: 24,
        icons: payload,
        aliases: {},
      });
    }
    return jsonResponse({ error: 'not found' }, 404);
  }) as typeof fetch;
  return { fetchImpl, requests };
}

function makeService(
  fetchImpl: typeof fetch,
  extra: Partial<SyncServiceOptions> = {},
): SyncService {
  return createSyncService({
    sqlite,
    orm,
    config: { offlineMode: false },
    apiBaseUrl: 'https://api.iconify.test',
    timeoutMs: 1000,
    batchSize: 200,
    retryDelayMs: 0,
    fetchImpl,
    ...extra,
  });
}

async function createTestApp(syncService: SyncService): Promise<FastifyInstance> {
  const instance = Fastify({ logger: false });
  instance.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof AppError) {
      return reply
        .code(error.statusCode)
        .send(errorBody(error.code, error.message, error.details));
    }
    if (error.validation) {
      return reply
        .code(400)
        .send(errorBody('VALIDATION_ERROR', '请求参数不合法', error.validation));
    }
    return reply.code(500).send(errorBody('INTERNAL_ERROR', '服务器内部错误'));
  });
  instance.register(syncRoutes, { syncService });
  await instance.ready();
  return instance;
}

function seedIconifySource(
  id: string,
  options: { prefix?: string; enabled?: boolean } = {},
): string {
  const prefix = options.prefix ?? 'lucide';
  const source = createSourceRecord(orm, {
    id,
    kind: 'iconify',
    code: `iconify:${prefix}:${id}`,
    name: `Iconify ${prefix}`,
    author: 'Lucide Contributors',
    license: 'ISC',
    licenseUrl: 'https://example.com/license',
    homepageUrl: 'https://example.com/source',
    enabled: options.enabled ?? true,
    isDefaultScope: false,
    config: { prefix },
    now: 1000,
  });
  return source.id;
}

const HOUSE_BODY = '<path d="M2 2h20v20H2z"/>';

describe('syncRoutes', () => {
  it('triggers manual sync and returns 200 with recorded source state', async () => {
    const sourceId = seedIconifySource('route-sync');
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });
    app = await createTestApp(service);

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/sources/${sourceId}/sync`,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      source: { localSynced: boolean; activeSnapshotVer: number; iconCount: number; lastSyncStatus: string };
      success: boolean;
      error: string | null;
    };
    expect(body.success).toBe(true);
    expect(body.error).toBeNull();
    expect(body.source.localSynced).toBe(true);
    expect(body.source.activeSnapshotVer).toBe(1);
    expect(body.source.iconCount).toBe(1);
    expect(body.source.lastSyncStatus).toBe('success');

    const missing = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/missing-id/sync',
    });
    expect(missing.statusCode).toBe(404);
    const missingBody = missing.json() as { error: { code: string } };
    expect(missingBody.error.code).toBe('SOURCE_NOT_FOUND');

    const localSource = createSourceRecord(orm, {
      id: 'route-local',
      kind: 'local_json',
      code: 'local:route',
      name: '本地图标库',
      author: 'Team',
      license: 'MIT',
      localSynced: true,
      activeSnapshotVer: 1,
      now: 1000,
    });
    const unsupported = await app.inject({
      method: 'POST',
      url: `/api/admin/sources/${localSource.id}/sync`,
    });
    expect(unsupported.statusCode).toBe(400);
    const unsupportedBody = unsupported.json() as { error: { code: string } };
    expect(unsupportedBody.error.code).toBe('SOURCE_NOT_SUPPORTED');
  });

  it('returns 200 with success false and error message when a sync fails and is recorded', async () => {
    const sourceId = seedIconifySource('route-offline');
    let fetchCalls = 0;
    const spyFetch = (async (): Promise<Response> => {
      fetchCalls += 1;
      return jsonResponse({}, 500);
    }) as typeof fetch;
    const service = makeService(spyFetch, {
      config: { offlineMode: true },
      now: () => 5000,
    });
    app = await createTestApp(service);

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/sources/${sourceId}/sync`,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      source: { localSynced: boolean; lastSyncStatus: string; lastSyncError: string | null };
      success: boolean;
      error: string | null;
    };
    expect(body.success).toBe(false);
    expect(body.error).toContain('离线模式');
    expect(body.source.localSynced).toBe(false);
    expect(body.source.lastSyncStatus).toBe('failed');
    expect(body.source.lastSyncError).toContain('离线模式');
    expect(fetchCalls).toBe(0);
  });

  it('updates schedule and queries sync status', async () => {
    const sourceId = seedIconifySource('route-schedule');
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });
    app = await createTestApp(service);

    const beforeSync = await app.inject({
      method: 'PUT',
      url: `/api/admin/sources/${sourceId}/schedule`,
      payload: { enabled: true, frequency: 'hourly' },
    });
    expect(beforeSync.statusCode).toBe(400);
    const beforeBody = beforeSync.json() as { error: { code: string } };
    expect(beforeBody.error.code).toBe('SYNC_SCHEDULE_NOT_ALLOWED');

    const syncResponse = await app.inject({
      method: 'POST',
      url: `/api/admin/sources/${sourceId}/sync`,
    });
    expect(syncResponse.statusCode).toBe(200);

    const invalidBody = await app.inject({
      method: 'PUT',
      url: `/api/admin/sources/${sourceId}/schedule`,
      payload: { enabled: 'yes' },
    });
    expect(invalidBody.statusCode).toBe(400);
    const invalidBodyJson = invalidBody.json() as { error: { code: string } };
    expect(invalidBodyJson.error.code).toBe('VALIDATION_ERROR');

    const invalidFrequency = await app.inject({
      method: 'PUT',
      url: `/api/admin/sources/${sourceId}/schedule`,
      payload: { enabled: true, frequency: 'monthly' },
    });
    expect(invalidFrequency.statusCode).toBe(400);
    const invalidFrequencyJson = invalidFrequency.json() as { error: { code: string } };
    expect(invalidFrequencyJson.error.code).toBe('VALIDATION_ERROR');

    const missingSchedule = await app.inject({
      method: 'PUT',
      url: '/api/admin/sources/missing-id/schedule',
      payload: { enabled: true, frequency: 'hourly' },
    });
    expect(missingSchedule.statusCode).toBe(404);
    const missingScheduleJson = missingSchedule.json() as { error: { code: string } };
    expect(missingScheduleJson.error.code).toBe('SOURCE_NOT_FOUND');

    const enabled = await app.inject({
      method: 'PUT',
      url: `/api/admin/sources/${sourceId}/schedule`,
      payload: { enabled: true, frequency: 'daily' },
    });
    expect(enabled.statusCode).toBe(200);
    const enabledBody = enabled.json() as {
      source: {
        syncScheduleEnabled: boolean;
        nextSyncAt: number | null;
        syncCronExpr: string | null;
        config: Record<string, unknown>;
        localSynced: boolean;
        activeSnapshotVer: number;
        iconCount: number;
      };
    };
    expect(enabledBody.source.syncScheduleEnabled).toBe(true);
    expect(enabledBody.source.nextSyncAt).toBe(5000 + SYNC_SCHEDULE_FREQUENCY_MS.daily);
    expect(enabledBody.source.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.daily);
    expect(enabledBody.source.config.syncFrequency).toBe('daily');
    expect(enabledBody.source.localSynced).toBe(true);
    expect(enabledBody.source.activeSnapshotVer).toBe(1);
    expect(enabledBody.source.iconCount).toBe(1);

    const status = await app.inject({
      method: 'GET',
      url: `/api/admin/sources/${sourceId}/sync-status`,
    });
    expect(status.statusCode).toBe(200);
    const statusBody = status.json() as {
      sourceId: string;
      sourceCode: string;
      sourceName: string;
      sourceKind: string;
      enabled: boolean;
      localSynced: boolean;
      activeSnapshotVer: number;
      iconCount: number;
      lastSyncStatus: string;
      lastSyncAt: number | null;
      lastSyncError: string | null;
      syncScheduleEnabled: boolean;
      frequency: string | null;
      syncCronExpr: string | null;
      nextSyncAt: number | null;
      isSyncing: boolean;
      updatedAt: number;
    };
    expect(statusBody.sourceId).toBe(sourceId);
    expect(statusBody.sourceCode).toBe(`iconify:lucide:${sourceId}`);
    expect(statusBody.sourceName).toBe('Iconify lucide');
    expect(statusBody.sourceKind).toBe('iconify');
    expect(statusBody.enabled).toBe(true);
    expect(statusBody.localSynced).toBe(true);
    expect(statusBody.activeSnapshotVer).toBe(1);
    expect(statusBody.iconCount).toBe(1);
    expect(statusBody.lastSyncStatus).toBe('success');
    expect(statusBody.lastSyncAt).toBe(5000);
    expect(statusBody.lastSyncError).toBeNull();
    expect(statusBody.syncScheduleEnabled).toBe(true);
    expect(statusBody.frequency).toBe('daily');
    expect(statusBody.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.daily);
    expect(statusBody.nextSyncAt).toBe(5000 + SYNC_SCHEDULE_FREQUENCY_MS.daily);
    expect(statusBody.isSyncing).toBe(false);
    expect(typeof statusBody.updatedAt).toBe('number');

    const disabled = await app.inject({
      method: 'PUT',
      url: `/api/admin/sources/${sourceId}/schedule`,
      payload: { enabled: false },
    });
    expect(disabled.statusCode).toBe(200);
    const disabledBody = disabled.json() as {
      source: {
        syncScheduleEnabled: boolean;
        nextSyncAt: number | null;
        syncCronExpr: string | null;
        config: Record<string, unknown>;
      };
    };
    expect(disabledBody.source.syncScheduleEnabled).toBe(false);
    expect(disabledBody.source.nextSyncAt).toBeNull();
    expect(disabledBody.source.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.daily);
    expect(disabledBody.source.config.syncFrequency).toBe('daily');

    const statusAfterDisable = await app.inject({
      method: 'GET',
      url: `/api/admin/sources/${sourceId}/sync-status`,
    });
    expect(statusAfterDisable.statusCode).toBe(200);
    const statusAfterBody = statusAfterDisable.json() as {
      syncScheduleEnabled: boolean;
      frequency: string | null;
      nextSyncAt: number | null;
    };
    expect(statusAfterBody.syncScheduleEnabled).toBe(false);
    expect(statusAfterBody.frequency).toBe('daily');
    expect(statusAfterBody.nextSyncAt).toBeNull();

    const missingStatus = await app.inject({
      method: 'GET',
      url: '/api/admin/sources/missing-id/sync-status',
    });
    expect(missingStatus.statusCode).toBe(404);
    const missingStatusJson = missingStatus.json() as { error: { code: string } };
    expect(missingStatusJson.error.code).toBe('SOURCE_NOT_FOUND');
  });

  it('rejects schedule updates for non-iconify sources', async () => {
    const localSource = createSourceRecord(orm, {
      id: 'route-schedule-local',
      kind: 'local_json',
      code: 'local:schedule-route',
      name: '本地图标库',
      author: 'Team',
      license: 'MIT',
      localSynced: true,
      activeSnapshotVer: 1,
      now: 1000,
    });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });
    app = await createTestApp(service);

    const response = await app.inject({
      method: 'PUT',
      url: `/api/admin/sources/${localSource.id}/schedule`,
      payload: { enabled: true, frequency: 'hourly' },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json() as { error: { code: string } };
    expect(body.error.code).toBe('SOURCE_NOT_SUPPORTED');
  });
});
