import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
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
  createCustomUrlSource,
  createLocalJsonSource,
  createLocalZipSource,
  fetchExternalText,
  normalizeBaseUrl,
  parseLocalJsonSource,
  parseLocalZipSource,
  SOURCE_ADMIN_ERROR_CODES,
} from '@src/server/modules/sources/custom-source.js';
import { createLocalFtsAdapter } from '@src/server/modules/sources/local-fts.js';
import { listSources } from '@src/server/modules/sources/repository.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-custom-source-'));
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

function makeZip(files: Record<string, string | Uint8Array>): Buffer {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) {
    entries[name] = typeof content === 'string' ? strToU8(content) : content;
  }
  return Buffer.from(zipSync(entries));
}

const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h10v10H2z"/></svg>';
const UNSAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script><path d="M2 2h10v10H2z"/></svg>';

describe('normalizeBaseUrl', () => {
  it('normalizes trailing slashes and keeps sub paths', () => {
    expect(normalizeBaseUrl('  https://icons.example/  ')).toBe('https://icons.example');
    expect(normalizeBaseUrl('https://icons.example/api/')).toBe('https://icons.example/api');
    expect(normalizeBaseUrl('http://icons.example:8080/base?x=1#y')).toBe(
      'http://icons.example:8080/base',
    );
  });

  it('rejects unsafe or invalid base urls', () => {
    const ftp = captureSyncError(() => normalizeBaseUrl('ftp://icons.example'));
    expect(ftp.statusCode).toBe(400);
    expect(ftp.code).toBe('SOURCE_INVALID_CONFIG');
    const credentials = captureSyncError(() => normalizeBaseUrl('https://user:pass@icons.example'));
    expect(credentials.statusCode).toBe(400);
    expect(credentials.code).toBe('SOURCE_INVALID_CONFIG');
    const invalid = captureSyncError(() => normalizeBaseUrl('not a url'));
    expect(invalid.code).toBe('SOURCE_INVALID_CONFIG');
  });
});

