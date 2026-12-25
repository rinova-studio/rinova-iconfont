import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IconSourceItem } from '@rinova/shared';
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
  createSyncService,
  type SyncService,
  type SyncServiceOptions,
} from '@src/server/modules/sources/sync-service.js';

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-sync-service-'));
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

interface FixtureIcon {
  body: string;
  width?: number;
  height?: number;
}

type BatchOverrideResult = Response | 'network-error' | null;

interface IconifyServerOptions {
  prefix: string;
  icons: Record<string, FixtureIcon>;
  aliases?: Record<string, { parent: string }>;
  uncategorized?: string[];
  categories?: Record<string, string[]>;
  hidden?: string[];
  width?: number;
  height?: number;
  collectionTotal?: number;
  omitIcons?: Set<string>;
  overrideCollection?: unknown;
  overrideBatch?: (
    names: string[],
    callIndex: number,
    url: URL,
  ) => BatchOverrideResult | Promise<BatchOverrideResult>;
  collectionStatus?: number;
  batchStatus?: number;
}

interface IconifyServer {
  fetchImpl: typeof fetch;
  requests: Array<{ url: string; init?: FetchInit }>;
}

function createIconifyServer(options: IconifyServerOptions): IconifyServer {
  const requests: Array<{ url: string; init?: FetchInit }> = [];
  let batchCallCount = 0;
  const uncategorized = options.uncategorized ?? [
    ...Object.keys(options.icons),
    ...Object.keys(options.aliases ?? {}),
  ];
  const allNames: string[] = [];
  const pushName = (name: string): void => {
    if (!allNames.includes(name)) {
      allNames.push(name);
    }
  };
  for (const name of uncategorized) {
    pushName(name);
  }
  for (const list of Object.values(options.categories ?? {})) {
    for (const name of list) {
      pushName(name);
    }
  }
  for (const name of options.hidden ?? []) {
    pushName(name);
  }
  const collectionPayload = {
    prefix: options.prefix,
    total: options.collectionTotal ?? allNames.length,
    uncategorized,
    ...(options.categories ? { categories: options.categories } : {}),
    hidden: options.hidden ?? [],
    aliases: options.aliases ?? {},
  };
  const fetchImpl = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
    const urlString = fetchUrl(input);
    requests.push({ url: urlString, init });
    const url = new URL(urlString);
    if (url.pathname === '/collection') {
      if (options.collectionStatus && options.collectionStatus !== 200) {
        return jsonResponse({ error: 'collection failed' }, options.collectionStatus);
      }
      if (options.overrideCollection !== undefined) {
        return jsonResponse(options.overrideCollection);
      }
      return jsonResponse(collectionPayload);
    }
    if (url.pathname === `/${encodeURIComponent(options.prefix)}.json`) {
      batchCallCount += 1;
      const names = (url.searchParams.get('icons') ?? '').split(',').filter(Boolean);
      if (options.overrideBatch) {
        const override = await options.overrideBatch(names, batchCallCount, url);
        if (override === 'network-error') {
          throw new TypeError('fetch failed');
        }
        if (override !== null) {
          return override;
        }
      }
      if (options.batchStatus && options.batchStatus !== 200) {
        return jsonResponse({ error: 'batch failed' }, options.batchStatus);
      }
      const iconsPayload: Record<string, FixtureIcon> = {};
      const aliasesPayload: Record<string, { parent: string }> = {};
      for (const name of names) {
        const alias = options.aliases?.[name];
        if (alias) {
          aliasesPayload[name] = alias;
          const parentIcon = options.icons[alias.parent];
          if (parentIcon && !options.omitIcons?.has(alias.parent)) {
            iconsPayload[alias.parent] = parentIcon;
          }
          continue;
        }
        if (options.omitIcons?.has(name)) {
          continue;
        }
        const icon = options.icons[name];
        if (icon) {
          iconsPayload[name] = icon;
        }
      }
      return jsonResponse({
        prefix: options.prefix,
        width: options.width ?? 24,
        height: options.height ?? 24,
        icons: iconsPayload,
        aliases: aliasesPayload,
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
    isDefaultScope?: boolean;
    localSynced?: boolean;
    activeSnapshotVer?: number;
    iconCount?: number;
    config?: Record<string, unknown>;
  } = {},
): IconSourceItem {
  const prefix = options.prefix ?? 'lucide';
  return createSourceRecord(orm, {
    id,
    kind: 'iconify',
    code: `iconify:${prefix}:${id}`,
    name: `Iconify ${prefix}`,
    author: 'Lucide Contributors',
    license: 'ISC',
    licenseUrl: 'https://example.com/license',
    homepageUrl: 'https://example.com/source',
    enabled: options.enabled ?? false,
    isDefaultScope: options.isDefaultScope ?? false,
    config: { prefix, ...(options.config ?? {}) },
    localSynced: options.localSynced ?? false,
    activeSnapshotVer: options.activeSnapshotVer ?? 0,
    iconCount: options.iconCount ?? 0,
    now: 1000,
  });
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

async function expectAppError(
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
const SETTINGS_BODY = '<rect x="3" y="3" width="18" height="18"/>';

describe('syncIconifySource', () => {
  it('syncs a full iconify collection atomically on first run', async () => {
    const source = seedIconifySource('src-first', {
      prefix: 'lucide',
      enabled: true,
      isDefaultScope: true,
    });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: {
        house: { body: HOUSE_BODY },
        search: { body: SEARCH_BODY },
        settings: { body: SETTINGS_BODY },
      },
      uncategorized: ['settings'],
      categories: {
        Navigation: ['house'],
        Action: ['search'],
      },
    });
    const service = makeService(server.fetchImpl, { batchSize: 2, now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(true);
    expect(result.error).toBeNull();
    expect(result.source.localSynced).toBe(true);
    expect(result.source.activeSnapshotVer).toBe(1);
    expect(result.source.iconCount).toBe(3);
    expect(result.source.lastSyncStatus).toBe('success');
    expect(result.source.lastSyncAt).toBe(5000);
    expect(result.source.lastSyncError).toBeNull();
    expect(result.source.enabled).toBe(true);
    expect(result.source.isDefaultScope).toBe(true);
    expect(result.source.updatedAt).toBe(5000);

    expect(server.requests).toHaveLength(3);
    const collectionRequest = server.requests[0]!;
    expect(collectionRequest.url).toBe('https://api.iconify.test/collection?prefix=lucide');
    expect(collectionRequest.init?.credentials).toBe('omit');
    const firstHeaders = collectionRequest.init?.headers as Record<string, string> | undefined;
    expect(firstHeaders?.Accept).toBe('application/json');
    expect(firstHeaders?.Cookie).toBeUndefined();
    expect(firstHeaders?.Authorization).toBeUndefined();

    const requestedNames: string[] = [];
    for (const request of server.requests.slice(1)) {
      const url = new URL(request.url);
      expect(url.pathname).toBe('/lucide.json');
      expect(Array.from(url.searchParams.keys())).toEqual(['icons']);
      const names = (url.searchParams.get('icons') ?? '').split(',').filter(Boolean);
      expect(names.length).toBeLessThanOrEqual(2);
      requestedNames.push(...names);
      expect(request.init?.credentials).toBe('omit');
    }
    expect(requestedNames.sort()).toEqual(['house', 'search', 'settings']);

    const rows = orm
      .select()
      .from(sourceIcons)
      .where(eq(sourceIcons.sourceId, source.id))
      .all();
    expect(rows).toHaveLength(3);
    const byKey = new Map(rows.map((row) => [row.iconKey, row]));
    expect(byKey.get('house')?.category).toBe('Navigation');
    expect(byKey.get('search')?.category).toBe('Action');
    expect(byKey.get('settings')?.category).toBeNull();
    for (const row of rows) {
      expect(row.snapshotVer).toBe(1);
      expect(row.svgBody.startsWith('<svg')).toBe(true);
      expect(row.viewBox).toBe('0 0 24 24');
      expect(row.width).toBe(24);
      expect(row.height).toBe(24);
    }

    const adapter = new LocalFtsAdapter({ sqlite, orm }, result.source);
    const searchResult = await adapter.search({ query: 'house', start: 0, limit: 24 });
    expect(searchResult.total).toBe(1);
    expect(searchResult.results[0]?.iconKey).toBe('house');
    expect(searchResult.results[0]?.local).toBe(true);
    expect(searchResult.results[0]?.svg.startsWith('<svg')).toBe(true);
  });

  it('resolves iconify aliases and per-icon dimensions', async () => {
    const source = seedIconifySource('src-alias', { prefix: 'heroicons' });
    const server = createIconifyServer({
      prefix: 'heroicons',
      icons: {
        'circle-check': { body: HOUSE_BODY, width: 20, height: 20 },
      },
      aliases: {
        'check-circle': { parent: 'circle-check' },
      },
      uncategorized: ['circle-check', 'check-circle'],
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(true);
    expect(result.source.iconCount).toBe(2);
    expect(countIcons(source.id, 1)).toBe(2);
    const rows = orm
      .select()
      .from(sourceIcons)
      .where(eq(sourceIcons.sourceId, source.id))
      .all();
    const aliasRow = rows.find((row) => row.iconKey === 'check-circle');
    const parentRow = rows.find((row) => row.iconKey === 'circle-check');
    expect(aliasRow).toBeDefined();
    expect(parentRow).toBeDefined();
    expect(aliasRow?.width).toBe(20);
    expect(aliasRow?.height).toBe(20);
    expect(aliasRow?.viewBox).toBe('0 0 20 20');
    expect(aliasRow?.svgBody).toBe(parentRow?.svgBody);
  });

  it('switches to a new snapshot and cleans old rows and FTS entries on update', async () => {
    const source = seedIconifySource('src-update', { prefix: 'lucide', enabled: true });
    const firstServer = createIconifyServer({
      prefix: 'lucide',
      icons: {
        house: { body: HOUSE_BODY },
        'old-only': { body: SEARCH_BODY },
      },
      uncategorized: ['house', 'old-only'],
    });
    const firstService = makeService(firstServer.fetchImpl, { now: () => 5000 });
    const first = await firstService.syncIconifySource(source.id);
    expect(first.success).toBe(true);
    expect(first.source.activeSnapshotVer).toBe(1);
    expect(first.source.iconCount).toBe(2);

    const secondServer = createIconifyServer({
      prefix: 'lucide',
      icons: {
        house: { body: HOUSE_BODY },
        search: { body: SETTINGS_BODY },
      },
      uncategorized: ['house', 'search'],
    });
    const secondService = makeService(secondServer.fetchImpl, { now: () => 6000 });
    const second = await secondService.syncIconifySource(source.id);

    expect(second.success).toBe(true);
    expect(second.source.localSynced).toBe(true);
    expect(second.source.activeSnapshotVer).toBe(2);
    expect(second.source.iconCount).toBe(2);
    expect(second.source.lastSyncAt).toBe(6000);
    expect(countIcons(source.id, 1)).toBe(0);
    expect(countIcons(source.id, 2)).toBe(2);
    expect(countIcons(source.id)).toBe(2);

    const adapter = new LocalFtsAdapter({ sqlite, orm }, second.source);
    const oldSearch = await adapter.search({ query: 'old-only', start: 0, limit: 24 });
    expect(oldSearch.total).toBe(0);
    const newSearch = await adapter.search({ query: 'search', start: 0, limit: 24 });
    expect(newSearch.total).toBe(1);
    expect(newSearch.results[0]?.iconKey).toBe('search');

    const staleFts = sqlite
      .prepare('SELECT rowid FROM source_icons_fts WHERE source_icons_fts MATCH ?')
      .all('"old"');
    expect(staleFts).toHaveLength(0);
  });

  it('retries a transient network error for a batch and succeeds', async () => {
    const source = seedIconifySource('src-retry', { prefix: 'lucide' });
    let batchCalls = 0;
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
      overrideBatch: () => {
        batchCalls += 1;
        return batchCalls === 1 ? 'network-error' : null;
      },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(true);
    expect(result.source.activeSnapshotVer).toBe(1);
    expect(batchCalls).toBe(2);
    const batchRequests = server.requests.filter(
      (request) => new URL(request.url).pathname === '/lucide.json',
    );
    expect(batchRequests).toHaveLength(2);
  });

  it('keeps local_synced false and leaves no nextVer rows when first sync fails', async () => {
    const source = seedIconifySource('src-fail-first', { prefix: 'lucide' });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
      overrideBatch: () => 'network-error',
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Iconify 服务不可达');
    expect(result.error).toContain('SOURCE_UNAVAILABLE');
    expect(result.source.localSynced).toBe(false);
    expect(result.source.activeSnapshotVer).toBe(0);
    expect(result.source.iconCount).toBe(0);
    expect(result.source.lastSyncStatus).toBe('failed');
    expect(result.source.lastSyncError).toContain('SOURCE_UNAVAILABLE');
    expect(result.source.lastSyncAt).toBeNull();
    expect(result.source.enabled).toBe(false);
    expect(result.source.isDefaultScope).toBe(false);
    expect(countIcons(source.id)).toBe(0);
    expect(countIcons(source.id, 1)).toBe(0);

    const batchRequests = server.requests.filter(
      (request) => new URL(request.url).pathname === '/lucide.json',
    );
    expect(batchRequests).toHaveLength(2);
    const status = service.getSyncStatus(source.id);
    expect(status.isSyncing).toBe(false);
    expect(status.lastSyncStatus).toBe('failed');
    expect(status.localSynced).toBe(false);
  });

  it('keeps the previous snapshot and last success time when an update fails', async () => {
    const source = seedIconifySource('src-update-fail', { prefix: 'lucide', enabled: true });
    const firstServer = createIconifyServer({
      prefix: 'lucide',
      icons: {
        keep: { body: HOUSE_BODY },
        old: { body: SEARCH_BODY },
      },
      uncategorized: ['keep', 'old'],
    });
    const firstService = makeService(firstServer.fetchImpl, { now: () => 5000 });
    const first = await firstService.syncIconifySource(source.id);
    expect(first.success).toBe(true);
    expect(first.source.activeSnapshotVer).toBe(1);

    const failingServer = createIconifyServer({
      prefix: 'lucide',
      icons: {
        keep: { body: HOUSE_BODY },
        second: { body: SETTINGS_BODY },
        third: { body: SEARCH_BODY },
      },
      uncategorized: ['keep', 'second', 'third'],
      overrideBatch: (names) => {
        if (names.includes('third')) {
          return jsonResponse({ error: 'server error' }, 500);
        }
        return null;
      },
    });
    const failingService = makeService(failingServer.fetchImpl, {
      batchSize: 2,
      now: () => 6000,
    });
    const second = await failingService.syncIconifySource(source.id);

    expect(second.success).toBe(false);
    expect(second.error).toContain('错误状态 500');
    expect(second.error).toContain('SOURCE_UNAVAILABLE');
    expect(second.source.localSynced).toBe(true);
    expect(second.source.activeSnapshotVer).toBe(1);
    expect(second.source.iconCount).toBe(2);
    expect(second.source.lastSyncStatus).toBe('failed');
    expect(second.source.lastSyncError).toContain('错误状态 500');
    expect(second.source.lastSyncAt).toBe(5000);
    expect(second.source.enabled).toBe(true);
    expect(countIcons(source.id, 1)).toBe(2);
    expect(countIcons(source.id, 2)).toBe(0);
    expect(countIcons(source.id)).toBe(2);

    const adapter = new LocalFtsAdapter({ sqlite, orm }, second.source);
    const keepSearch = await adapter.search({ query: 'keep', start: 0, limit: 24 });
    expect(keepSearch.total).toBe(1);
    const secondSearch = await adapter.search({ query: 'second', start: 0, limit: 24 });
    expect(secondSearch.total).toBe(0);
  });

  it('syncs Google-style icons containing safe SVG filters and internal gradient hrefs', async () => {
    const source = seedIconifySource('src-google-filter', { prefix: 'material-symbols', enabled: true });
    const filteredBody =
      '<defs><filter id="f1"><feFlood flood-opacity="0" result="bg"/><feGaussianBlur stdDeviation="0.5"/><feBlend in="SourceGraphic" in2="bg"/></filter>' +
      '<linearGradient id="g0"><stop offset="0" stop-color="#4285f4"/></linearGradient>' +
      '<linearGradient id="g1" xlink:href="#g0"/></defs>' +
      '<g filter="url(#f1)"><path d="M4 4h16v16H4z" fill="url(#g1)"/></g>';
    const server = createIconifyServer({
      prefix: 'material-symbols',
      icons: {
        'filtered-badge': { body: filteredBody },
      },
      uncategorized: ['filtered-badge'],
    });
    const service = makeService(server.fetchImpl, { now: () => 5500 });
    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(true);
    expect(result.source.iconCount).toBe(1);
    expect(result.source.activeSnapshotVer).toBe(1);
    expect(countIcons(source.id, 1)).toBe(1);
  });

  it('fails the sync when an icon fails SVG sanitization and keeps the old snapshot', async () => {
    const source = seedIconifySource('src-sanitize', { prefix: 'lucide', enabled: true });
    const firstServer = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
    });
    const firstService = makeService(firstServer.fetchImpl, { now: () => 5000 });
    const first = await firstService.syncIconifySource(source.id);
    expect(first.success).toBe(true);

    const secondServer = createIconifyServer({
      prefix: 'lucide',
      icons: {
        house: { body: HOUSE_BODY },
        evil: { body: '<path d="M0 0h10v10z" onclick="alert(1)"/>' },
      },
      uncategorized: ['house', 'evil'],
    });
    const secondService = makeService(secondServer.fetchImpl, { now: () => 6000 });
    const second = await secondService.syncIconifySource(source.id);

    expect(second.success).toBe(false);
    expect(second.error).toContain('安全校验');
    expect(second.error).toContain('SYNC_SVG_INVALID');
    expect(second.source.activeSnapshotVer).toBe(1);
    expect(second.source.iconCount).toBe(1);
    expect(second.source.lastSyncStatus).toBe('failed');
    expect(second.source.lastSyncAt).toBe(5000);
    expect(countIcons(source.id, 1)).toBe(1);
    expect(countIcons(source.id, 2)).toBe(0);

    const adapter = new LocalFtsAdapter({ sqlite, orm }, second.source);
    const houseSearch = await adapter.search({ query: 'house', start: 0, limit: 24 });
    expect(houseSearch.total).toBe(1);
  });

  it('fails without any request when source metadata is incomplete', async () => {
    const source = seedIconifySource('src-meta', { prefix: 'lucide' });
    orm
      .update(iconSources)
      .set({ author: '', license: '  ' })
      .where(eq(iconSources.id, source.id))
      .run();
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(false);
    expect(result.error).toContain('元信息');
    expect(result.error).toContain('author');
    expect(result.error).toContain('license');
    expect(result.error).toContain('SOURCE_INVALID_METADATA');
    expect(result.source.lastSyncStatus).toBe('failed');
    expect(result.source.localSynced).toBe(false);
    expect(result.source.lastSyncAt).toBeNull();
    expect(server.requests).toHaveLength(0);
    expect(countIcons(source.id)).toBe(0);
  });

  it('records SOURCE_UNAVAILABLE in offline mode without any request', async () => {
    const synced = seedIconifySource('src-offline-synced', {
      prefix: 'lucide',
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
    });
    orm
      .update(iconSources)
      .set({ lastSyncAt: 777, lastSyncStatus: 'success' })
      .where(eq(iconSources.id, synced.id))
      .run();
    orm
      .insert(sourceIcons)
      .values({
        id: 'offline-old-house',
        sourceId: synced.id,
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
    const fresh = seedIconifySource('src-offline-fresh', { prefix: 'tabler' });
    let fetchCalls = 0;
    const spyFetch = (async (): Promise<Response> => {
      fetchCalls += 1;
      return jsonResponse({ error: 'should not be called' }, 500);
    }) as typeof fetch;
    const service = makeService(spyFetch, {
      config: { offlineMode: true },
      now: () => 5000,
    });

    const syncedResult = await service.syncIconifySource(synced.id);
    expect(syncedResult.success).toBe(false);
    expect(syncedResult.error).toContain('离线模式');
    expect(syncedResult.error).toContain('SOURCE_UNAVAILABLE');
    expect(syncedResult.source.localSynced).toBe(true);
    expect(syncedResult.source.activeSnapshotVer).toBe(1);
    expect(syncedResult.source.iconCount).toBe(1);
    expect(syncedResult.source.lastSyncStatus).toBe('failed');
    expect(syncedResult.source.lastSyncError).toContain('离线模式');
    expect(syncedResult.source.lastSyncAt).toBe(777);
    expect(syncedResult.source.enabled).toBe(true);
    expect(countIcons(synced.id)).toBe(1);
    expect(countIcons(synced.id, 2)).toBe(0);

    const adapter = new LocalFtsAdapter({ sqlite, orm }, syncedResult.source);
    const houseSearch = await adapter.search({ query: 'house', start: 0, limit: 24 });
    expect(houseSearch.total).toBe(1);

    const freshResult = await service.syncIconifySource(fresh.id);
    expect(freshResult.success).toBe(false);
    expect(freshResult.error).toContain('离线模式');
    expect(freshResult.source.localSynced).toBe(false);
    expect(freshResult.source.activeSnapshotVer).toBe(0);
    expect(freshResult.source.lastSyncStatus).toBe('failed');
    expect(freshResult.source.lastSyncAt).toBeNull();
    expect(countIcons(fresh.id)).toBe(0);
    expect(fetchCalls).toBe(0);
  });

  it('fails when fetched icon names do not match the collection manifest', async () => {
    const source = seedIconifySource('src-missing-icon', { prefix: 'lucide' });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: {
        present: { body: HOUSE_BODY },
        missing: { body: SEARCH_BODY },
      },
      uncategorized: ['present', 'missing'],
      omitIcons: new Set(['missing']),
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(false);
    expect(result.error).toContain('图标数据缺失');
    expect(result.error).toContain('SYNC_COUNT_MISMATCH');
    expect(result.source.localSynced).toBe(false);
    expect(result.source.activeSnapshotVer).toBe(0);
    expect(result.source.lastSyncStatus).toBe('failed');
    expect(countIcons(source.id)).toBe(0);
  });

  it('rejects a mismatched prefix in the collection response', async () => {
    const source = seedIconifySource('src-prefix-mismatch', { prefix: 'lucide' });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      overrideCollection: {
        prefix: 'other',
        total: 1,
        uncategorized: ['house'],
      },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(false);
    expect(result.error).toContain('前缀');
    expect(result.error).toContain('SOURCE_INVALID_RESPONSE');
    expect(result.source.localSynced).toBe(false);
    expect(result.source.lastSyncStatus).toBe('failed');
    expect(countIcons(source.id)).toBe(0);
  });

  it('rejects concurrent syncs of the same source with SYNC_IN_PROGRESS', async () => {
    const source = seedIconifySource('src-concurrent', {
      prefix: 'lucide',
      enabled: true,
      isDefaultScope: true,
    });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let gated = 0;
    const gatedFetch = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
      const urlString = fetchUrl(input);
      if (urlString.includes('/collection') && gated === 0) {
        gated += 1;
        await gate;
      }
      return server.fetchImpl(input, init);
    }) as typeof fetch;
    const service = makeService(gatedFetch, { now: () => 5000 });

    const firstPromise = service.syncIconifySource(source.id);
    const statusWhileSyncing = service.getSyncStatus(source.id);
    expect(statusWhileSyncing.isSyncing).toBe(true);
    expect(statusWhileSyncing.lastSyncStatus).toBe('syncing');
    expect(statusWhileSyncing.lastSyncError).toBeNull();
    expect(statusWhileSyncing.enabled).toBe(true);
    expect(statusWhileSyncing.activeSnapshotVer).toBe(0);
    expect(statusWhileSyncing.localSynced).toBe(false);

    await expectAppError(
      service.syncIconifySource(source.id),
      409,
      'SYNC_IN_PROGRESS',
    );

    release();
    const firstResult = await firstPromise;
    expect(firstResult.success).toBe(true);
    expect(firstResult.source.activeSnapshotVer).toBe(1);
    expect(firstResult.source.enabled).toBe(true);
    expect(firstResult.source.isDefaultScope).toBe(true);
    expect(service.isSyncing(source.id)).toBe(false);

    const third = await service.syncIconifySource(source.id);
    expect(third.success).toBe(true);
    expect(third.source.activeSnapshotVer).toBe(2);
    expect(third.source.iconCount).toBe(1);
  });

  it('allows different sources to sync independently without blocking each other', async () => {
    const lucideSource = seedIconifySource('src-parallel-a', { prefix: 'lucide' });
    const tablerSource = seedIconifySource('src-parallel-b', { prefix: 'tabler' });
    const lucideServer = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
    });
    const tablerServer = createIconifyServer({
      prefix: 'tabler',
      icons: { home: { body: SETTINGS_BODY } },
      uncategorized: ['home'],
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let gated = 0;
    const combinedFetch = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
      const urlString = fetchUrl(input);
      const parsed = new URL(urlString);
      if (parsed.pathname.includes('tabler') || parsed.searchParams.get('prefix') === 'tabler') {
        return tablerServer.fetchImpl(input, init);
      }
      if (parsed.pathname === '/collection' && gated === 0) {
        gated += 1;
        await gate;
      }
      return lucideServer.fetchImpl(input, init);
    }) as typeof fetch;
    const service = makeService(combinedFetch, { now: () => 5000 });

    const lucidePromise = service.syncIconifySource(lucideSource.id);
    const tablerResult = await service.syncIconifySource(tablerSource.id);
    expect(tablerResult.success).toBe(true);
    expect(tablerResult.source.activeSnapshotVer).toBe(1);
    expect(tablerResult.source.iconCount).toBe(1);
    expect(countIcons(tablerSource.id, 1)).toBe(1);

    const lucideStatus = service.getSyncStatus(lucideSource.id);
    expect(lucideStatus.isSyncing).toBe(true);
    expect(lucideStatus.lastSyncStatus).toBe('syncing');

    release();
    const lucideResult = await lucidePromise;
    expect(lucideResult.success).toBe(true);
    expect(lucideResult.source.activeSnapshotVer).toBe(1);
    expect(lucideResult.source.iconCount).toBe(1);
    expect(countIcons(lucideSource.id, 1)).toBe(1);
  });

  it('syncs a disabled source without changing enabled state or default scope', async () => {
    const source = seedIconifySource('src-disabled', {
      prefix: 'lucide',
      enabled: false,
      isDefaultScope: false,
    });
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
      uncategorized: ['house'],
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    const result = await service.syncIconifySource(source.id);

    expect(result.success).toBe(true);
    expect(result.source.enabled).toBe(false);
    expect(result.source.isDefaultScope).toBe(false);
    expect(result.source.localSynced).toBe(true);
    expect(result.source.activeSnapshotVer).toBe(1);
  });

  it('throws 404 for a missing source and 400 for a non-iconify source', async () => {
    const server = createIconifyServer({
      prefix: 'lucide',
      icons: { house: { body: HOUSE_BODY } },
    });
    const service = makeService(server.fetchImpl, { now: () => 5000 });

    await expectAppError(service.syncIconifySource('no-such-source'), 404, 'SOURCE_NOT_FOUND');

    const localSource = createSourceRecord(orm, {
      id: 'local-src',
      kind: 'local_json',
      code: 'local:src',
      name: '本地图标库',
      author: 'Team',
      license: 'MIT',
      localSynced: true,
      activeSnapshotVer: 1,
      now: 1000,
    });
    await expectAppError(service.syncIconifySource(localSource.id), 400, 'SOURCE_NOT_SUPPORTED');
    expect(server.requests).toHaveLength(0);
  });
});
