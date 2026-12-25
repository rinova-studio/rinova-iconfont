import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOrm, openSqliteDatabase, type OrmDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { iconSources, users } from '@src/server/db/schema.js';
import { eq } from 'drizzle-orm';
import { AppError } from '@src/server/errors.js';
import { SOURCE_ERROR_CODES, withSourceTimeout } from '@src/server/modules/sources/adapter.js';
import {
  assertIconifyMetadata,
  collectIconifyMetadataIssues,
  mapIconifyCatalogItem,
  normalizeIconifyCollection,
} from '@src/server/modules/sources/iconify-metadata.js';
import {
  buildSourceSvg,
  mapSourceIconRow,
  mapSourceRow,
  parseSourceConfig,
  readConfigString,
  resolveCollectionName,
  resolveOriginalId,
  resolveSourcePrefix,
  serializeSourceConfig,
  type IconSourceRow,
  type SourceIconRow,
} from '@src/server/modules/sources/mapping.js';
import {
  createSourceRecord,
  getSourceByCode,
  getSourceById,
  listEnabledSources,
  listSources,
  updateSourceRecord,
  upsertIconifySource,
} from '@src/server/modules/sources/repository.js';
import { filterEnabledSourceIds, getUserSearchScope, setUserSearchScope } from '@src/server/modules/sources/scope.js';

let dataDir: string;
let dbFile: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-sources-'));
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

const LUCIDE_COLLECTION = {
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
};