describe('custom URL sources', () => {
  const manifest = {
    name: '远程图标库',
    author: 'Remote Author',
    license: 'Apache-2.0',
    licenseUrl: 'https://icons.example/license',
    homepageUrl: 'https://icons.example/home',
    searchEndpoint: '/api/search',
    iconEndpoint: '/api/icon/{key}',
    sampleQuery: 'search',
  };

  it('validates manifest, search sample and icon sample then stores the source', async () => {
    const { fetchImpl, calls } = createFetchMock((url) => {
      if (url === 'https://icons.example/manifest.json') {
        return jsonResponse(manifest);
      }
      if (url.startsWith('https://icons.example/api/search')) {
        return jsonResponse({ icons: ['search'], total: 1 });
      }
      if (url === 'https://icons.example/api/icon/search') {
        return jsonResponse({ svg: SAFE_SVG });
      }
      return new Response('unexpected', { status: 500 });
    });
    const source = await createCustomUrlSource(
      { orm, sqlite, offlineMode: false, fetchImpl, now: 5000 },
      'https://icons.example/',
    );
    expect(source).toMatchObject({
      kind: 'custom_url',
      name: '远程图标库',
      author: 'Remote Author',
      license: 'Apache-2.0',
      licenseUrl: 'https://icons.example/license',
      homepageUrl: 'https://icons.example/home',
      enabled: true,
      isDefaultScope: false,
      localSynced: false,
      activeSnapshotVer: 0,
      iconCount: 0,
    });
    expect(source.code).toMatch(/^custom-url:[0-9A-Z]{26}$/);
    expect(source.config).toEqual({
      baseUrl: 'https://icons.example',
      searchEndpoint: 'https://icons.example/api/search',
      iconEndpoint: 'https://icons.example/api/icon/{key}',
    });
    expect(calls.map((call) => call.url)).toEqual([
      'https://icons.example/manifest.json',
      'https://icons.example/api/search?query=search&limit=1&start=0',
      'https://icons.example/api/icon/search',
    ]);
    for (const call of calls) {
      expect(call.init?.method).toBe('GET');
      expect(call.init?.credentials).toBe('omit');
      expect(call.init?.body).toBeUndefined();
      const headers = call.init?.headers as Record<string, string> | undefined;
      expect(headers?.Accept).toBeTruthy();
      expect(headers?.Cookie).toBeUndefined();
      expect(headers?.Authorization).toBeUndefined();
    }
    expect(listSources(orm)).toHaveLength(1);
  });

  it('supports raw SVG responses and sampleIcon fallback with ?key= icon endpoint', async () => {
    const rawManifest = {
      name: 'Raw SVG 图标库',
      author: { name: 'Raw Team' },
      license: { title: 'MIT', spdx: 'MIT', url: 'https://raw.example/license' },
      searchEndpoint: 'search',
      iconEndpoint: 'icon',
      sampleIcon: 'logo',
    };
    const { fetchImpl, calls } = createFetchMock((url) => {
      if (url === 'https://raw.example/base/manifest.json') {
        return jsonResponse(rawManifest);
      }
      if (url === 'https://raw.example/base/search?query=search&limit=1&start=0') {
        return jsonResponse({ items: [] });
      }
      if (url === 'https://raw.example/base/icon?key=logo') {
        return new Response(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg>',
          { status: 200, headers: { 'content-type': 'image/svg+xml' } },
        );
      }
      return new Response('unexpected', { status: 500 });
    });
    const source = await createCustomUrlSource(
      { orm, sqlite, offlineMode: false, fetchImpl, now: 5100 },
      'https://raw.example/base',
    );
    expect(source.author).toBe('Raw Team');
    expect(source.license).toBe('MIT');
    expect(source.licenseUrl).toBe('https://raw.example/license');
    expect(source.homepageUrl).toBeNull();
    expect(source.config).toEqual({
      baseUrl: 'https://raw.example/base',
      searchEndpoint: 'https://raw.example/base/search',
      iconEndpoint: 'https://raw.example/base/icon',
    });
    expect(calls.map((call) => call.url)).toEqual([
      'https://raw.example/base/manifest.json',
      'https://raw.example/base/search?query=search&limit=1&start=0',
      'https://raw.example/base/icon?key=logo',
    ]);
  });

  it('rejects manifests with missing required fields and does not write the source', async () => {
    const { fetchImpl, calls } = createFetchMock((url) => {
      expect(url).toBe('https://icons.example/manifest.json');
      return jsonResponse({ name: '只有名称', searchEndpoint: '/search' });
    });
    const error = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl },
        'https://icons.example',
      ),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    expect(error.details).toMatchObject({
      missingFields: ['author', 'license', 'iconEndpoint'],
    });
    expect(error.message).toContain('author');
    expect(error.message).toContain('license');
    expect(error.message).toContain('iconEndpoint');
    expect(calls).toHaveLength(1);
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects non-http endpoints and invalid optional url fields', async () => {
    const { fetchImpl } = createFetchMock(() =>
      jsonResponse({
        name: 'Bad Endpoint',
        author: 'Author',
        license: 'MIT',
        licenseUrl: 'javascript:alert(1)',
        searchEndpoint: 'ftp://icons.example/search',
        iconEndpoint: '/icon',
      }),
    );
    const error = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl },
        'https://icons.example',
      ),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    const issues = (error.details as { issues?: Array<{ field?: string }> }).issues ?? [];
    expect(issues.map((issue) => issue.field)).toContain('licenseUrl');
    expect(issues.map((issue) => issue.field)).toContain('searchEndpoint');
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects non-json manifest responses', async () => {
    const { fetchImpl } = createFetchMock(
      () => new Response('not-json', { status: 200, headers: { 'content-type': 'text/plain' } }),
    );
    const error = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl },
        'https://icons.example',
      ),
    );
    expect(error.statusCode).toBe(502);
    expect(error.code).toBe('SOURCE_INVALID_RESPONSE');
    expect(listSources(orm)).toHaveLength(0);
  });

  it('reports unreachable manifest requests', async () => {
    const { fetchImpl } = createFetchMock(
      () => new Response('down', { status: 503, headers: { 'content-type': 'text/plain' } }),
    );
    const error = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl },
        'https://icons.example',
      ),
    );
    expect(error.statusCode).toBe(502);
    expect(error.code).toBe('SOURCE_UNAVAILABLE');
    expect(error.details).toMatchObject({ status: 503 });
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects invalid search JSON and missing sample icons', async () => {
    const handler = (mode: 'bad-json' | 'empty') =>
      createFetchMock((url) => {
        if (url.endsWith('/manifest.json')) {
          return jsonResponse(manifest);
        }
        if (mode === 'bad-json') {
          return new Response('not-json', {
            status: 200,
            headers: { 'content-type': 'text/plain' },
          });
        }
        return jsonResponse({ icons: [] });
      });

    const badJson = handler('bad-json');
    const badJsonError = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl: badJson.fetchImpl },
        'https://icons.example',
      ),
    );
    expect(badJsonError.statusCode).toBe(502);
    expect(badJsonError.code).toBe('SOURCE_INVALID_RESPONSE');

    const empty = handler('empty');
    const emptyError = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl: empty.fetchImpl },
        'https://icons.example',
      ),
    );
    expect(emptyError.statusCode).toBe(400);
    expect(emptyError.code).toBe('SOURCE_ICON_NOT_FOUND');
    expect(empty.calls).toHaveLength(2);
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects sample icons that fail SVG sanitization', async () => {
    const { fetchImpl, calls } = createFetchMock((url) => {
      if (url.endsWith('/manifest.json')) {
        return jsonResponse(manifest);
      }
      if (url.includes('/api/search')) {
        return jsonResponse({ icons: ['search'] });
      }
      return jsonResponse({ svg: UNSAFE_SVG });
    });
    const error = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: false, fetchImpl },
        'https://icons.example',
      ),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ICON_INVALID');
    expect(error.details).toMatchObject({ iconKey: 'search' });
    expect(calls).toHaveLength(3);
    expect(listSources(orm)).toHaveLength(0);
  });

  it('blocks custom URL validation in offline mode without any fetch', async () => {
    const { fetchImpl, calls } = createFetchMock(() => jsonResponse(manifest));
    const error = await captureAsyncError(
      createCustomUrlSource(
        { orm, sqlite, offlineMode: true, fetchImpl },
        'https://icons.example',
      ),
    );
    expect(error.statusCode).toBe(503);
    expect(error.code).toBe('SOURCE_OFFLINE_UNAVAILABLE');
    expect(calls).toHaveLength(0);
    expect(listSources(orm)).toHaveLength(0);
  });
});

