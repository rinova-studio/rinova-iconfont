import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@src/server/errors.js';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { createOrm, openSqliteDatabase, type OrmDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { iconSources, sourceIcons } from '@src/server/db/schema.js';
import { createSourceRecord } from '@src/server/modules/sources/repository.js';
import { createSourcesService, type SourcesService } from '@src/server/modules/sources/search-service.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;
let app: FastifyInstance;
let adminCookie: string;
let adminId: string;
let service: SourcesService;
let localSourceId: string;
let customSourceId: string;
let disabledSourceId: string;

function bodyWithIcon(svg: string, contentType = 'image/svg+xml'): Response {
  return new Response(svg, { status: 200, headers: { 'content-type': contentType } });
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-source-search-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  orm = createOrm(sqlite);
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
  await app.ready();
  const setup = await app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
  });
  adminCookie = (setup.headers['set-cookie'] as string).split(';')[0]!;
  adminId = (sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin') as { id: string }).id;

  const local = createSourceRecord(orm, {
    kind: 'local_json',
    code: 'local:test',
    name: '本地图标库',
    author: 'Team Local',
    license: 'MIT',
    licenseUrl: 'https://example.com/license',
    homepageUrl: 'https://example.com/local',
    enabled: true,
    isDefaultScope: true,
    localSynced: true,
    activeSnapshotVer: 1,
    iconCount: 2,
    now: 1000,
  });
  localSourceId = local.id;
  orm
    .insert(sourceIcons)
    .values([
      {
        id: 'si-search',
        sourceId: localSourceId,
        snapshotVer: 1,
        iconKey: 'search',
        displayName: '搜索',
        tagsText: 'search find 查找',
        category: 'UI',
        svgBody: '<path d="M2 2h8v8H2z" fill="#FF0000"/>',
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
      },
      {
        id: 'si-home',
        sourceId: localSourceId,
        snapshotVer: 1,
        iconKey: 'home',
        displayName: '首页',
        tagsText: 'home 首页',
        category: 'Navigation',
        svgBody: '<path d="M4 4h10v10H4z" fill="#00AA00"/>',
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
      },
    ])
    .run();

  const custom = createSourceRecord(orm, {
    kind: 'custom_url',
    code: 'custom:remote',
    name: '远程图标库',
    author: 'Remote Author',
    license: 'Apache-2.0',
    licenseUrl: 'https://remote.example/license',
    homepageUrl: 'https://remote.example',
    enabled: true,
    isDefaultScope: false,
    config: {
      baseUrl: 'https://remote.example',
      searchEndpoint: '/search',
      iconEndpoint: '/icon/{key}',
    },
    now: 1001,
  });
  customSourceId = custom.id;

  const disabled = createSourceRecord(orm, {
    kind: 'local_json',
    code: 'local:disabled',
    name: '已停用图标库',
    author: 'Team',
    license: 'MIT',
    enabled: false,
    localSynced: true,
    activeSnapshotVer: 1,
    iconCount: 0,
    now: 1002,
  });
  disabledSourceId = disabled.id;

  service = createSourcesService({
    sqlite,
    orm,
    config: loadConfig({ DATA_DIR: dataDir }),
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('source search and fetch', () => {
  it('manages per-user search scope with team default and enabled-only selection', () => {
    const initial = service.listMemberSources(adminId);
    expect(initial.sources.map((source) => source.id).sort()).toEqual(
      [localSourceId, customSourceId].sort(),
    );
    expect(initial.scope).toMatchObject({
      useTeamDefault: true,
      teamDefaultSourceIds: [localSourceId],
      effectiveSourceIds: [localSourceId],
    });

    const customScope = service.updateScope(adminId, { sourceIds: [customSourceId] });
    expect(customScope).toMatchObject({
      useTeamDefault: false,
      sourceIds: [customSourceId],
      effectiveSourceIds: [customSourceId],
    });

    const reset = service.updateScope(adminId, { useTeamDefault: true });
    expect(reset).toMatchObject({
      useTeamDefault: true,
      effectiveSourceIds: [localSourceId],
    });

    expect(() =>
      service.updateScope(adminId, { sourceIds: [disabledSourceId] }),
    ).toThrowError(AppError);
    try {
      service.updateScope(adminId, { sourceIds: [disabledSourceId] });
    } catch (error) {
      expect(error).toMatchObject({ code: 'SOURCE_DISABLED', statusCode: 400 });
    }
    try {
      service.updateScope(adminId, { sourceIds: ['missing-source'] });
    } catch (error) {
      expect(error).toMatchObject({ code: 'SOURCE_NOT_FOUND', statusCode: 400 });
    }
  });

  it('searches local sources without outbound network and maps source metadata', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('local search must not call fetch');
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = await service.search(adminId, {
      query: '搜索',
      limit: 10,
      start: 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.sourceErrors).toEqual([]);
    expect(response.sourceStatuses).toEqual([
      expect.objectContaining({
        sourceId: localSourceId,
        status: 'ok',
        resultCount: 1,
      }),
    ]);
    expect(response.results).toHaveLength(1);
    expect(response.results[0]).toMatchObject({
      sourceId: localSourceId,
      sourceKind: 'local_json',
      sourceName: '本地图标库',
      iconKey: 'search',
      displayName: '搜索',
      author: 'Team Local',
      license: 'MIT',
      licenseUrl: 'https://example.com/license',
      sourceUrl: 'https://example.com/local',
      local: true,
    });
    expect(response.results[0]?.svg).toContain('<svg');
    expect(response.results[0]?.svg).toContain('#FF0000');
    expect(response.results[0]?.originalId).toBe('search');
  });

  it('proxies custom url sources with privacy-safe outbound requests and isolates failures', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://remote.example/search')) {
        return new Response(
          JSON.stringify({
            total: 1,
            icons: [
              {
                key: 'arrow',
                name: 'arrow',
                displayName: '箭头',
                svg: '<svg viewBox="0 0 24 24"><path d="M1 1h5v5H1z" fill="#0038FF"/></svg>',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return bodyWithIcon('<svg viewBox="0 0 24 24"><path d="M2 2h4v4H2z"/></svg>');
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await service.search(adminId, {
      query: 'search',
      sourceIds: [localSourceId, customSourceId],
      limit: 10,
      start: 0,
    });
    expect(response.results.map((item) => `${item.sourceKind}:${item.iconKey}`).sort()).toEqual(
      ['custom_url:arrow', 'local_json:search'].sort(),
    );
    expect(response.sourceErrors).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0]!;
    const parsed = new URL(String(calledUrl));
    expect(parsed.searchParams.get('query')).toBe('search');
    expect(parsed.searchParams.get('limit')).toBe('10');
    expect(parsed.searchParams.get('start')).toBe('0');
    expect(Array.from(parsed.searchParams.keys()).sort()).toEqual(['limit', 'query', 'start']);
    expect(calledInit?.credentials).toBe('omit');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('Cookie')).toBeNull();
    expect(headers.get('Authorization')).toBeNull();
    expect(calledInit?.body).toBeUndefined();
    const remote = response.results.find((item) => item.sourceKind === 'custom_url');
    expect(remote).toMatchObject({
      sourceId: customSourceId,
      author: 'Remote Author',
      license: 'Apache-2.0',
      iconKey: 'arrow',
      displayName: '箭头',
      local: false,
    });
    expect(remote?.svg).toContain('#0038FF');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('upstream error', { status: 502 })),
    );
    const partial = await service.search(adminId, {
      query: 'search',
      sourceIds: [localSourceId, customSourceId],
      limit: 10,
      start: 0,
    });
    expect(partial.results).toHaveLength(1);
    expect(partial.results[0]?.sourceKind).toBe('local_json');
    expect(partial.sourceErrors).toEqual([
      expect.objectContaining({
        sourceId: customSourceId,
        code: 'SOURCE_UNAVAILABLE',
      }),
    ]);
    expect(partial.sourceStatuses.find((item) => item.sourceId === customSourceId)).toMatchObject({
      status: 'error',
    });
    expect(partial.sourceStatuses.find((item) => item.sourceId === localSourceId)).toMatchObject({
      status: 'ok',
    });
  });

  it('fetches Iconify online icons through the whitelisted proxy and rejects disabled/empty scopes', async () => {
    const iconify = createSourceRecord(orm, {
      kind: 'iconify',
      code: 'iconify:lucide',
      name: 'Lucide',
      author: 'Lucide Contributors',
      license: 'ISC',
      licenseUrl: 'https://example.com/lucide-license',
      enabled: true,
      isDefaultScope: false,
      config: { prefix: 'lucide', collectionName: 'Lucide' },
      now: 2000,
    });
    const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/collection?')) return Response.json({
        prefix: 'lucide', categories: { main: ['search', 'arrow'] }, uncategorized: ['search'],
      });
      if (url.includes('/search?')) {
        return new Response(
          JSON.stringify({
            icons: ['lucide:search'],
            total: 1,
            collections: { lucide: { name: 'Lucide' } },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          prefix: 'lucide',
          width: 24,
          height: 24,
          icons: {
            search: {
              body: '<g fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/></g>',
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const onlineService = createSourcesService({
      sqlite,
      orm,
      config: loadConfig({ DATA_DIR: dataDir }),
      apiBaseUrl: 'https://api.iconify.test',
    });
    const response = await onlineService.search(adminId, {
      query: 'search',
      sourceIds: [iconify.id],
      limit: 5,
      start: 0,
    });
    expect(response.sourceErrors).toEqual([]);
    expect(response.results).toEqual([
      expect.objectContaining({
        sourceId: iconify.id,
        sourceKind: 'iconify',
        iconKey: 'search',
        originalId: 'lucide:search',
        collectionName: 'Lucide',
        author: 'Lucide Contributors',
        license: 'ISC',
        local: false,
      }),
    ]);
    const first = await onlineService.search(adminId, { query: '', sourceIds: [iconify.id], start: 0, limit: 1 });
    // 首批 arrow 缺少 SVG，仍须继续读取下一批。
    expect(first.results).toEqual([]);
    expect(first.sourceStatuses[0]?.nextStart).toBe(1);
    const page = await onlineService.search(adminId, { query: '', sourceIds: [iconify.id], start: 1, limit: 1 });
    expect(page.results.map(icon => icon.iconKey)).toEqual(['search']);
    expect(page.sourceStatuses[0]?.nextStart).toBeNull();
    const searchCall = String(fetchMock.mock.calls[0]![0]);
    expect(searchCall).toContain('https://api.iconify.test/search?');
    expect(searchCall).toContain('prefixes=lucide');
    expect(searchCall).toContain('query=search');
    expect(fetchMock.mock.calls[0]![1]?.credentials).toBe('omit');

    await expect(
      onlineService.search(adminId, {
        query: 'search',
        sourceIds: [disabledSourceId],
        limit: 5,
        start: 0,
      }),
    ).rejects.toMatchObject({ code: 'ALL_SELECTED_SOURCES_DISABLED' });
  });

  it('honors offline mode, fetches icons with missing failures, and rejects disabled sources', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => bodyWithIcon('<svg viewBox="0 0 24 24"><path d="M1 1h4v4H1z"/></svg>'));
    vi.stubGlobal('fetch', fetchMock);
    const iconify = createSourceRecord(orm, {
      kind: 'iconify',
      code: 'iconify:tabler',
      name: 'Tabler',
      author: 'Paweł Kuna',
      license: 'MIT',
      enabled: true,
      config: { prefix: 'tabler' },
      now: 3000,
    });
    const offlineService = createSourcesService({
      sqlite,
      orm,
      config: { ...loadConfig({ DATA_DIR: dataDir }), offlineMode: true },
    });
    const offlineResult = await offlineService.search(adminId, {
      query: 'home',
      sourceIds: [localSourceId, iconify.id],
      limit: 5,
      start: 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(offlineResult.results).toHaveLength(1);
    expect(offlineResult.results[0]?.sourceId).toBe(localSourceId);
    expect(offlineResult.sourceErrors).toEqual([
      expect.objectContaining({ sourceId: iconify.id, code: 'SOURCE_UNAVAILABLE' }),
    ]);

    const fetched = await service.fetchIcons({
      sourceId: localSourceId,
      iconKeys: ['search', 'missing'],
    });
    expect(fetched.icons).toHaveLength(1);
    expect(fetched.icons[0]).toMatchObject({ iconKey: 'search', sourceId: localSourceId });
    expect(fetched.failures).toEqual([
      expect.objectContaining({ iconKey: 'missing', code: 'SOURCE_ICON_NOT_FOUND' }),
    ]);

    await expect(
      service.fetchIcons({ sourceId: disabledSourceId, iconKeys: ['search'] }),
    ).rejects.toMatchObject({ code: 'SOURCE_DISABLED' });
    await expect(
      service.fetchIcons({ sourceId: 'missing', iconKeys: ['search'] }),
    ).rejects.toMatchObject({ code: 'SOURCE_NOT_FOUND' });

    const customFetched = await service.fetchIcons({
      sourceId: customSourceId,
      iconKeys: ['arrow'],
    });
    expect(customFetched.failures).toEqual([]);
    expect(customFetched.icons[0]).toMatchObject({
      sourceId: customSourceId,
      iconKey: 'arrow',
      sourceKind: 'custom_url',
    });
    expect(String(fetchMock.mock.calls[0]![0])).toContain('https://remote.example/icon/arrow');
    void iconSources;
  });

  it('preserves provided sourceMeta when importing icons into a project', async () => {
    const project = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: adminCookie },
      payload: { name: '来源导入项目' },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const svg = '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="#FF0000"/></svg>';
    const imported = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/imports/commit`,
      headers: { cookie: adminCookie },
      payload: {
        svg,
        slug: 'search',
        sourceMeta: {
          kind: 'iconify',
          sourceName: 'Lucide',
          collectionName: 'Lucide',
          originalId: 'lucide:search',
          author: 'Lucide Contributors',
          license: 'ISC',
          licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
          sourceUrl: 'https://lucide.dev',
        },
      },
    });
    expect(imported.statusCode).toBe(201);
    const icon = (imported.json() as { icon: { id: string; sourceMeta: Record<string, unknown> } }).icon;
    expect(icon.sourceMeta).toEqual({
      kind: 'iconify',
      sourceName: 'Lucide',
      collectionName: 'Lucide',
      originalId: 'lucide:search',
      author: 'Lucide Contributors',
      license: 'ISC',
      licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
      sourceUrl: 'https://lucide.dev',
    });
    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${icon.id}`,
      headers: { cookie: adminCookie },
    });
    expect((detail.json() as { icon: { sourceMeta: Record<string, unknown> } }).icon.sourceMeta).toEqual(
      icon.sourceMeta,
    );
  });

  it('exposes member source endpoints with authentication and scope/fetch routes', async () => {
    const list = await app.inject({
      method: 'GET',
      url: '/api/sources',
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { sources: unknown[]; scope: { effectiveSourceIds: string[] } }).sources).toHaveLength(2);
    expect((list.json() as { scope: { effectiveSourceIds: string[] } }).scope.effectiveSourceIds).toEqual([
      localSourceId,
    ]);

    const scope = await app.inject({
      method: 'PUT',
      url: '/api/sources/my-scope',
      headers: { cookie: adminCookie },
      payload: { sourceIds: [customSourceId] },
    });
    expect(scope.statusCode).toBe(200);
    expect(scope.json()).toMatchObject({ useTeamDefault: false, effectiveSourceIds: [customSourceId] });

    const invalidScope = await app.inject({
      method: 'PUT',
      url: '/api/sources/my-scope',
      headers: { cookie: adminCookie },
      payload: { sourceIds: [disabledSourceId] },
    });
    expect(invalidScope.statusCode).toBe(400);
    expect(invalidScope.json()).toMatchObject({ error: { code: 'SOURCE_DISABLED' } });

    const search = await app.inject({
      method: 'POST',
      url: '/api/sources/search',
      headers: { cookie: adminCookie },
      payload: { query: '搜索', sourceIds: [localSourceId], limit: 10, start: 0 },
    });
    expect(search.statusCode).toBe(200);
    expect((search.json() as { results: Array<{ iconKey: string }> }).results).toEqual([
      expect.objectContaining({ iconKey: 'search' }),
    ]);

    const denied = await app.inject({
      method: 'POST',
      url: '/api/sources/search',
      payload: { query: '搜索', sourceIds: [disabledSourceId] },
    });
    expect(denied.statusCode).toBe(401);

    const fetched = await app.inject({
      method: 'POST',
      url: '/api/sources/fetch-icons',
      headers: { cookie: adminCookie },
      payload: { sourceId: localSourceId, iconKeys: ['home'] },
    });
    expect(fetched.statusCode).toBe(200);
    expect((fetched.json() as { icons: Array<{ iconKey: string }> }).icons[0]?.iconKey).toBe('home');
  });
});