function insertUser(id: string, username = id, now = 1000): void {
  orm
    .insert(users)
    .values({
      id,
      username,
      passwordHash: 'hash',
      displayName: username,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

describe('source mapping helpers', () => {
  it('parses and serializes source config safely', () => {
    expect(parseSourceConfig(null)).toEqual({});
    expect(parseSourceConfig('')).toEqual({});
    expect(parseSourceConfig('not-json')).toEqual({});
    expect(parseSourceConfig('[1,2]')).toEqual({});
    expect(parseSourceConfig('{"prefix":"lucide"}')).toEqual({ prefix: 'lucide' });
    expect(serializeSourceConfig({ prefix: 'lucide' })).toBe('{"prefix":"lucide"}');
    expect(readConfigString({ sourceUrl: '  https://x.test  ' }, 'sourceUrl')).toBe(
      'https://x.test',
    );
    expect(readConfigString({ sourceUrl: '   ' }, 'sourceUrl')).toBeNull();
    expect(readConfigString({ sourceUrl: 1 }, 'sourceUrl')).toBeNull();
  });

  it('builds complete SVG markup from stored body and dimensions', () => {
    expect(
      buildSourceSvg({ svgBody: '<path d="M0 0"/>', width: 24, height: 24, viewBox: '0 0 24 24' }),
    ).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><path d="M0 0"/></svg>',
    );
    expect(
      buildSourceSvg({ svgBody: '<path d="M0 0"/>', width: 16, height: 16, viewBox: '  ' }),
    ).toContain('viewBox="0 0 16 16"');
    expect(
      buildSourceSvg({
        svgBody: '<svg viewBox="0 0 8 8"><path/></svg>',
        width: 8,
        height: 8,
        viewBox: '0 0 8 8',
      }),
    ).toBe('<svg viewBox="0 0 8 8"><path/></svg>');
  });

  it('maps source rows and icon rows to shared response items', () => {
    const sourceRow: IconSourceRow = {
      id: 'src1',
      kind: 'iconify',
      code: 'iconify:lucide',
      name: 'Lucide',
      author: 'Lucide Contributors',
      license: 'ISC',
      licenseUrl: 'https://license.test',
      homepageUrl: 'https://homepage.test',
      enabled: true,
      isDefaultScope: true,
      configJson: '{"prefix":"lucide","collectionName":"Lucide"}',
      localSynced: true,
      activeSnapshotVer: 3,
      iconCount: 2,
      syncScheduleEnabled: false,
      syncCronExpr: null,
      nextSyncAt: null,
      lastSyncStatus: 'success',
      lastSyncAt: 2000,
      lastSyncError: null,
      createdAt: 1000,
      updatedAt: 2000,
    };
    const source = mapSourceRow(sourceRow);
    expect(source).toMatchObject({
      id: 'src1',
      kind: 'iconify',
      code: 'iconify:lucide',
      config: { prefix: 'lucide', collectionName: 'Lucide' },
      enabled: true,
      isDefaultScope: true,
      localSynced: true,
      activeSnapshotVer: 3,
    });
    expect(resolveSourcePrefix(source)).toBe('lucide');
    expect(resolveCollectionName(source)).toBe('Lucide');
    expect(resolveOriginalId(source, 'search')).toBe('lucide:search');
    expect(resolveOriginalId(source, 'mdi:home')).toBe('mdi:home');

    const iconRow: SourceIconRow = {
      id: 'icon1',
      sourceId: 'src1',
      snapshotVer: 3,
      iconKey: 'search',
      displayName: '搜索',
      tagsText: 'find',
      category: 'Action',
      svgBody: '<path d="M1 1"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      licenseOverride: null,
    };
    const item = mapSourceIconRow(iconRow, source);
    expect(item).toMatchObject({
      sourceId: 'src1',
      sourceCode: 'iconify:lucide',
      sourceKind: 'iconify',
      sourceName: 'Lucide',
      iconKey: 'search',
      iconName: 'search',
      displayName: '搜索',
      author: 'Lucide Contributors',
      license: 'ISC',
      licenseUrl: 'https://license.test',
      sourceUrl: 'https://homepage.test',
      collectionName: 'Lucide',
      originalId: 'lucide:search',
      local: true,
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
    });
    expect(item.svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(
      mapSourceIconRow({ ...iconRow, displayName: '  ', licenseOverride: 'MIT' }, source),
    ).toMatchObject({ displayName: 'search', license: 'MIT' });
  });

  it('derives iconify prefix and collection from code when config is empty', () => {
    const source = createSourceRecord(orm, {
      kind: 'iconify',
      code: 'iconify:tabler',
      name: 'Tabler Icons',
      author: 'Paweł Kuna',
      license: 'MIT',
      now: 1000,
    });
    expect(resolveSourcePrefix(source)).toBe('tabler');
    expect(resolveCollectionName(source)).toBe('Tabler Icons');
    expect(resolveOriginalId(source, 'home')).toBe('tabler:home');
  });
});

describe('Iconify metadata helpers', () => {
  it('collects missing metadata fields', () => {
    expect(collectIconifyMetadataIssues(null)).toEqual(['collection']);
    expect(collectIconifyMetadataIssues({})).toEqual(['name', 'author.name', 'license.title']);
    expect(
      collectIconifyMetadataIssues({ name: 'Lucide', author: {}, license: { title: 'ISC' } }),
    ).toEqual(['author.name']);
    expect(collectIconifyMetadataIssues(LUCIDE_COLLECTION)).toEqual([]);
  });

  it('normalizes valid collections and rejects incomplete ones', () => {
    const normalized = normalizeIconifyCollection('lucide', LUCIDE_COLLECTION);
    expect(normalized).toEqual({
      prefix: 'lucide',
      name: 'Lucide',
      total: 2198,
      authorName: 'Lucide Contributors',
      authorUrl: 'https://github.com/lucide-icons/lucide',
      licenseTitle: 'ISC',
      licenseSpdx: 'ISC',
      licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
      category: 'UI 24px',
      tags: ['Precise Shapes', 'Uses Stroke'],
      samples: ['circle-check', 'house'],
      height: 24,
      palette: false,
    });

    expect(() => normalizeIconifyCollection('bad', { name: 'Bad' })).toThrowError(AppError);
    try {
      normalizeIconifyCollection('bad', { name: 'Bad' });
    } catch (error) {
      const appError = error as AppError;
      expect(appError.code).toBe(SOURCE_ERROR_CODES.SOURCE_INVALID_METADATA);
      expect(appError.details).toEqual({ missingFields: ['author.name', 'license.title'] });
    }
    expect(() => assertIconifyMetadata({ name: 'Bad' })).toThrowError(AppError);
    expect(() => assertIconifyMetadata(LUCIDE_COLLECTION)).not.toThrow();
  });

  it('maps Iconify catalog items with optional source state', () => {
    const item = mapIconifyCatalogItem('lucide', LUCIDE_COLLECTION, {
      id: 'src1',
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 2,
    });
    expect(item).toEqual({
      prefix: 'lucide',
      name: 'Lucide',
      total: 2198,
      authorName: 'Lucide Contributors',
      authorUrl: 'https://github.com/lucide-icons/lucide',
      licenseTitle: 'ISC',
      licenseSpdx: 'ISC',
      licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
      category: 'UI 24px',
      tags: ['Precise Shapes', 'Uses Stroke'],
      samples: ['circle-check', 'house'],
      height: 24,
      palette: false,
      sourceId: 'src1',
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 2,
    });

    expect(mapIconifyCatalogItem('unknown', null)).toMatchObject({
      prefix: 'unknown',
      name: 'unknown',
      total: 0,
      authorName: '',
      authorUrl: null,
      licenseTitle: null,
      licenseSpdx: null,
      licenseUrl: null,
      category: null,
      tags: [],
      samples: [],
      height: null,
      palette: null,
      sourceId: null,
      enabled: false,
      localSynced: false,
      activeSnapshotVer: 0,
    });
  });
});

describe('source repository', () => {
  it('creates source records with documented defaults', () => {
    const source = createSourceRecord(orm, {
      id: 's1',
      kind: 'local_json',
      code: 'local:icons',
      name: '本地图标',
      author: '团队',
      license: 'MIT',
      now: 1234,
    });
    expect(source).toMatchObject({
      id: 's1',
      kind: 'local_json',
      code: 'local:icons',
      name: '本地图标',
      author: '团队',
      license: 'MIT',
      licenseUrl: null,
      homepageUrl: null,
      enabled: false,
      isDefaultScope: false,
      config: {},
      localSynced: false,
      activeSnapshotVer: 0,
      iconCount: 0,
      syncScheduleEnabled: false,
      syncCronExpr: null,
      nextSyncAt: null,
      lastSyncStatus: 'idle',
      lastSyncAt: null,
      lastSyncError: null,
      createdAt: 1234,
      updatedAt: 1234,
    });
    expect(getSourceById(orm, 's1')).toEqual(source);
    expect(getSourceByCode(orm, 'local:icons')).toEqual(source);
    expect(getSourceByCode(orm, 'missing')).toBeNull();
    expect(getSourceById(orm, 'missing')).toBeNull();
  });

  it('rejects invalid metadata and duplicate source codes', () => {
    expect(() =>
      createSourceRecord(orm, {
        kind: 'local_json',
        code: 'local:bad',
        name: ' ',
        author: '团队',
        license: 'MIT',
      }),
    ).toThrowError(AppError);

    createSourceRecord(orm, {
      kind: 'local_json',
      code: 'local:dup',
      name: 'First',
      author: '团队',
      license: 'MIT',
    });
    try {
      createSourceRecord(orm, {
        kind: 'local_json',
        code: 'local:dup',
        name: 'Second',
        author: '团队',
        license: 'MIT',
      });
      throw new Error('expected duplicate error');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).statusCode).toBe(409);
      expect((error as AppError).code).toBe(SOURCE_ERROR_CODES.SOURCE_CODE_TAKEN);
    }
  });

  it('lists and filters enabled sources', () => {
    createSourceRecord(orm, {
      id: 'b',
      kind: 'local_json',
      code: 'local:b',
      name: 'B',
      author: '团队',
      license: 'MIT',
      enabled: true,
    });
    createSourceRecord(orm, {
      id: 'a',
      kind: 'local_json',
      code: 'local:a',
      name: 'A',
      author: '团队',
      license: 'MIT',
      enabled: true,
    });
    createSourceRecord(orm, {
      id: 'c',
      kind: 'local_json',
      code: 'local:c',
      name: 'C',
      author: '团队',
      license: 'MIT',
      enabled: false,
    });
    expect(listSources(orm).map((source) => source.id)).toEqual(['a', 'b', 'c']);
    expect(listEnabledSources(orm).map((source) => source.id)).toEqual(['a', 'b']);
  });

  it('updates source records and rejects missing sources', () => {
    createSourceRecord(orm, {
      id: 's1',
      kind: 'local_json',
      code: 'local:icons',
      name: '原名',
      author: '团队',
      license: 'MIT',
      now: 1000,
    });
    const updated = updateSourceRecord(orm, 's1', {
      name: '新名',
      enabled: true,
      isDefaultScope: true,
      config: { prefix: 'custom' },
      now: 2000,
    });
    expect(updated).toMatchObject({
      name: '新名',
      enabled: true,
      isDefaultScope: true,
      config: { prefix: 'custom' },
      createdAt: 1000,
      updatedAt: 2000,
    });
    try {
      updateSourceRecord(orm, 'missing', { name: 'x' });
      throw new Error('expected not found');
    } catch (error) {
      expect((error as AppError).code).toBe(SOURCE_ERROR_CODES.SOURCE_NOT_FOUND);
      expect((error as AppError).statusCode).toBe(404);
    }
  });

  it('inserts and updates Iconify sources from catalog metadata', () => {
    const created = upsertIconifySource(orm, {
      prefix: 'lucide',
      metadata: LUCIDE_COLLECTION,
      enabled: true,
      isDefaultScope: true,
      config: { customKey: 'keep' },
      now: 1000,
    });
    expect(created).toMatchObject({
      kind: 'iconify',
      code: 'iconify:lucide',
      name: 'Lucide',
      author: 'Lucide Contributors',
      license: 'ISC',
      licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
      homepageUrl: 'https://github.com/lucide-icons/lucide',
      enabled: true,
      isDefaultScope: true,
      localSynced: false,
      activeSnapshotVer: 0,
    });
    expect(created.config).toMatchObject({
      prefix: 'lucide',
      collectionName: 'Lucide',
      iconifyName: 'Lucide',
      licenseTitle: 'ISC',
      licenseSpdx: 'ISC',
      authorUrl: 'https://github.com/lucide-icons/lucide',
      category: 'UI 24px',
      tags: ['Precise Shapes', 'Uses Stroke'],
      height: 24,
      palette: false,
      customKey: 'keep',
    });

    sqlite
      .prepare(
        'UPDATE icon_sources SET local_synced = 1, active_snapshot_ver = 2, icon_count = 10 WHERE id = ?',
      )
      .run(created.id);

    const updated = upsertIconifySource(orm, {
      prefix: 'lucide',
      metadata: { ...LUCIDE_COLLECTION, name: 'Lucide Icons' },
      now: 2000,
    });
    expect(updated).toMatchObject({
      id: created.id,
      name: 'Lucide Icons',
      enabled: true,
      isDefaultScope: true,
      localSynced: true,
      activeSnapshotVer: 2,
      iconCount: 10,
      createdAt: 1000,
      updatedAt: 2000,
    });
    expect(updated.config.customKey).toBe('keep');
    expect(updated.config.collectionName).toBe('Lucide Icons');
    expect(listSources(orm)).toHaveLength(1);
  });

  it('rejects Iconify sources missing author or license metadata', () => {
    try {
      upsertIconifySource(orm, {
        prefix: 'incomplete',
        metadata: { name: 'Incomplete' },
      });
      throw new Error('expected metadata error');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe(SOURCE_ERROR_CODES.SOURCE_INVALID_METADATA);
    }
    expect(listSources(orm)).toHaveLength(0);
  });
});

describe('search scope helpers', () => {
  function seedScopeSources(): void {
    createSourceRecord(orm, {
      id: 'default1',
      kind: 'local_json',
      code: 'local:default1',
      name: 'Default One',
      author: '团队',
      license: 'MIT',
      enabled: true,
      isDefaultScope: true,
    });
    createSourceRecord(orm, {
      id: 'default2',
      kind: 'local_json',
      code: 'local:default2',
      name: 'Default Two',
      author: '团队',
      license: 'MIT',
      enabled: true,
      isDefaultScope: true,
    });
    createSourceRecord(orm, {
      id: 'enabled',
      kind: 'local_json',
      code: 'local:enabled',
      name: 'Enabled Extra',
      author: '团队',
      license: 'MIT',
      enabled: true,
      isDefaultScope: false,
    });
    createSourceRecord(orm, {
      id: 'disabled',
      kind: 'local_json',
      code: 'local:disabled',
      name: 'Disabled',
      author: '团队',
      license: 'MIT',
      enabled: false,
      isDefaultScope: false,
    });
    createSourceRecord(orm, {
      id: 'disabled-default',
      kind: 'local_json',
      code: 'local:disabled-default',
      name: 'Disabled Default',
      author: '团队',
      license: 'MIT',
      enabled: false,
      isDefaultScope: true,
    });
  }

  it('inherits enabled team default sources when no personal scope exists', () => {
    seedScopeSources();
    insertUser('u1');
    const scope = getUserSearchScope(orm, 'u1');
    expect(scope).toEqual({
      useTeamDefault: true,
      sourceIds: [],
      teamDefaultSourceIds: ['default1', 'default2'],
      effectiveSourceIds: ['default1', 'default2'],
    });
  });

  it('stores personal scope, filters disabled sources and restores team default', () => {
    seedScopeSources();
    insertUser('u1');
    insertUser('u2');

    const personal = setUserSearchScope(
      orm,
      'u1',
      { useTeamDefault: false, sourceIds: ['enabled', 'disabled', 'enabled'] },
      5000,
    );
    expect(personal).toEqual({
      useTeamDefault: false,
      sourceIds: ['enabled', 'disabled'],
      teamDefaultSourceIds: ['default1', 'default2'],
      effectiveSourceIds: ['enabled'],
    });

    const other = getUserSearchScope(orm, 'u2');
    expect(other.useTeamDefault).toBe(true);
    expect(other.effectiveSourceIds).toEqual(['default1', 'default2']);

    const stored = orm
      .select()
      .from(iconSources)
      .where(eq(iconSources.id, 'enabled'))
      .get();
    expect(stored?.enabled).toBe(true);

    const restored = setUserSearchScope(orm, 'u1', { useTeamDefault: true }, 6000);
    expect(restored).toEqual({
      useTeamDefault: true,
      sourceIds: ['enabled', 'disabled'],
      teamDefaultSourceIds: ['default1', 'default2'],
      effectiveSourceIds: ['default1', 'default2'],
    });
  });

  it('rejects unknown source ids', () => {
    seedScopeSources();
    insertUser('u1');
    try {
      setUserSearchScope(orm, 'u1', {
        useTeamDefault: false,
        sourceIds: ['enabled', 'ghost'],
      });
      throw new Error('expected unknown source error');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.statusCode).toBe(400);
      expect(appError.code).toBe(SOURCE_ERROR_CODES.SOURCE_NOT_FOUND);
      expect(appError.details).toEqual({ unknownSourceIds: ['ghost'] });
    }
    expect(getUserSearchScope(orm, 'u1').useTeamDefault).toBe(true);
  });

  it('rejects missing users', () => {
    try {
      setUserSearchScope(orm, 'ghost', { useTeamDefault: true });
      throw new Error('expected user not found');
    } catch (error) {
      expect((error as AppError).statusCode).toBe(404);
    }
  });

  it('filters requested ids against enabled sources preserving order', () => {
    seedScopeSources();
    expect(filterEnabledSourceIds(orm, ['enabled', 'disabled', 'default2', 'enabled'])).toEqual([
      'enabled',
      'default2',
    ]);
  });

  it('cascades scope rows when the user is deleted', () => {
    seedScopeSources();
    insertUser('u1');
    setUserSearchScope(orm, 'u1', { useTeamDefault: false, sourceIds: ['enabled'] });
    orm.delete(users).where(eq(users.id, 'u1')).run();
    const row = sqlite
      .prepare('SELECT COUNT(*) AS count FROM user_search_scopes WHERE user_id = ?')
      .get('u1') as { count: number };
    expect(row.count).toBe(0);
  });
});

describe('adapter timeout helper', () => {
  it('times out slow operations with SOURCE_TIMEOUT', async () => {
    try {
      await withSourceTimeout(
        (signal) =>
          new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
        { timeoutMs: 5, sourceId: 's1' },
      );
      throw new Error('expected timeout');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as { code?: string }).code).toBe(SOURCE_ERROR_CODES.SOURCE_TIMEOUT);
    }
  });

  it('passes through results and wraps unexpected errors', async () => {
    const value = await withSourceTimeout(async () => 'ok', { timeoutMs: 50 });
    expect(value).toBe('ok');
    try {
      await withSourceTimeout(async () => {
        throw new Error('network down');
      }, { timeoutMs: 50, sourceId: 's1' });
      throw new Error('expected failure');
    } catch (error) {
      expect((error as { code?: string }).code).toBe(SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE);
    }
  });
});