describe('fetchExternalText', () => {
  it('maps timeout errors to SOURCE_TIMEOUT', async () => {
    const hangingFetch = ((_input: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    }) as unknown as typeof fetch;
    const error = await captureAsyncError(
      fetchExternalText('https://slow.example/data.json', {
        accept: 'application/json',
        maxBytes: 1024,
        timeoutMs: 10,
        fetchImpl: hangingFetch,
      }),
    );
    expect(error.statusCode).toBe(504);
    expect(error.code).toBe('SOURCE_TIMEOUT');
  });
});

describe('local JSON sources', () => {
  it('imports Rinova extended manifest JSON with metadata, icons and FTS', () => {
    const manifest = {
      name: '团队本地库',
      author: 'Rinova Team',
      license: 'MIT',
      licenseUrl: 'https://example.com/license',
      homepageUrl: 'https://example.com/home',
      icons: [
        {
          key: 'search',
          displayName: '搜索',
          body: '<path d="M2 2h8v8H2z" fill="#000000"/>',
          width: 24,
          height: 24,
          tags: ['查找', 'find'],
          category: 'Action',
        },
        {
          key: 'home',
          name: 'Home 图标',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 1h10v10H1z"/></svg>',
          viewBox: '0 0 16 16',
        },
      ],
    };
    const source = createLocalJsonSource(
      orm,
      sqlite,
      Buffer.from(JSON.stringify(manifest)),
      { now: 2000 },
    );
    expect(source).toMatchObject({
      kind: 'local_json',
      name: '团队本地库',
      author: 'Rinova Team',
      license: 'MIT',
      licenseUrl: 'https://example.com/license',
      homepageUrl: 'https://example.com/home',
      enabled: true,
      isDefaultScope: false,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 2,
      config: { format: 'rinova-json' },
    });
    expect(source.code).toMatch(/^local-json:[0-9A-Z]{26}$/);

    const rows = orm
      .select()
      .from(sourceIcons)
      .where(eq(sourceIcons.sourceId, source.id))
      .all();
    expect(rows).toHaveLength(2);
    const byKey = new Map(rows.map((row) => [row.iconKey, row]));
    const searchRow = byKey.get('search');
    expect(searchRow).toMatchObject({
      snapshotVer: 1,
      displayName: '搜索',
      tagsText: '查找 find',
      category: 'Action',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      licenseOverride: null,
    });
    expect(searchRow?.svgBody.startsWith('<svg')).toBe(true);
    expect(searchRow?.svgBody).toContain('M2 2h8v8H2z');
    const homeRow = byKey.get('home');
    expect(homeRow).toMatchObject({
      snapshotVer: 1,
      displayName: 'Home 图标',
      tagsText: '',
      category: null,
      width: 16,
      height: 16,
      viewBox: '0 0 16 16',
    });
    expect(homeRow?.svgBody.startsWith('<svg')).toBe(true);
  });

  it('makes imported local icons searchable through LocalFtsAdapter', async () => {
    const manifest = {
      name: '检索库',
      author: 'Team',
      license: 'MIT',
      icons: [
        {
          key: 'search',
          displayName: '搜索',
          body: '<path d="M2 2h8v8H2z"/>',
          tags: ['find'],
        },
      ],
    };
    const source = createLocalJsonSource(orm, sqlite, Buffer.from(JSON.stringify(manifest)), {
      now: 2100,
    });
    const adapter = createLocalFtsAdapter({ sqlite, orm }, source.id);
    const byName = await adapter.search({ query: '搜索', start: 0, limit: 10 });
    expect(byName.total).toBe(1);
    expect(byName.results[0]?.iconKey).toBe('search');
    expect(byName.results[0]?.license).toBe('MIT');
    const byTag = await adapter.search({ query: 'find', start: 0, limit: 10 });
    expect(byTag.total).toBe(1);
  });

  it('imports standard Iconify JSON with info metadata, aliases and dimensions', () => {
    const manifest = {
      prefix: 'team',
      info: {
        name: 'Team Icons',
        author: { name: 'Team Authors', url: 'https://example.com/team' },
        license: { title: 'MIT', spdx: 'MIT', url: 'https://example.com/license' },
      },
      width: 24,
      height: 24,
      icons: {
        search: { body: '<path d="M2 2h8v8H2z"/>' },
        wide: {
          body: '<rect x="0" y="0" width="32" height="24"/>',
          width: 32,
          height: 24,
        },
      },
      aliases: {
        find: { parent: 'search' },
      },
    };
    const source = createLocalJsonSource(
      orm,
      sqlite,
      Buffer.from(JSON.stringify(manifest)),
      { now: 2200 },
    );
    expect(source).toMatchObject({
      kind: 'local_json',
      name: 'Team Icons',
      author: 'Team Authors',
      license: 'MIT',
      licenseUrl: 'https://example.com/license',
      homepageUrl: 'https://example.com/team',
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 3,
      config: { format: 'iconify-json', prefix: 'team' },
    });
    const rows = orm
      .select()
      .from(sourceIcons)
      .where(eq(sourceIcons.sourceId, source.id))
      .all();
    const byKey = new Map(rows.map((row) => [row.iconKey, row]));
    expect(byKey.get('search')).toMatchObject({ width: 24, height: 24, viewBox: '0 0 24 24' });
    expect(byKey.get('wide')).toMatchObject({ width: 32, height: 24, viewBox: '0 0 32 24' });
    expect(byKey.get('find')?.width).toBe(24);
    expect(byKey.get('find')?.svgBody).toContain('M2 2h8v8H2z');
  });

  it('accepts string author and license in Iconify JSON', () => {
    const manifest = {
      prefix: 'str',
      info: { name: 'String Meta', author: 'String Author', license: 'Apache-2.0' },
      icons: { home: { body: '<path d="M1 1h4v4H1z"/>' } },
    };
    const source = createLocalJsonSource(
      orm,
      sqlite,
      Buffer.from(JSON.stringify(manifest)),
      { now: 2250 },
    );
    expect(source.author).toBe('String Author');
    expect(source.license).toBe('Apache-2.0');
    expect(source.iconCount).toBe(1);
  });

  it('rejects Iconify JSON missing author or license metadata', () => {
    const manifest = {
      prefix: 'bad',
      info: { name: 'Bad Set' },
      icons: { home: { body: '<path d="M1 1h4v4H1z"/>' } },
    };
    const error = captureSyncError(() =>
      createLocalJsonSource(orm, sqlite, Buffer.from(JSON.stringify(manifest))),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    expect(error.details).toMatchObject({ missingFields: ['author', 'license'] });
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects Rinova JSON missing name, author, license or icons', () => {
    const error = captureSyncError(() =>
      createLocalJsonSource(orm, sqlite, Buffer.from(JSON.stringify({ name: '', icons: [] }))),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    const details = error.details as { missingFields?: string[] };
    expect(details.missingFields).toEqual(
      expect.arrayContaining(['name', 'author', 'license', 'icons']),
    );
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects malformed JSON and non-object roots', () => {
    const malformed = captureSyncError(() =>
      parseLocalJsonSource(Buffer.from('{not-json')),
    );
    expect(malformed.statusCode).toBe(400);
    expect(malformed.code).toBe('SOURCE_INVALID_CONFIG');
    expect(malformed.message).toContain('JSON');

    const listRoot = captureSyncError(() => parseLocalJsonSource(Buffer.from('[]')));
    expect(listRoot.statusCode).toBe(400);
    expect(listRoot.code).toBe('SOURCE_INVALID_CONFIG');

    const empty = captureSyncError(() => parseLocalJsonSource(Buffer.alloc(0)));
    expect(empty.statusCode).toBe(400);
  });

  it('rejects icons missing body content and reports the icon key', () => {
    const manifest = {
      name: '缺图库',
      author: 'Team',
      license: 'MIT',
      icons: [
        { key: 'ok', body: '<path d="M1 1h4v4H1z"/>' },
        { key: 'nobody' },
      ],
    };
    const error = captureSyncError(() =>
      createLocalJsonSource(orm, sqlite, Buffer.from(JSON.stringify(manifest))),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_INVALID_METADATA');
    expect(error.message).toContain('nobody');
    expect(error.message).toContain('body');
    expect(listSources(orm)).toHaveLength(0);
    expect(orm.select().from(sourceIcons).all()).toHaveLength(0);
  });

  it('rejects the whole import when any SVG fails sanitization', () => {
    const manifest = {
      name: '危险库',
      author: 'Team',
      license: 'MIT',
      icons: [
        { key: 'safe', body: '<path d="M1 1h4v4H1z"/>' },
        { key: 'danger', svg: UNSAFE_SVG },
      ],
    };
    const error = captureSyncError(() =>
      createLocalJsonSource(orm, sqlite, Buffer.from(JSON.stringify(manifest))),
    );
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ICON_INVALID');
    expect(error.details).toMatchObject({ iconKey: 'danger' });
    expect(error.message).toContain('danger');
    expect(error.message).toContain('script');
    expect(listSources(orm)).toHaveLength(0);
    expect(orm.select().from(sourceIcons).all()).toHaveLength(0);
  });

  it('rejects uploads larger than the configured limit', () => {
    const manifest = {
      name: '大文件',
      author: 'Team',
      license: 'MIT',
      icons: [{ key: 'ok', body: '<path d="M1 1h4v4H1z"/>' }],
    };
    const error = captureSyncError(() =>
      createLocalJsonSource(orm, sqlite, Buffer.from(JSON.stringify(manifest)), {
        maxUploadBytes: 10,
      }),
    );
    expect(error.statusCode).toBe(413);
    expect(error.code).toBe('SOURCE_UPLOAD_TOO_LARGE');
  });
});

describe('local ZIP sources', () => {
  const zipManifest = {
    name: '内网图标包',
    author: 'Inner Team',
    license: 'CC0-1.0',
    licenseUrl: 'https://example.com/cc0',
    icons: [
      {
        key: 'search',
        file: 'icons/search.svg',
        displayName: '搜索',
        tags: ['find'],
        category: 'Action',
      },
      {
        key: 'home',
        file: 'icons/home.svg',
        displayName: '首页',
      },
    ],
  };

  it('imports a valid ZIP archive and creates a synced local source', () => {
    const zip = makeZip({
      'manifest.json': JSON.stringify(zipManifest),
      'icons/search.svg': SAFE_SVG,
      'icons/home.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="1" y="1" width="8" height="8"/></svg>',
    });
    const source = createLocalZipSource(orm, sqlite, zip, { now: 3000 });
    expect(source).toMatchObject({
      kind: 'local_zip',
      name: '内网图标包',
      author: 'Inner Team',
      license: 'CC0-1.0',
      licenseUrl: 'https://example.com/cc0',
      homepageUrl: null,
      enabled: true,
      isDefaultScope: false,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 2,
      config: { format: 'rinova-zip' },
    });
    expect(source.code).toMatch(/^local-zip:[0-9A-Z]{26}$/);
    const rows = orm
      .select()
      .from(sourceIcons)
      .where(eq(sourceIcons.sourceId, source.id))
      .all();
    expect(rows).toHaveLength(2);
    const byKey = new Map(rows.map((row) => [row.iconKey, row]));
    expect(byKey.get('search')).toMatchObject({
      snapshotVer: 1,
      displayName: '搜索',
      tagsText: 'find',
      category: 'Action',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
    });
    expect(byKey.get('search')?.svgBody.startsWith('<svg')).toBe(true);
    expect(byKey.get('home')).toMatchObject({
      snapshotVer: 1,
      displayName: '首页',
      width: 16,
      height: 16,
      viewBox: '0 0 16 16',
    });
  });

  it('rejects archives without a root manifest.json', () => {
    const zip = makeZip({ 'icons/search.svg': SAFE_SVG });
    const error = captureSyncError(() => createLocalZipSource(orm, sqlite, zip));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ARCHIVE_INVALID');
    expect(error.message).toContain('manifest.json');
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects invalid manifest JSON', () => {
    const zip = makeZip({
      'manifest.json': '{broken',
      'icons/search.svg': SAFE_SVG,
    });
    const error = captureSyncError(() => createLocalZipSource(orm, sqlite, zip));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ARCHIVE_INVALID');
    expect(error.message).toContain('JSON');
    expect(listSources(orm)).toHaveLength(0);
  });

  it('reports missing referenced SVG files by exact filename', () => {
    const manifest = {
      name: '缺文件图标包',
      author: 'Team',
      license: 'MIT',
      icons: [
        { key: 'search', file: 'icons/search.svg' },
        { key: 'missing', file: 'icons/missing.svg' },
      ],
    };
    const zip = makeZip({
      'manifest.json': JSON.stringify(manifest),
      'icons/search.svg': SAFE_SVG,
    });
    const error = captureSyncError(() => createLocalZipSource(orm, sqlite, zip));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ARCHIVE_INVALID');
    expect(error.message).toContain('icons/missing.svg');
    expect(error.details).toMatchObject({ missingFiles: ['icons/missing.svg'] });
    expect(listSources(orm)).toHaveLength(0);
    expect(orm.select().from(sourceIcons).all()).toHaveLength(0);
  });

  it('rejects zip slip entries including parent traversal, absolute paths and backslash traversal', () => {
    const manifestJson = JSON.stringify({
      name: '穿越包',
      author: 'Team',
      license: 'MIT',
      icons: [{ key: 'search', file: 'icons/search.svg' }],
    });
    for (const unsafeName of ['../evil.svg', '/abs.svg', '..\\evil.svg', 'icons/../../evil.svg']) {
      const zip = makeZip({
        'manifest.json': manifestJson,
        'icons/search.svg': SAFE_SVG,
        [unsafeName]: SAFE_SVG,
      });
      const error = captureSyncError(() => createLocalZipSource(orm, sqlite, zip));
      expect(error.statusCode).toBe(400);
      expect(error.code).toBe('SOURCE_ARCHIVE_UNSAFE');
      expect(error.message).toContain(unsafeName);
    }
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects unsafe paths declared in manifest.json', () => {
    const manifest = {
      name: '清单穿越',
      author: 'Team',
      license: 'MIT',
      icons: [{ key: 'search', file: '../secret.svg' }],
    };
    const zip = makeZip({
      'manifest.json': JSON.stringify(manifest),
      'icons/search.svg': SAFE_SVG,
    });
    const error = captureSyncError(() => createLocalZipSource(orm, sqlite, zip));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ARCHIVE_UNSAFE');
    expect(error.message).toContain('../secret.svg');
    expect(listSources(orm)).toHaveLength(0);
  });

  it('rejects zip bombs by entry size, total size and entry count', () => {
    const manifest = {
      name: '压缩炸弹',
      author: 'Team',
      license: 'MIT',
      icons: [{ key: 'big', file: 'icons/big.svg' }],
    };
    const paddedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h4v4H1z"/>${' '.repeat(400)}</svg>`;
    const bigZip = makeZip({
      'manifest.json': JSON.stringify(manifest),
      'icons/big.svg': paddedSvg,
    });
    const entryError = captureSyncError(() =>
      parseLocalZipSource(bigZip, {
        limits: { maxEntries: 50, maxEntryBytes: 200, maxTotalBytes: 10_000, maxManifestBytes: 10_000 },
      }),
    );
    expect(entryError.statusCode).toBe(400);
    expect(entryError.code).toBe('SOURCE_ARCHIVE_UNSAFE');
    expect(entryError.message).toContain('体积');

    const smallSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h4v4H1z"/>${' '.repeat(120)}</svg>`;
    const totalZip = makeZip({
      'manifest.json': JSON.stringify(manifest),
      'icons/big.svg': smallSvg,
    });
    const totalError = captureSyncError(() =>
      parseLocalZipSource(totalZip, {
        limits: { maxEntries: 50, maxEntryBytes: 1000, maxTotalBytes: 200, maxManifestBytes: 10_000 },
      }),
    );
    expect(totalError.code).toBe('SOURCE_ARCHIVE_UNSAFE');
    expect(totalError.message).toContain('总体积');

    const entriesZip = makeZip({
      'manifest.json': JSON.stringify(manifest),
      'icons/big.svg': SAFE_SVG,
      'icons/extra.svg': SAFE_SVG,
    });
    const entriesError = captureSyncError(() =>
      parseLocalZipSource(entriesZip, {
        limits: { maxEntries: 2, maxEntryBytes: 10_000, maxTotalBytes: 10_000, maxManifestBytes: 10_000 },
      }),
    );
    expect(entriesError.code).toBe('SOURCE_ARCHIVE_UNSAFE');
    expect(entriesError.message).toContain('条目数量');
  });

  it('rejects archives when any referenced SVG is unsafe and keeps existing sources intact', () => {
    const existing = createLocalJsonSource(
      orm,
      sqlite,
      Buffer.from(
        JSON.stringify({
          name: '既有图库',
          author: 'Team',
          license: 'MIT',
          icons: [{ key: 'keep', body: '<path d="M1 1h4v4H1z"/>' }],
        }),
      ),
      { now: 3100 },
    );
    const manifest = {
      name: '危险图标包',
      author: 'Team',
      license: 'MIT',
      icons: [
        { key: 'safe', file: 'icons/safe.svg' },
        { key: 'evil', file: 'icons/evil.svg' },
      ],
    };
    const zip = makeZip({
      'manifest.json': JSON.stringify(manifest),
      'icons/safe.svg': SAFE_SVG,
      'icons/evil.svg': UNSAFE_SVG,
    });
    const error = captureSyncError(() => createLocalZipSource(orm, sqlite, zip));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('SOURCE_ICON_INVALID');
    expect(error.details).toMatchObject({ iconKey: 'evil', file: 'icons/evil.svg' });
    expect(error.message).toContain('icons/evil.svg');
    expect(error.message).toContain('script');

    const sources = listSources(orm);
    expect(sources).toHaveLength(1);
    expect(sources[0]?.id).toBe(existing.id);
    const icons = orm.select().from(sourceIcons).all();
    expect(icons).toHaveLength(1);
    expect(icons[0]?.sourceId).toBe(existing.id);
  });

  it('rejects archives larger than the configured upload limit', () => {
    const zip = makeZip({
      'manifest.json': JSON.stringify({
        name: '大包',
        author: 'Team',
        license: 'MIT',
        icons: [{ key: 'search', file: 'icons/search.svg' }],
      }),
      'icons/search.svg': SAFE_SVG,
    });
    const error = captureSyncError(() =>
      createLocalZipSource(orm, sqlite, zip, { maxUploadBytes: 10 }),
    );
    expect(error.statusCode).toBe(413);
    expect(error.code).toBe(SOURCE_ADMIN_ERROR_CODES.SOURCE_UPLOAD_TOO_LARGE);
  });
});
