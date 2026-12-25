import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createOrm,
  openSqliteDatabase,
  type OrmDatabase,
  type SqliteDatabase,
} from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { sourceIcons } from '@src/server/db/schema.js';
import { AppError } from '@src/server/errors.js';
import {
  assertAdminActor,
  createAdminSourcesService,
  type AdminSourcesService,
} from '@src/server/modules/sources/admin-service.js';
import { getSourceById, createSourceRecord, listSources } from '@src/server/modules/sources/repository.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-admin-sources-'));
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

const CATALOG = {
  lucide: {
    name: 'Lucide',
    total: 2198,
    author: { name: 'Lucide Contributors', url: 'https://github.com/lucide-icons/lucide' },
    license: {
      title: 'ISC',
      spdx: 'ISC',
      url: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
    },
    samples: ['circle-check', 'house'],
    height: 24,
    category: 'UI 24px',
    tags: ['Precise Shapes', 'Uses Stroke'],
    palette: false,
  },
  tabler: {
    name: 'Tabler Icons',
    total: 6991,
    author: { name: 'Paweł Kuna', url: 'https://github.com/tabler/tabler-icons' },
    license: {
      title: 'MIT',
      spdx: 'MIT',
      url: 'https://github.com/tabler/tabler-icons/blob/main/LICENSE',
    },
    samples: ['home'],
    height: 24,
    category: 'UI 24px',
    tags: ['Uses Stroke'],
    palette: false,
  },
  broken: {
    name: 'Broken Collection',
    total: 4,
    author: {},
    license: {},
  },
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

function createFetchMock(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): { fetchImpl: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

interface ServiceOptions {
  offlineMode?: boolean;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

function createService(options: ServiceOptions = {}): AdminSourcesService {
  return createAdminSourcesService({
    orm,
    sqlite,
    config: {
      offlineMode: options.offlineMode ?? false,
      maxUploadMb: 50,
    },
    apiBaseUrl: options.apiBaseUrl ?? 'https://api.iconify.test',
    fetchImpl: options.fetchImpl,
    timeoutMs: 500,
  });
}

function captureSyncError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected AppError to be thrown');
}

async function captureAsyncError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected AppError to be rejected');
}

function seedIconifySource(options: {
  code: string;
  name: string;
  enabled?: boolean;
  isDefaultScope?: boolean;
  localSynced?: boolean;
  activeSnapshotVer?: number;
  iconCount?: number;
}) {
  return createSourceRecord(orm, {
    kind: 'iconify',
    code: options.code,
    name: options.name,
    author: 'Seed Author',
    license: 'MIT',
    enabled: options.enabled ?? true,
    isDefaultScope: options.isDefaultScope ?? false,
    localSynced: options.localSynced ?? false,
    activeSnapshotVer: options.activeSnapshotVer ?? 0,
    iconCount: options.iconCount ?? 0,
    now: 1000,
  });
}

describe('admin role guard', () => {
  it('allows only admin actors', () => {
    expect(() => assertAdminActor({ role: 'admin' })).not.toThrow();
    const memberError = captureSyncError(() => assertAdminActor({ role: 'member' }));
    expect(memberError.statusCode).toBe(403);
    expect(memberError.code).toBe('FORBIDDEN');
    const anonymousError = captureSyncError(() => assertAdminActor(null));
    expect(anonymousError.statusCode).toBe(403);
    expect(anonymousError.code).toBe('FORBIDDEN');
  });
});

describe('listAdminSources', () => {
  it('returns all sources and only enabled team default source ids', () => {
    const defaultEnabled = seedIconifySource({
      code: 'iconify:a',
      name: 'A',
      enabled: true,
      isDefaultScope: true,
    });
    const notDefault = seedIconifySource({
      code: 'iconify:b',
      name: 'B',
      enabled: true,
      isDefaultScope: false,
    });
    const defaultDisabled = seedIconifySource({
      code: 'iconify:c',
      name: 'C',
      enabled: false,
      isDefaultScope: true,
    });
    const service = createService();
    const result = service.listAdminSources();
    expect(result.sources.map((source) => source.id)).toEqual(
      [defaultEnabled, notDefault, defaultDisabled].map((source) => source.id),
    );
    expect(result.teamDefaultSourceIds).toEqual([defaultEnabled.id]);
  });
});

describe('Iconify catalog', () => {
  it('fetches collections with a clean GET request and backfills source state', async () => {
    const lucide = seedIconifySource({
      code: 'iconify:lucide',
      name: 'Lucide',
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 3,
      iconCount: 20,
    });
    const { fetchImpl, calls } = createFetchMock((url) => {
      expect(url).toBe('https://api.iconify.test/collections');
      return jsonResponse(CATALOG);
    });
    const service = createService({ fetchImpl });
    const response = await service.getIconifyCatalog('');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.init?.credentials).toBe('omit');
    expect(calls[0]?.init?.body).toBeUndefined();
    expect(response.query).toBe('');
    expect(response.total).toBe(3);
    expect(response.items.map((item) => item.prefix)).toEqual(['broken', 'lucide', 'tabler']);

    const lucideItem = response.items.find((item) => item.prefix === 'lucide');
    expect(lucideItem).toMatchObject({
      prefix: 'lucide',
      name: 'Lucide',
      total: 2198,
      authorName: 'Lucide Contributors',
      licenseSpdx: 'ISC',
      sourceId: lucide.id,
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 3,
      missingFields: [],
      canEnable: true,
    });

    const brokenItem = response.items.find((item) => item.prefix === 'broken');
    expect(brokenItem?.missingFields).toEqual(['author.name', 'license.title']);
    expect(brokenItem?.canEnable).toBe(false);
    expect(brokenItem?.sourceId).toBeNull();
    expect(brokenItem?.enabled).toBe(false);
  });

  it('filters by prefix or name case-insensitively', async () => {
    const { fetchImpl } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ fetchImpl });

    const byPrefix = await service.getIconifyCatalog('  LUC  ');
    expect(byPrefix.query).toBe('LUC');
    expect(byPrefix.total).toBe(1);
    expect(byPrefix.items[0]?.prefix).toBe('lucide');

    const byName = await service.getIconifyCatalog('tabler icons');
    expect(byName.total).toBe(1);
    expect(byName.items[0]?.prefix).toBe('tabler');

    const none = await service.getIconifyCatalog('no-such-collection');
    expect(none.total).toBe(0);
    expect(none.items).toEqual([]);
  });

  it('rejects non-json and malformed catalog responses', async () => {
    const nonJson = createFetchMock(
      () => new Response('not-json', { status: 200, headers: { 'content-type': 'text/plain' } }),
    );
    const nonJsonError = await captureAsyncError(
      createService({ fetchImpl: nonJson.fetchImpl }).getIconifyCatalog(),
    );
    expect(nonJsonError.statusCode).toBe(502);
    expect(nonJsonError.code).toBe('SOURCE_INVALID_RESPONSE');

    const list = createFetchMock(() => jsonResponse([1, 2, 3]));
    const listError = await captureAsyncError(
      createService({ fetchImpl: list.fetchImpl }).getIconifyCatalog(),
    );
    expect(listError.statusCode).toBe(502);
    expect(listError.code).toBe('SOURCE_INVALID_RESPONSE');
  });

  it('rejects catalog access in offline mode without network requests', async () => {
    const { fetchImpl, calls } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ offlineMode: true, fetchImpl });
    const error = await captureAsyncError(service.getIconifyCatalog());
    expect(error.statusCode).toBe(503);
    expect(error.code).toBe('SOURCE_OFFLINE_UNAVAILABLE');
    expect(calls).toHaveLength(0);
  });
});

