import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createOrm,
  openSqliteDatabase,
  type OrmDatabase,
  type SqliteDatabase,
} from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { sourceIcons } from '@src/server/db/schema.js';
import { SourceAdapterError, SOURCE_ERROR_CODES } from '@src/server/modules/sources/adapter.js';
import {
  createLocalFtsAdapter,
  createLocalFtsAdapters,
  listLocalFtsSources,
  LocalFtsAdapter,
} from '@src/server/modules/sources/local-fts.js';
import { createSourceRecord, getSourceById, updateSourceRecord } from '@src/server/modules/sources/repository.js';

let dataDir: string;
let dbFile: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-local-fts-'));
  dbFile = path.join(dataDir, 'rinova.db');
  sqlite = openSqliteDatabase(dbFile);
  runMigrations(sqlite);
  orm = createOrm(sqlite);
});

afterEach(() => {
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

interface SeedSourceOptions {
  kind?: 'iconify' | 'custom_url' | 'local_json' | 'local_zip';
  code?: string;
  name?: string;
  enabled?: boolean;
  isDefaultScope?: boolean;
  localSynced?: boolean;
  activeSnapshotVer?: number;
  config?: Record<string, unknown>;
  licenseUrl?: string | null;
  homepageUrl?: string | null;
}

function seedSource(id: string, options: SeedSourceOptions = {}) {
  const kind = options.kind ?? 'local_json';
  return createSourceRecord(orm, {
    id,
    kind,
    code: options.code ?? `local:${id}`,
    name: options.name ?? `Source ${id}`,
    author: 'Rinova Contributors',
    license: 'MIT',
    licenseUrl: options.licenseUrl ?? 'https://example.com/license',
    homepageUrl: options.homepageUrl ?? 'https://example.com/source',
    enabled: options.enabled ?? true,
    isDefaultScope: options.isDefaultScope ?? false,
    config: options.config ?? {},
    localSynced: options.localSynced ?? true,
    activeSnapshotVer: options.activeSnapshotVer ?? 1,
    now: 1000,
  });
}

interface SeedIconOptions {
  snapshotVer?: number;
  displayName?: string;
  tagsText?: string;
  category?: string | null;
  svgBody?: string;
  width?: number;
  height?: number;
  viewBox?: string;
  licenseOverride?: string | null;
}

function seedIcon(sourceId: string, iconKey: string, options: SeedIconOptions = {}): void {
  orm
    .insert(sourceIcons)
    .values({
      id: `${sourceId}:${options.snapshotVer ?? 1}:${iconKey}`,
      sourceId,
      snapshotVer: options.snapshotVer ?? 1,
      iconKey,
      displayName: options.displayName ?? iconKey,
      tagsText: options.tagsText ?? '',
      category: options.category ?? null,
      svgBody: options.svgBody ?? '<path d="M0 0h24v24H0z"/>',
      width: options.width ?? 24,
      height: options.height ?? 24,
      viewBox: options.viewBox ?? '0 0 24 24',
      licenseOverride: options.licenseOverride ?? null,
    })
    .run();
}

async function expectAdapterError(
  promise: Promise<unknown>,
  code: string,
): Promise<SourceAdapterError> {
  try {
    await promise;
    throw new Error(`expected SourceAdapterError ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(SourceAdapterError);
    const adapterError = error as SourceAdapterError;
    expect(adapterError.code).toBe(code);
    return adapterError;
  }
}

describe('LocalFtsAdapter search', () => {
  it('matches English icon keys with exact and prefix tokens', async () => {
    seedSource('s1');
    seedIcon('s1', 'search-alt', { displayName: '搜索框', tagsText: 'find', category: 'Action' });
    seedIcon('s1', 'house', { displayName: '主页', tagsText: 'home', category: 'Navigation' });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');

    const exact = await adapter.search({ query: 'search', start: 0, limit: 24 });
    expect(exact.total).toBe(1);
    expect(exact.results[0]?.iconKey).toBe('search-alt');

    const prefix = await adapter.search({ query: 'hou', start: 0, limit: 24 });
    expect(prefix.results[0]?.iconKey).toBe('house');

    const combined = await adapter.search({ query: 'search alt', start: 0, limit: 24 });
    expect(combined.results.map((item) => item.iconKey)).toEqual(['search-alt']);

    const miss = await adapter.search({ query: 'lucide', start: 0, limit: 24 });
    expect(miss.total).toBe(0);
    expect(miss.results).toEqual([]);
  });

  it('matches Chinese display names, tags and category including contains', async () => {
    seedSource('s1');
    seedIcon('s1', 'search-alt', {
      displayName: '搜索框图标',
      tagsText: '查找 放大镜',
      category: '操作类',
    });
    seedIcon('s1', 'house', {
      displayName: '主页',
      tagsText: '首页',
      category: '导航',
    });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');

    const display = await adapter.search({ query: '搜索', start: 0, limit: 24 });
    expect(display.results.map((item) => item.iconKey)).toEqual(['search-alt']);

    const contains = await adapter.search({ query: '索框', start: 0, limit: 24 });
    expect(contains.results.map((item) => item.iconKey)).toEqual(['search-alt']);

    const tags = await adapter.search({ query: '查找', start: 0, limit: 24 });
    expect(tags.results.map((item) => item.iconKey)).toEqual(['search-alt']);

    const category = await adapter.search({ query: '导航', start: 0, limit: 24 });
    expect(category.results.map((item) => item.iconKey)).toEqual(['house']);
  });

  it('isolates sources and only reads active snapshot versions', async () => {
    seedSource('s1', { code: 'local:a', activeSnapshotVer: 2 });
    seedSource('s2', { code: 'local:b' });
    seedIcon('s1', 'search-old', { snapshotVer: 1 });
    seedIcon('s1', 'search-new', { snapshotVer: 2, displayName: '搜索' });
    seedIcon('s2', 'search-new', { snapshotVer: 1, displayName: '搜索' });

    const adapter1 = createLocalFtsAdapter({ sqlite, orm }, 's1');
    const result1 = await adapter1.search({ query: 'search', start: 0, limit: 24 });
    expect(result1.results.map((item) => item.iconKey)).toEqual(['search-new']);
    expect(result1.results[0]?.sourceId).toBe('s1');

    const adapter2 = createLocalFtsAdapter({ sqlite, orm }, 's2');
    const result2 = await adapter2.search({ query: 'search', start: 0, limit: 24 });
    expect(result2.results.map((item) => item.sourceId)).toEqual(['s2']);
    expect(result2.results.every((item) => item.sourceId === 's2')).toBe(true);
  });

  it('paginates results with start and limit', async () => {
    seedSource('s1');
    seedIcon('s1', 'search-a', { displayName: '搜索 A' });
    seedIcon('s1', 'search-b', { displayName: '搜索 B' });
    seedIcon('s1', 'search-c', { displayName: '搜索 C' });
    seedIcon('s1', 'search-d', { displayName: '搜索 D' });
    seedIcon('s1', 'search-e', { displayName: '搜索 E' });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');

    const first = await adapter.search({ query: 'search', start: 0, limit: 2 });
    expect(first.total).toBe(5);
    expect(first.results).toHaveLength(2);
    expect(first.hasMore).toBe(true);

    const second = await adapter.search({ query: 'search', start: 2, limit: 2 });
    expect(second.total).toBe(5);
    expect(second.results).toHaveLength(2);
    expect(second.hasMore).toBe(true);
    expect(second.results[0]?.iconKey).not.toBe(first.results[0]?.iconKey);

    const last = await adapter.search({ query: 'search', start: 4, limit: 2 });
    expect(last.results).toHaveLength(1);
    expect(last.hasMore).toBe(false);

    const beyond = await adapter.search({ query: 'search', start: 10, limit: 2 });
    expect(beyond.results).toEqual([]);
    expect(beyond.total).toBe(5);
    expect(beyond.hasMore).toBe(false);
  });

  it('browses a sorted snapshot for blank queries', async () => {
    seedSource('s1');
    seedIcon('s1', 'house');
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');
    seedIcon('s1', 'arrow');
    const result = await adapter.search({ query: '   ', start: 1, limit: 1 });
    expect(result).toMatchObject({ results: [{ iconKey: 'house' }], total: 2, hasMore: false });
  });

  it('maps icons to SourceIconItem with full SVG and license metadata', async () => {
    seedSource('iconify:lucide', {
      kind: 'iconify',
      code: 'iconify:lucide',
      name: 'Lucide',
      config: { prefix: 'lucide', collectionName: 'Lucide', sourceUrl: 'https://lucide.dev' },
    });
    seedIcon('iconify:lucide', 'search', {
      displayName: '搜索',
      svgBody: '<path d="M1 1h10"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
    });
    const adapter = new LocalFtsAdapter({ sqlite, orm }, getSourceById(orm, 'iconify:lucide')!);
    const result = await adapter.search({ query: 'search', start: 0, limit: 10 });
    expect(result.results).toHaveLength(1);
    const item = result.results[0];
    expect(item).toMatchObject({
      sourceId: 'iconify:lucide',
      sourceCode: 'iconify:lucide',
      sourceKind: 'iconify',
      sourceName: 'Lucide',
      iconKey: 'search',
      iconName: 'search',
      displayName: '搜索',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      author: 'Rinova Contributors',
      license: 'MIT',
      licenseUrl: 'https://example.com/license',
      sourceUrl: 'https://lucide.dev',
      collectionName: 'Lucide',
      originalId: 'lucide:search',
      local: true,
    });
    expect(item?.svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(item?.svg).toContain('viewBox="0 0 24 24"');
    expect(item?.svg).toContain('width="24"');
    expect(item?.svg).toContain('height="24"');
    expect(item?.svg).toContain('<path d="M1 1h10"/>');
    expect(item?.svg.endsWith('</svg>')).toBe(true);
  });

  it('uses license overrides and preserves complete SVG bodies', async () => {
    seedSource('s1', { code: 'local:custom', name: 'Custom' });
    seedIcon('s1', 'full-svg', {
      displayName: '完整 SVG',
      svgBody: '<svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>',
      licenseOverride: 'Apache-2.0',
    });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');
    const response = await adapter.fetchIcons({ iconKeys: ['full-svg'] });
    expect(response.failures).toEqual([]);
    expect(response.icons).toHaveLength(1);
    const item = response.icons[0];
    expect(item?.license).toBe('Apache-2.0');
    expect(item?.licenseUrl).toBe('https://example.com/license');
    expect(item?.svg).toBe('<svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>');
    expect(item?.originalId).toBe('full-svg');
    expect(item?.collectionName).toBeNull();
  });
});

describe('LocalFtsAdapter guards', () => {
  it('rejects disabled sources', async () => {
    seedSource('s1', { enabled: false });
    seedIcon('s1', 'house');
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');
    await expectAdapterError(
      adapter.search({ query: 'house', start: 0, limit: 10 }),
      SOURCE_ERROR_CODES.SOURCE_DISABLED,
    );
    await expectAdapterError(
      adapter.fetchIcons({ iconKeys: ['house'] }),
      SOURCE_ERROR_CODES.SOURCE_DISABLED,
    );
  });

  it('rejects sources that are not locally synced', async () => {
    seedSource('s1', { localSynced: false, activeSnapshotVer: 0 });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');
    await expectAdapterError(
      adapter.search({ query: 'house', start: 0, limit: 10 }),
      SOURCE_ERROR_CODES.SOURCE_NOT_SYNCED,
    );
  });

  it('rejects custom_url sources and missing sources', async () => {
    seedSource('s1', { kind: 'custom_url', code: 'custom:url' });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');
    await expectAdapterError(
      adapter.search({ query: 'house', start: 0, limit: 10 }),
      SOURCE_ERROR_CODES.SOURCE_NOT_SUPPORTED,
    );
    expect(() => createLocalFtsAdapter({ sqlite, orm }, 'missing')).toThrow(SourceAdapterError);
    try {
      createLocalFtsAdapter({ sqlite, orm }, 'missing');
    } catch (error) {
      expect((error as SourceAdapterError).code).toBe(SOURCE_ERROR_CODES.SOURCE_NOT_FOUND);
    }
  });

  it('reflects later disable and re-enable updates when recreated', async () => {
    seedSource('s1');
    seedIcon('s1', 'house', { displayName: '主页' });
    updateSourceRecord(orm, 's1', { enabled: false });
    const disabled = createLocalFtsAdapter({ sqlite, orm }, 's1');
    await expectAdapterError(
      disabled.search({ query: '主页', start: 0, limit: 10 }),
      SOURCE_ERROR_CODES.SOURCE_DISABLED,
    );
    updateSourceRecord(orm, 's1', { enabled: true });
    const enabled = createLocalFtsAdapter({ sqlite, orm }, 's1');
    const result = await enabled.search({ query: '主页', start: 0, limit: 10 });
    expect(result.results).toHaveLength(1);
  });
});

describe('LocalFtsAdapter fetchIcons', () => {
  it('returns requested icons in order and reports missing keys', async () => {
    seedSource('s1');
    seedIcon('s1', 'house', { displayName: '主页' });
    seedIcon('s1', 'search', { displayName: '搜索' });
    seedIcon('s1', 'old', { snapshotVer: 2 });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');

    const response = await adapter.fetchIcons({
      iconKeys: ['search', 'missing', 'house', 'search'],
    });
    expect(response.icons.map((item) => item.iconKey)).toEqual(['search', 'house']);
    expect(response.failures).toEqual([
      {
        iconKey: 'missing',
        code: SOURCE_ERROR_CODES.SOURCE_ICON_NOT_FOUND,
        message: expect.stringContaining('missing'),
      },
    ]);
  });

  it('returns an empty response when no keys are provided', async () => {
    seedSource('s1');
    const adapter = createLocalFtsAdapter({ sqlite, orm }, 's1');
    const response = await adapter.fetchIcons({ iconKeys: [] });
    expect(response).toEqual({ icons: [], failures: [] });
  });
});

describe('local FTS source listing', () => {
  it('lists only enabled, synced, snapshot-backed non-custom sources', () => {
    seedSource('a', { code: 'local:a' });
    seedSource('b', { code: 'local:b', enabled: false });
    seedSource('c', { code: 'local:c', localSynced: false, activeSnapshotVer: 0 });
    seedSource('d', { code: 'custom:d', kind: 'custom_url' });
    seedSource('e', { code: 'iconify:lucide', kind: 'iconify' });

    expect(listLocalFtsSources(orm).map((source) => source.id)).toEqual(['e', 'a']);
    const ac = createLocalFtsAdapters({ sqlite, orm }, ['a', 'e']);
    expect(ac.map((adapter) => adapter.sourceId)).toEqual(['e', 'a']);
    const onlyE = createLocalFtsAdapters({ sqlite, orm }, ['e', 'b']);
    expect(onlyE.map((adapter) => adapter.sourceId)).toEqual(['e']);
    expect(createLocalFtsAdapters({ sqlite, orm })).toHaveLength(2);
  });
});
