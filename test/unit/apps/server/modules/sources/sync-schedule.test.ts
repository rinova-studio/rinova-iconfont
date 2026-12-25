import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IconSourceItem, SourceScheduleFrequency } from '@rinova/shared';
import {
  createOrm,
  openSqliteDatabase,
  type OrmDatabase,
  type SqliteDatabase,
} from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { iconSources, sourceIcons } from '@src/server/db/schema.js';
import { AppError } from '@src/server/errors.js';
import { LocalFtsAdapter } from '@src/server/modules/sources/local-fts.js';
import { createSourceRecord } from '@src/server/modules/sources/repository.js';
import {
  computeNextSyncAt,
  createSyncService,
  listDueSyncSources,
  SYNC_SCHEDULE_CRON,
  SYNC_SCHEDULE_FREQUENCY_MS,
  type SyncService,
  type SyncServiceOptions,
} from '@src/server/modules/sources/sync-service.js';

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-sync-schedule-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  orm = createOrm(sqlite);
});

afterEach(() => {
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
  failBatch?: boolean;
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
      if (options.failBatch) {
        return jsonResponse({ error: 'server error' }, 503);
      }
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

function seedIconifySource(
  id: string,
  options: {
    prefix?: string;
    enabled?: boolean;
    localSynced?: boolean;
    activeSnapshotVer?: number;
    iconCount?: number;
    scheduleEnabled?: boolean;
    nextSyncAt?: number | null;
    frequency?: SourceScheduleFrequency;
    config?: Record<string, unknown>;
  } = {},
): IconSourceItem {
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
    config: {
      prefix,
      ...(options.frequency ? { syncFrequency: options.frequency } : {}),
      ...(options.config ?? {}),
    },
    localSynced: options.localSynced ?? false,
    activeSnapshotVer: options.activeSnapshotVer ?? 0,
    iconCount: options.iconCount ?? 0,
    now: 1000,
  });
  if (options.scheduleEnabled !== undefined || options.nextSyncAt !== undefined) {
    orm
      .update(iconSources)
      .set({
        syncScheduleEnabled: options.scheduleEnabled ?? false,
        nextSyncAt: options.nextSyncAt ?? null,
        syncCronExpr: options.frequency ? SYNC_SCHEDULE_CRON[options.frequency] : null,
      })
      .where(eq(iconSources.id, source.id))
      .run();
  }
  return source;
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

function countIcons(sourceId: string, snapshotVer?: number): number {
  const row =
    snapshotVer === undefined
      ? (sqlite
          .prepare('SELECT COUNT(*) AS count FROM source_icons WHERE source_id = ?')
          .get(sourceId) as { count?: number } | undefined)
      : (sqlite
          .prepare(
            'SELECT COUNT(*) AS count FROM source_icons WHERE source_id = ? AND snapshot_ver = ?',
          )
          .get(sourceId, snapshotVer) as { count?: number } | undefined);
  return Number(row?.count ?? 0);
}

function expectSyncAppError(fn: () => unknown, statusCode: number, code: string): AppError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    expect(appError.statusCode).toBe(statusCode);
    expect(appError.code).toBe(code);
    return appError;
  }
  throw new Error(`expected AppError ${statusCode} ${code}`);
}

async function expectAsyncAppError(
  promise: Promise<unknown>,
  statusCode: number,
  code: string,
): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    expect(appError.statusCode).toBe(statusCode);
    expect(appError.code).toBe(code);
    return appError;
  }
  throw new Error(`expected AppError ${statusCode} ${code}`);
}

const HOUSE_BODY = '<path d="M2 2h20v20H2z"/>';
const SEARCH_BODY = '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>';