describe('enableIconifySource', () => {
  it('creates a source without downloading icons and is idempotent', async () => {
    const { fetchImpl } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ fetchImpl });

    const first = await service.enableIconifySource('lucide');
    expect(first).toMatchObject({
      kind: 'iconify',
      code: 'iconify:lucide',
      name: 'Lucide',
      author: 'Lucide Contributors',
      license: 'ISC',
      licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
      homepageUrl: 'https://github.com/lucide-icons/lucide',
      enabled: true,
      isDefaultScope: false,
      localSynced: false,
      activeSnapshotVer: 0,
      iconCount: 0,
    });
    expect(first.config).toMatchObject({ prefix: 'lucide', collectionName: 'Lucide' });

    const second = await service.enableIconifySource('lucide');
    expect(second.id).toBe(first.id);
    expect(second.enabled).toBe(true);
    expect(listSources(orm)).toHaveLength(1);
    expect(listSources(orm)[0]?.localSynced).toBe(false);
    expect(listSources(orm)[0]?.activeSnapshotVer).toBe(0);
  });

  it('preserves existing local sync state when re-enabling a synced collection', async () => {
    const { fetchImpl } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ fetchImpl });
    const created = await service.enableIconifySource('lucide');
    sqlite
      .prepare('UPDATE icon_sources SET local_synced = 1, active_snapshot_ver = 2, icon_count = 7 WHERE id = ?')
      .run(created.id);
    service.updateSource(created.id, { enabled: false });

    const reenabled = await service.enableIconifySource('lucide');
    expect(reenabled.enabled).toBe(true);
    expect(reenabled.localSynced).toBe(true);
    expect(reenabled.activeSnapshotVer).toBe(2);
    expect(reenabled.iconCount).toBe(7);
  });

  it('rejects collections missing author or license metadata', async () => {
    const { fetchImpl } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ fetchImpl });
    const error = await captureAsyncError(service.enableIconifySource('broken'));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    expect(error.details).toMatchObject({
      missingFields: ['author.name', 'license.title'],
    });
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects unknown and malformed prefixes', async () => {
    const { fetchImpl, calls } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ fetchImpl });
    const unknown = await captureAsyncError(service.enableIconifySource('missing-set'));
    expect(unknown.statusCode).toBe(404);
    expect(unknown.code).toBe('SOURCE_NOT_FOUND');

    const invalid = await captureAsyncError(service.enableIconifySource('../bad'));
    expect(invalid.statusCode).toBe(400);
    expect(invalid.code).toBe('SOURCE_INVALID_METADATA');
    expect(invalid.details).toMatchObject({ missingFields: ['prefix'] });

    const empty = await captureAsyncError(service.enableIconifySource('   '));
    expect(empty.statusCode).toBe(400);
    expect(calls.filter((call) => call.url.includes('/collections')).length).toBe(1);
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects enabling in offline mode without network requests', async () => {
    const { fetchImpl, calls } = createFetchMock(() => jsonResponse(CATALOG));
    const service = createService({ offlineMode: true, fetchImpl });
    const error = await captureAsyncError(service.enableIconifySource('lucide'));
    expect(error.statusCode).toBe(503);
    expect(error.code).toBe('SOURCE_OFFLINE_UNAVAILABLE');
    expect(calls).toHaveLength(0);
  });
});

