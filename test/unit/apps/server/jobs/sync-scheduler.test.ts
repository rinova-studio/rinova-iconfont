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
import { iconSources } from '@src/server/db/schema.js';
import { AppError } from '@src/server/errors.js';
import {
  createSyncService,
  SYNC_ERROR_CODES,
  SYNC_SCHEDULE_CRON,
  SYNC_SCHEDULE_FREQUENCY_MS,
  type SyncService,
  type SyncServiceOptions,
} from '@src/server/modules/sources/sync-service.js';
import { createSourceRecord, getSourceById } from '@src/server/modules/sources/repository.js';
import { createSyncScheduler } from '@src/server/jobs/sync-scheduler.js';

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-sync-scheduler-'));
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

function createMultiPrefixFetch(options: {
  prefixes: Record<string, Record<string, { body: string }>>;
  failPrefixes?: Set<string>;
}): { fetchImpl: typeof fetch; requests: string[] } {
  const requests: string[] = [];
  const fetchImpl = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
    void init;
    const urlString = fetchUrl(input);
    requests.push(urlString);
    const url = new URL(urlString);
    let prefix = '';
    if (url.pathname === '/collection') {
      prefix = url.searchParams.get('prefix') ?? '';
    } else {
      const match = /^\/([^/]+)\.json$/.exec(url.pathname);
      prefix = match ? decodeURIComponent(match[1] ?? '') : '';
    }
    if (options.failPrefixes?.has(prefix)) {
      return jsonResponse({ error: 'server error' }, 503);
    }
    const icons = options.prefixes[prefix];
    if (!icons) {
      return jsonResponse({ error: 'not found' }, 404);
    }
    if (url.pathname === '/collection') {
      const names = Object.keys(icons);
      return jsonResponse({
        prefix,
        total: names.length,
        uncategorized: names,
        hidden: [],
        aliases: {},
      });
    }
    if (url.pathname === `/${encodeURIComponent(prefix)}.json`) {
      const names = (url.searchParams.get('icons') ?? '').split(',').filter(Boolean);
      const payload: Record<string, { body: string }> = {};
      for (const name of names) {
        const icon = icons[name];
        if (icon) {
          payload[name] = icon;
        }
      }
      return jsonResponse({
        prefix,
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

function seedSchedulerSource(
  id: string,
  prefix: string,
  options: {
    kind?: 'iconify' | 'local_json';
    localSynced?: boolean;
    activeSnapshotVer?: number;
    scheduleEnabled?: boolean;
    nextSyncAt?: number | null;
    frequency?: SourceScheduleFrequency;
  } = {},
): IconSourceItem {
  const kind = options.kind ?? 'iconify';
  createSourceRecord(orm, {
    id,
    kind,
    code: kind === 'iconify' ? `iconify:${prefix}:${id}` : `local:${prefix}:${id}`,
    name: `Set ${prefix}`,
    author: 'Author',
    license: 'MIT',
    config:
      kind === 'iconify'
        ? {
            prefix,
            ...(options.frequency ? { syncFrequency: options.frequency } : {}),
          }
        : {},
    localSynced: options.localSynced ?? true,
    activeSnapshotVer: options.activeSnapshotVer ?? 1,
    iconCount: 0,
    enabled: true,
    now: 1000,
  });
  orm
    .update(iconSources)
    .set({
      syncScheduleEnabled: options.scheduleEnabled ?? true,
      nextSyncAt: options.nextSyncAt === undefined ? 5000 : options.nextSyncAt,
      syncCronExpr: options.frequency ? SYNC_SCHEDULE_CRON[options.frequency] : null,
    })
    .where(eq(iconSources.id, id))
    .run();
  return getSourceById(orm, id) as IconSourceItem;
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

const HOUSE_BODY = '<path d="M2 2h20v20H2z"/>';

describe('createSyncScheduler', () => {
  it('runDue processes only due scheduled synced iconify sources and advances nextSyncAt', async () => {
    const now = 10_000_000;
    const server = createMultiPrefixFetch({
      prefixes: {
        hourly: { house: { body: HOUSE_BODY } },
        daily: { house: { body: HOUSE_BODY } },
        weekly: { house: { body: HOUSE_BODY } },
        future: { house: { body: HOUSE_BODY } },
        off: { house: { body: HOUSE_BODY } },
        local: { house: { body: HOUSE_BODY } },
      },
    });
    const hourly = seedSchedulerSource('s-hourly', 'hourly', {
      frequency: 'hourly',
      nextSyncAt: 9_000_000,
    });
    const daily = seedSchedulerSource('s-daily', 'daily', {
      frequency: 'daily',
      nextSyncAt: 8_000_000,
    });
    const weekly = seedSchedulerSource('s-weekly', 'weekly', {
      frequency: 'weekly',
      nextSyncAt: 7_000_000,
    });
    const future = seedSchedulerSource('s-future', 'future', {
      frequency: 'hourly',
      nextSyncAt: 20_000_000,
    });
    const off = seedSchedulerSource('s-off', 'off', {
      frequency: 'hourly',
      nextSyncAt: 5000,
      scheduleEnabled: false,
    });
    const notSynced = seedSchedulerSource('s-not-synced', 'local', {
      frequency: 'hourly',
      nextSyncAt: 5000,
      localSynced: false,
      activeSnapshotVer: 0,
    });
    const localSource = seedSchedulerSource('s-local', 'local', {
      kind: 'local_json',
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const service = makeService(server.fetchImpl, { now: () => now });
    const scheduler = createSyncScheduler({
      orm,
      syncService: service,
      intervalMs: 60_000,
      now: () => now,
    });

    const outcomes = await scheduler.runDue(now);

    expect(outcomes.map((item) => item.sourceId).sort()).toEqual(
      [daily.id, hourly.id, weekly.id].sort(),
    );
    for (const outcome of outcomes) {
      expect(outcome.success).toBe(true);
      expect(outcome.error).toBeNull();
      expect(outcome.skipped).toBe(false);
    }
    expect(new Set(outcomes.map((item) => item.sourceId))).toEqual(
      new Set([hourly.id, daily.id, weekly.id]),
    );

    expect(server.requests.some((url) => url.includes('prefix=future'))).toBe(false);
    expect(server.requests.some((url) => url.includes('/future.json'))).toBe(false);
    expect(server.requests.some((url) => url.includes('prefix=off'))).toBe(false);
    expect(server.requests.some((url) => url.includes('/local.json'))).toBe(false);
    expect(server.requests.some((url) => url.includes('prefix=hourly'))).toBe(true);
    expect(server.requests.some((url) => url.includes('prefix=daily'))).toBe(true);
    expect(server.requests.some((url) => url.includes('prefix=weekly'))).toBe(true);

    const hourlyAfter = getSourceById(orm, hourly.id) as IconSourceItem;
    const dailyAfter = getSourceById(orm, daily.id) as IconSourceItem;
    const weeklyAfter = getSourceById(orm, weekly.id) as IconSourceItem;
    expect(hourlyAfter.activeSnapshotVer).toBe(2);
    expect(hourlyAfter.lastSyncStatus).toBe('success');
    expect(hourlyAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
    expect(dailyAfter.activeSnapshotVer).toBe(2);
    expect(dailyAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.daily);
    expect(weeklyAfter.activeSnapshotVer).toBe(2);
    expect(weeklyAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.weekly);

    const outcomeBySource = new Map(outcomes.map((item) => [item.sourceId, item]));
    expect(outcomeBySource.get(hourly.id)?.nextSyncAt).toBe(
      now + SYNC_SCHEDULE_FREQUENCY_MS.hourly,
    );
    expect(outcomeBySource.get(daily.id)?.nextSyncAt).toBe(
      now + SYNC_SCHEDULE_FREQUENCY_MS.daily,
    );
    expect(outcomeBySource.get(weekly.id)?.nextSyncAt).toBe(
      now + SYNC_SCHEDULE_FREQUENCY_MS.weekly,
    );

    const futureAfter = getSourceById(orm, future.id) as IconSourceItem;
    expect(futureAfter.activeSnapshotVer).toBe(1);
    expect(futureAfter.nextSyncAt).toBe(20_000_000);
    const offAfter = getSourceById(orm, off.id) as IconSourceItem;
    expect(offAfter.activeSnapshotVer).toBe(1);
    expect(offAfter.syncScheduleEnabled).toBe(false);
    expect(offAfter.nextSyncAt).toBe(5000);
    const notSyncedAfter = getSourceById(orm, notSynced.id) as IconSourceItem;
    expect(notSyncedAfter.localSynced).toBe(false);
    expect(notSyncedAfter.nextSyncAt).toBe(5000);
    const localAfter = getSourceById(orm, localSource.id) as IconSourceItem;
    expect(localAfter.nextSyncAt).toBe(5000);

    const requestCount = server.requests.length;
    const secondRun = await scheduler.runDue(now);
    expect(secondRun).toEqual([]);
    expect(server.requests).toHaveLength(requestCount);

    const thirdRun = await scheduler.runDue(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
    expect(thirdRun).toHaveLength(1);
    expect(thirdRun[0]?.sourceId).toBe(hourly.id);
    expect(thirdRun[0]?.success).toBe(true);
    const hourlyThird = getSourceById(orm, hourly.id) as IconSourceItem;
    expect(hourlyThird.activeSnapshotVer).toBe(3);
    expect(hourlyThird.nextSyncAt).toBe(
      now + SYNC_SCHEDULE_FREQUENCY_MS.hourly + SYNC_SCHEDULE_FREQUENCY_MS.hourly,
    );
  });

  it('keeps processing other sources when one fails and advances the failed nextSyncAt', async () => {
    const now = 10_000_000;
    const server = createMultiPrefixFetch({
      prefixes: {
        broken: { house: { body: HOUSE_BODY } },
        ok: { house: { body: HOUSE_BODY } },
      },
      failPrefixes: new Set(['broken']),
    });
    const broken = seedSchedulerSource('s-broken', 'broken', {
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const ok = seedSchedulerSource('s-ok', 'ok', {
      frequency: 'daily',
      nextSyncAt: 6000,
    });
    const service = makeService(server.fetchImpl, { now: () => now });
    const scheduler = createSyncScheduler({
      orm,
      syncService: service,
      intervalMs: 60_000,
      now: () => now,
    });

    const outcomes = await scheduler.runDue(now);

    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]?.sourceId).toBe(broken.id);
    expect(outcomes[0]?.success).toBe(false);
    expect(outcomes[0]?.error).toContain('错误状态 503');
    expect(outcomes[0]?.skipped).toBe(false);
    expect(outcomes[0]?.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
    expect(outcomes[1]?.sourceId).toBe(ok.id);
    expect(outcomes[1]?.success).toBe(true);
    expect(outcomes[1]?.skipped).toBe(false);
    expect(outcomes[1]?.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.daily);

    const brokenAfter = getSourceById(orm, broken.id) as IconSourceItem;
    expect(brokenAfter.lastSyncStatus).toBe('failed');
    expect(brokenAfter.lastSyncError).toContain('错误状态 503');
    expect(brokenAfter.lastSyncAt).toBeNull();
    expect(brokenAfter.activeSnapshotVer).toBe(1);
    expect(brokenAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
    const okAfter = getSourceById(orm, ok.id) as IconSourceItem;
    expect(okAfter.lastSyncStatus).toBe('success');
    expect(okAfter.activeSnapshotVer).toBe(2);
    expect(okAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.daily);

    const requestCount = server.requests.length;
    const secondRun = await scheduler.runDue(now);
    expect(secondRun).toEqual([]);
    expect(server.requests).toHaveLength(requestCount);
  });

  it('does not run scheduled sources after schedule is disabled but keeps manual sync', async () => {
    const now = 10_000_000;
    const server = createMultiPrefixFetch({
      prefixes: { lucide: { house: { body: HOUSE_BODY } } },
    });
    const source = seedSchedulerSource('s-disabled-schedule', 'lucide', {
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const service = makeService(server.fetchImpl, { now: () => now });
    const scheduler = createSyncScheduler({
      orm,
      syncService: service,
      intervalMs: 60_000,
      now: () => now,
    });

    const disabled = service.updateSchedule(source.id, { enabled: false }, 9000);
    expect(disabled.syncScheduleEnabled).toBe(false);
    expect(disabled.nextSyncAt).toBeNull();
    expect(disabled.config.syncFrequency).toBe('hourly');

    const outcomes = await scheduler.runDue(now);
    expect(outcomes).toEqual([]);
    expect(server.requests).toHaveLength(0);

    const manual = await service.syncIconifySource(source.id);
    expect(manual.success).toBe(true);
    expect(manual.source.activeSnapshotVer).toBe(2);
    expect(manual.source.syncScheduleEnabled).toBe(false);
    expect(manual.source.nextSyncAt).toBeNull();
    expect(manual.source.localSynced).toBe(true);
    expect(server.requests.length).toBeGreaterThan(0);
  });

  it('skips a source that is syncing and still processes the others', async () => {
    const now = 10_000_000;
    const first = seedSchedulerSource('s-skip-1', 'lucide', {
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const second = seedSchedulerSource('s-skip-2', 'tabler', {
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const calls: string[] = [];
    const stubService: SyncService = {
      async syncIconifySource(id: string) {
        calls.push(id);
        const source = getSourceById(orm, id);
        if (!source) {
          throw new Error('missing source');
        }
        return { source, success: true, error: null };
      },
      getSyncStatus: () => {
        throw new Error('unused');
      },
      updateSchedule: () => {
        throw new Error('unused');
      },
      listDueSources: () => [first, second],
      isSyncing: (id) => id === first.id,
    };
    const scheduler = createSyncScheduler({
      orm,
      syncService: stubService,
      intervalMs: 60_000,
      now: () => now,
    });

    const outcomes = await scheduler.runDue(now);

    expect(calls).toEqual([second.id]);
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]?.sourceId).toBe(first.id);
    expect(outcomes[0]?.skipped).toBe(true);
    expect(outcomes[0]?.success).toBe(false);
    expect(outcomes[0]?.nextSyncAt).toBe(5000);
    expect(outcomes[1]?.sourceId).toBe(second.id);
    expect(outcomes[1]?.success).toBe(true);
    expect(outcomes[1]?.skipped).toBe(false);
    expect(outcomes[1]?.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);

    const firstAfter = getSourceById(orm, first.id) as IconSourceItem;
    expect(firstAfter.nextSyncAt).toBe(5000);
    const secondAfter = getSourceById(orm, second.id) as IconSourceItem;
    expect(secondAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
  });

  it('treats SYNC_IN_PROGRESS as skipped and continues with other sources', async () => {
    const now = 10_000_000;
    const first = seedSchedulerSource('s-busy-1', 'lucide', {
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const second = seedSchedulerSource('s-busy-2', 'tabler', {
      frequency: 'daily',
      nextSyncAt: 6000,
    });
    const calls: string[] = [];
    const stubService: SyncService = {
      async syncIconifySource(id: string) {
        calls.push(id);
        if (id === first.id) {
          throw new AppError(409, SYNC_ERROR_CODES.SYNC_IN_PROGRESS, '该图标集正在同步中，请稍后再试');
        }
        const source = getSourceById(orm, id);
        if (!source) {
          throw new Error('missing source');
        }
        return { source, success: true, error: null };
      },
      getSyncStatus: () => {
        throw new Error('unused');
      },
      updateSchedule: () => {
        throw new Error('unused');
      },
      listDueSources: () => [first, second],
      isSyncing: () => false,
    };
    const scheduler = createSyncScheduler({
      orm,
      syncService: stubService,
      intervalMs: 60_000,
      now: () => now,
    });

    const outcomes = await scheduler.runDue(now);

    expect(calls).toEqual([first.id, second.id]);
    expect(outcomes[0]?.sourceId).toBe(first.id);
    expect(outcomes[0]?.skipped).toBe(true);
    expect(outcomes[0]?.success).toBe(false);
    expect(outcomes[0]?.nextSyncAt).toBe(5000);
    expect(outcomes[1]?.sourceId).toBe(second.id);
    expect(outcomes[1]?.success).toBe(true);
    expect(outcomes[1]?.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.daily);

    const firstAfter = getSourceById(orm, first.id) as IconSourceItem;
    expect(firstAfter.nextSyncAt).toBe(5000);
    const secondAfter = getSourceById(orm, second.id) as IconSourceItem;
    expect(secondAfter.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.daily);
  });

  it('records an unexpected sync error and advances nextSyncAt', async () => {
    const now = 10_000_000;
    const source = seedSchedulerSource('s-throw', 'lucide', {
      frequency: 'hourly',
      nextSyncAt: 5000,
    });
    const stubService: SyncService = {
      async syncIconifySource() {
        throw new Error('突发故障');
      },
      getSyncStatus: () => {
        throw new Error('unused');
      },
      updateSchedule: () => {
        throw new Error('unused');
      },
      listDueSources: () => [source],
      isSyncing: () => false,
    };
    const scheduler = createSyncScheduler({
      orm,
      syncService: stubService,
      intervalMs: 60_000,
      now: () => now,
    });

    const outcomes = await scheduler.runDue(now);

    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.sourceId).toBe(source.id);
    expect(outcomes[0]?.success).toBe(false);
    expect(outcomes[0]?.error).toBe('突发故障');
    expect(outcomes[0]?.skipped).toBe(false);
    expect(outcomes[0]?.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);

    const after = getSourceById(orm, source.id) as IconSourceItem;
    expect(after.lastSyncStatus).toBe('failed');
    expect(after.lastSyncError).toBe('突发故障');
    expect(after.lastSyncAt).toBeNull();
    expect(after.activeSnapshotVer).toBe(1);
    expect(after.nextSyncAt).toBe(now + SYNC_SCHEDULE_FREQUENCY_MS.hourly);
  });

  it('starts and stops its interval timer idempotently', () => {
    const stubService: SyncService = {
      async syncIconifySource() {
        throw new Error('not used');
      },
      getSyncStatus: () => {
        throw new Error('unused');
      },
      updateSchedule: () => {
        throw new Error('unused');
      },
      listDueSources: () => [],
      isSyncing: () => false,
    };
    const scheduler = createSyncScheduler({
      orm,
      syncService: stubService,
      intervalMs: 60_000,
      now: () => 10_000_000,
    });

    expect(scheduler.isRunning()).toBe(false);
    scheduler.start();
    expect(scheduler.isRunning()).toBe(true);
    scheduler.start();
    expect(scheduler.isRunning()).toBe(true);
    scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
    scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
  });
});