describe('updateSchedule and sync status', () => {
  it('rejects schedule changes for missing, non-iconify, and unsynced sources', async () => {
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    expectSyncAppError(
      () => service.updateSchedule('missing-id', { enabled: true }, 1000),
      404,
      'SOURCE_NOT_FOUND',
    );
    expectSyncAppError(
      () => service.getSyncStatus('missing-id'),
      404,
      'SOURCE_NOT_FOUND',
    );

    const localSource = createSourceRecord(orm, {
      id: 'local-schedule',
      kind: 'local_json',
      code: 'local:schedule',
      name: '本地图标库',
      author: 'Team',
      license: 'MIT',
      localSynced: true,
      activeSnapshotVer: 1,
      now: 1000,
    });
    expectSyncAppError(
      () => service.updateSchedule(localSource.id, { enabled: true }, 1000),
      400,
      'SOURCE_NOT_SUPPORTED',
    );

    const unsynced = seedIconifySource('src-unsynced', { prefix: 'tabler' });
    const error = expectSyncAppError(
      () => service.updateSchedule(unsynced.id, { enabled: true, frequency: 'hourly' }, 1000),
      400,
      'SYNC_SCHEDULE_NOT_ALLOWED',
    );
    expect(error.details).toEqual({ reason: 'not_synced' });
  });

  it('enables, updates, disables schedule and keeps manual sync available', async () => {
    const source = seedIconifySource('src-schedule', { prefix: 'lucide', enabled: true });
    let currentNow = 5000;
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => currentNow });

    const syncResult = await service.syncIconifySource(source.id);
    expect(syncResult.success).toBe(true);
    expect(syncResult.source.activeSnapshotVer).toBe(1);

    const hourly = service.updateSchedule(
      source.id,
      { enabled: true, frequency: 'hourly' },
      10000,
    );
    expect(hourly.syncScheduleEnabled).toBe(true);
    expect(hourly.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.hourly);
    expect(hourly.nextSyncAt).toBe(10000 + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
    expect(hourly.config.syncFrequency).toBe('hourly');
    expect(hourly.updatedAt).toBe(10000);
    expect(hourly.localSynced).toBe(true);
    expect(hourly.activeSnapshotVer).toBe(1);

    const status = service.getSyncStatus(source.id);
    expect(status.sourceId).toBe(source.id);
    expect(status.sourceCode).toBe(source.code);
    expect(status.sourceName).toBe(source.name);
    expect(status.sourceKind).toBe('iconify');
    expect(status.enabled).toBe(true);
    expect(status.localSynced).toBe(true);
    expect(status.activeSnapshotVer).toBe(1);
    expect(status.iconCount).toBe(1);
    expect(status.lastSyncStatus).toBe('success');
    expect(status.lastSyncAt).toBe(5000);
    expect(status.lastSyncError).toBeNull();
    expect(status.syncScheduleEnabled).toBe(true);
    expect(status.frequency).toBe('hourly');
    expect(status.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.hourly);
    expect(status.nextSyncAt).toBe(10000 + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
    expect(status.isSyncing).toBe(false);

    const daily = service.updateSchedule(
      source.id,
      { enabled: true, frequency: 'daily' },
      20000,
    );
    expect(daily.nextSyncAt).toBe(20000 + SYNC_SCHEDULE_FREQUENCY_MS.daily);
    expect(daily.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.daily);
    expect(daily.config.syncFrequency).toBe('daily');

    const inherited = service.updateSchedule(source.id, { enabled: true }, 30000);
    expect(inherited.nextSyncAt).toBe(30000 + SYNC_SCHEDULE_FREQUENCY_MS.daily);
    expect(inherited.config.syncFrequency).toBe('daily');
    expect(inherited.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.daily);

    const weekly = service.updateSchedule(
      source.id,
      { enabled: true, frequency: 'weekly' },
      35000,
    );
    expect(weekly.nextSyncAt).toBe(35000 + SYNC_SCHEDULE_FREQUENCY_MS.weekly);
    expect(weekly.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.weekly);
    expect(weekly.config.syncFrequency).toBe('weekly');

    const invalid = expectSyncAppError(
      () =>
        service.updateSchedule(
          source.id,
          { enabled: true, frequency: 'monthly' as SourceScheduleFrequency },
          36000,
        ),
      400,
      'SOURCE_INVALID_CONFIG',
    );
    expect(invalid.message).toContain('频率');

    const disabled = service.updateSchedule(source.id, { enabled: false }, 40000);
    expect(disabled.syncScheduleEnabled).toBe(false);
    expect(disabled.nextSyncAt).toBeNull();
    expect(disabled.config.syncFrequency).toBe('weekly');
    expect(disabled.syncCronExpr).toBe(SYNC_SCHEDULE_CRON.weekly);
    expect(disabled.localSynced).toBe(true);
    expect(disabled.activeSnapshotVer).toBe(1);
    expect(disabled.iconCount).toBe(1);
    expect(disabled.lastSyncAt).toBe(5000);
    expect(disabled.updatedAt).toBe(40000);

    const server2 = createIconifyServer({
      prefix: 'lucide',
      icons: {
        house: { body: HOUSE_BODY },
        search: { body: SEARCH_BODY },
      },
    });
    currentNow = 45000;
    const service2 = makeService(server2.fetchImpl, { now: () => currentNow });
    const manual = await service2.syncIconifySource(source.id);
    expect(manual.success).toBe(true);
    expect(manual.source.activeSnapshotVer).toBe(2);
    expect(manual.source.iconCount).toBe(2);
    expect(manual.source.syncScheduleEnabled).toBe(false);
    expect(manual.source.nextSyncAt).toBeNull();
  });

  it('lists only due iconify sources with schedule enabled and synced local copy', () => {
    const dueDaily = seedIconifySource('due-daily', {
      prefix: 'daily',
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
      scheduleEnabled: true,
      nextSyncAt: 5000,
      frequency: 'daily',
    });
    const dueHourly = seedIconifySource('due-hourly', {
      prefix: 'hourly',
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
      scheduleEnabled: true,
      nextSyncAt: 6000,
      frequency: 'hourly',
    });
    seedIconifySource('future', {
      prefix: 'future',
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
      scheduleEnabled: true,
      nextSyncAt: 6001,
      frequency: 'hourly',
    });
    seedIconifySource('schedule-off', {
      prefix: 'off',
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
      scheduleEnabled: false,
      nextSyncAt: 1000,
      frequency: 'hourly',
    });
    seedIconifySource('not-synced', {
      prefix: 'notsynced',
      localSynced: false,
      activeSnapshotVer: 0,
      iconCount: 0,
      scheduleEnabled: true,
      nextSyncAt: 1000,
      frequency: 'hourly',
    });
    const localSource = createSourceRecord(orm, {
      id: 'local-due',
      kind: 'local_json',
      code: 'local:due',
      name: '本地图标库',
      author: 'Team',
      license: 'MIT',
      localSynced: true,
      activeSnapshotVer: 1,
      now: 1000,
    });
    orm
      .update(iconSources)
      .set({
        syncScheduleEnabled: true,
        nextSyncAt: 1000,
        syncCronExpr: SYNC_SCHEDULE_CRON.hourly,
      })
      .where(eq(iconSources.id, localSource.id))
      .run();

    const due = listDueSyncSources(orm, 6000);
    expect(due.map((source) => source.id)).toEqual([dueDaily.id, dueHourly.id]);

    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 6000 });
    expect(service.listDueSources().map((source) => source.id)).toEqual([
      dueDaily.id,
      dueHourly.id,
    ]);
    expect(service.listDueSources(5000).map((source) => source.id)).toEqual([dueDaily.id]);
  });

  it('advances next_sync_at on failure and only advances due schedules on success', async () => {
    const source = seedIconifySource('src-advance', {
      prefix: 'lucide',
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
      scheduleEnabled: true,
      nextSyncAt: 1000,
      frequency: 'hourly',
    });
    orm
      .update(iconSources)
      .set({ lastSyncAt: 777, lastSyncStatus: 'success' })
      .where(eq(iconSources.id, source.id))
      .run();
    orm
      .insert(sourceIcons)
      .values({
        id: 'advance-old-house',
        sourceId: source.id,
        snapshotVer: 1,
        iconKey: 'house',
        displayName: 'house',
        tagsText: '',
        category: null,
        svgBody: HOUSE_BODY,
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
      })
      .run();

    const failingServer = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      failBatch: true,
    });
    const failingService = makeService(failingServer.fetchImpl, { now: () => 5000 });
    const failed = await failingService.syncIconifySource(source.id);

    expect(failed.success).toBe(false);
    expect(failed.source.lastSyncStatus).toBe('failed');
    expect(failed.source.lastSyncAt).toBe(777);
    expect(failed.source.activeSnapshotVer).toBe(1);
    expect(failed.source.localSynced).toBe(true);
    expect(failed.source.nextSyncAt).toBe(computeNextSyncAt('hourly', 5000));
    expect(countIcons(source.id, 1)).toBe(1);
    expect(countIcons(source.id, 2)).toBe(0);

    const adapter = new LocalFtsAdapter({ sqlite, orm }, failed.source);
    const oldSearch = await adapter.search({ query: 'house', start: 0, limit: 24 });
    expect(oldSearch.total).toBe(1);

    let currentNow = computeNextSyncAt('hourly', 5000);
    const successServer = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY }, search: { body: SEARCH_BODY } },
    });
    const successService = makeService(successServer.fetchImpl, { now: () => currentNow });
    const succeeded = await successService.syncIconifySource(source.id);
    expect(succeeded.success).toBe(true);
    expect(succeeded.source.activeSnapshotVer).toBe(2);
    expect(succeeded.source.iconCount).toBe(2);
    expect(succeeded.source.lastSyncAt).toBe(currentNow);
    expect(succeeded.source.nextSyncAt).toBe(computeNextSyncAt('hourly', currentNow));

    const futureNext = succeeded.source.nextSyncAt as number;
    currentNow = futureNext - 1000;
    const futureService = makeService(successServer.fetchImpl, { now: () => currentNow });
    const futureSync = await futureService.syncIconifySource(source.id);
    expect(futureSync.success).toBe(true);
    expect(futureSync.source.activeSnapshotVer).toBe(3);
    expect(futureSync.source.nextSyncAt).toBe(futureNext);
  });

  it('throws SOURCE_NOT_FOUND for a missing source on manual sync', async () => {
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });
    await expectAsyncAppError(
      service.syncIconifySource('missing-sync-source'),
      404,
      'SOURCE_NOT_FOUND',
    );
  });
});