describe('updateSource', () => {
  it('trims names and validates empty names', () => {
    const source = seedIconifySource({ code: 'iconify:lucide', name: 'Lucide' });
    const service = createService();
    const updated = service.updateSource(source.id, { name: '  我的 Lucide  ' });
    expect(updated.name).toBe('我的 Lucide');

    const error = captureSyncError(() => service.updateSource(source.id, { name: '   ' }));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    expect(error.details).toMatchObject({ missingFields: ['name'] });
  });

  it('requires enabled sources for the team default scope', () => {
    const disabled = seedIconifySource({
      code: 'iconify:disabled',
      name: 'Disabled',
      enabled: false,
    });
    const service = createService();
    const error = captureSyncError(() =>
      service.updateSource(disabled.id, { isDefaultScope: true }),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_DISABLED');
    expect(getSourceById(orm, disabled.id)?.isDefaultScope).toBe(false);

    const enabled = seedIconifySource({ code: 'iconify:enabled', name: 'Enabled' });
    const defaulted = service.updateSource(enabled.id, { isDefaultScope: true });
    expect(defaulted.isDefaultScope).toBe(true);
    expect(defaulted.enabled).toBe(true);

    const cleared = service.updateSource(enabled.id, { isDefaultScope: false });
    expect(cleared.isDefaultScope).toBe(false);
  });

  it('disabling clears default scope and keeps local icons and sync state', () => {
    const source = seedIconifySource({
      code: 'iconify:lucide',
      name: 'Lucide',
      enabled: true,
      isDefaultScope: true,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
    });
    orm
      .insert(sourceIcons)
      .values({
        id: 'si-1',
        sourceId: source.id,
        snapshotVer: 1,
        iconKey: 'search',
        displayName: '搜索',
        tagsText: 'search',
        category: 'UI',
        svgBody: '<path d="M2 2h8v8H2z"/>',
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
      })
      .run();
    const service = createService();
    const disabled = service.updateSource(source.id, { enabled: false });
    expect(disabled.enabled).toBe(false);
    expect(disabled.isDefaultScope).toBe(false);
    expect(disabled.localSynced).toBe(true);
    expect(disabled.activeSnapshotVer).toBe(1);
    expect(disabled.iconCount).toBe(1);
    const iconRows = orm
      .select()
      .from(sourceIcons)
      .where(eq(sourceIcons.sourceId, source.id))
      .all();
    expect(iconRows).toHaveLength(1);
  });

  it('rejects conflicting disable with default scope request', () => {
    const source = seedIconifySource({
      code: 'iconify:lucide',
      name: 'Lucide',
      enabled: true,
      isDefaultScope: true,
    });
    const service = createService();
    const error = captureSyncError(() =>
      service.updateSource(source.id, { enabled: false, isDefaultScope: true }),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_DISABLED');
    const current = getSourceById(orm, source.id);
    expect(current?.enabled).toBe(true);
    expect(current?.isDefaultScope).toBe(true);
  });

  it('allows enabling and setting default scope together', () => {
    const source = seedIconifySource({
      code: 'iconify:lucide',
      name: 'Lucide',
      enabled: false,
    });
    const service = createService();
    const updated = service.updateSource(source.id, {
      enabled: true,
      isDefaultScope: true,
    });
    expect(updated.enabled).toBe(true);
    expect(updated.isDefaultScope).toBe(true);
  });

  it('returns not found for unknown sources', () => {
    const service = createService();
    const error = captureSyncError(() => service.updateSource('missing-id', { enabled: true }));
    expect(error.statusCode).toBe(404);
    expect(error.code).toBe('SOURCE_NOT_FOUND');
  });
});

describe('成员只读 Iconify 预览', () => {
  it('按相同概念取真实样例，合并重复请求，不新增或启用图库', async () => {
    const before = listSources(orm);
    const names = ['home-outlined', 'search-outlined', 'user-outlined', 'setting-outlined'];
    const mock = createFetchMock(url => {
      if (url.includes('/collection?')) return jsonResponse({
        prefix: 'ant-design', categories: { main: names }, uncategorized: ['home-outlined', 'other'],
      });
      return jsonResponse({
        prefix: 'ant-design', width: 1024, height: 1024,
        icons: Object.fromEntries(names.map(name => [name, { body: '<path d="M1 1h8v8z"/>' }])),
      });
    });
    const service = createService(mock);
    const load = () => service.previewIconify({ mode: 'samples', prefix: 'ant-design', samples: ['other'] });
    const [first, second] = await Promise.all([load(), load()]);
    expect(first.total).toBe(5);
    expect(first.icons.map(icon => icon.name)).toEqual(names);
    expect(first.icons[0]?.svg).toContain('viewBox="0 0 1024 1024"');
    expect(second).toEqual(first);
    expect(await load()).toEqual(first);
    expect(mock.calls).toHaveLength(2);
    expect(listSources(orm)).toEqual(before);
  });

  it('合并分类后分页，过滤危险 SVG，缺少同类时优先采用本库样例', async () => {
    const filler = Array.from({ length: 24 }, (_, index) => 'a-' + index);
    const mock = createFetchMock(url => url.includes('/collection?')
      ? jsonResponse({ prefix: 'demo', uncategorized: filler, categories: { shop: ['cart', 'star', 'star'] } })
      : jsonResponse({ prefix: 'demo', icons: {
          cart: { body: '<script>alert(1)</script><circle cx="8" cy="8" r="6"/>' },
          star: { body: '<circle cx="8" cy="8" r="6"/>' },
        } }));
    const service = createService(mock);
    const result = await service.previewIconify({ mode: 'browse', prefix: 'demo', query: '', page: 2 });
    expect(result.total).toBe(26);
    expect(result.icons[0]).toEqual({ name: 'cart', svg: null });
    expect(result.icons[1]?.svg).toContain('<circle');
    const samples = await service.previewIconify({ mode: 'samples', prefix: 'demo', samples: ['star'] });
    expect(samples.icons.map(icon => icon.name)).toEqual(['star']);
    const empty = await service.previewIconify({ mode: 'browse', prefix: 'demo', query: 'missing', page: 1 });
    expect(empty.icons).toEqual([]);
    expect(mock.calls).toHaveLength(3);
  });

  it('跨库搜索复用中文词典，按前缀去重并限制样例数，离线禁止外联', async () => {
    const mock = createFetchMock(() => jsonResponse({
      icons: ['ep:shopping-cart', 'ep:shopping-cart', 'bad:path/x', 'lucide:shopping-cart',
        'ep:cart-1', 'ep:cart-2', 'ep:cart-3', 'ep:cart-4'], total: 1200,
    }));
    const data = await createService(mock).compareIconify('购物车');
    expect(data.query).toBe('cart');
    expect(data.limited).toBe(true);
    expect(data.groups).toEqual([
      { prefix: 'ep', names: ['shopping-cart', 'cart-1', 'cart-2', 'cart-3'] },
      { prefix: 'lucide', names: ['shopping-cart'] },
    ]);
    const offline = createService({ ...mock, offlineMode: true });
    await expect(offline.compareIconify('cart')).rejects.toMatchObject({ statusCode: 503 });
    await expect(offline.previewIconify({ mode: 'browse', prefix: 'ep', query: '', page: 1 }))
      .rejects.toMatchObject({ statusCode: 503 });
    expect(mock.calls).toHaveLength(1);
  });
});

it('预览响应前缀不匹配时不缓存，重试重新获取', async () => {
  let first = true;
  const mock = createFetchMock(() => {
    if (first) {
      first = false;
      return jsonResponse({ prefix: 'other', uncategorized: ['wrong'] });
    }
    return jsonResponse({ prefix: 'ep', uncategorized: [] });
  });
  const service = createService(mock);
  const browse = () => service.previewIconify({ mode: 'browse', prefix: 'ep', query: '', page: 1 });
  await expect(browse()).rejects.toMatchObject({ code: 'SOURCE_INVALID_RESPONSE' });
  expect((await browse()).total).toBe(0);
  expect(mock.calls).toHaveLength(2);
});
