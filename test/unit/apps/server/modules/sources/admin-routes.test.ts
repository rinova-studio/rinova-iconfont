import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { ERROR_CODES, type IconSourceItem } from '@rinova/shared';
import { strToU8, zipSync } from 'fflate';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type InjectOptions,
  type LightMyRequestResponse,
} from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, type AppConfig } from '@src/server/config.js';
import {
  createOrm,
  openSqliteDatabase,
  type OrmDatabase,
  type SqliteDatabase,
} from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { registerAuthGuard } from '@src/server/plugins/auth-guard.js';
import { authRoutes } from '@src/server/modules/auth/routes.js';
import { createAuthService } from '@src/server/modules/auth/service.js';
import { usersRoutes } from '@src/server/modules/users/routes.js';
import { createUsersService } from '@src/server/modules/users/service.js';
import { sourcesRoutes } from '@src/server/modules/sources/routes.js';
import { createSourcesService } from '@src/server/modules/sources/search-service.js';
import { adminSourcesRoutes } from '@src/server/modules/sources/admin-routes.js';
import {
  createAdminSourcesService,
  type AdminIconifyCatalogResponse,
} from '@src/server/modules/sources/admin-service.js';
import { listSources } from '@src/server/modules/sources/repository.js';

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
    samples: ['search'],
    height: 24,
    category: 'UI 24px',
    tags: ['Uses Stroke'],
    palette: false,
  },
  broken: {
    name: 'Broken Collection',
    total: 1,
  },
};

const CUSTOM_MANIFEST = {
  name: '远程图标库',
  author: 'Remote Author',
  license: 'MIT',
  searchEndpoint: '/search',
  iconEndpoint: '/icon',
  sampleQuery: 'search',
};

const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h10v10H2z"/></svg>';
const UNSAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script><path d="M2 2h10v10H2z"/></svg>';

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

interface TestApp {
  app: FastifyInstance;
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  dataDir: string;
  config: AppConfig;
  adminCookie: string;
  fetchMock: { fetchImpl: typeof fetch; calls: FetchCall[] };
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) {
      await cleanup();
    }
  }
});

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createFetchMock(): { fetchImpl: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    if (url === 'https://api.iconify.test/collection?prefix=lucide') {
      return jsonResponse({ prefix: 'lucide', uncategorized: ['house'] });
    }
    if (url === 'https://api.iconify.test/lucide.json?icons=house') {
      return jsonResponse({
        prefix: 'lucide', width: 24, height: 24,
        icons: { house: { body: '<path d="M2 2h10v10H2z"/>' } },
      });
    }
    if (url.startsWith('https://api.iconify.test/search?')) {
      return jsonResponse({ icons: ['lucide:house'], total: 1 });
    }
    if (url === 'https://api.iconify.test/collections') {
      return jsonResponse(CATALOG);
    }
    if (url === 'https://icons.example/manifest.json') {
      return jsonResponse(CUSTOM_MANIFEST);
    }
    if (url.startsWith('https://icons.example/search')) {
      return jsonResponse({ icons: ['search'], total: 1 });
    }
    if (url.startsWith('https://icons.example/icon')) {
      return new Response(SAFE_SVG, {
        status: 200,
        headers: { 'content-type': 'image/svg+xml' },
      });
    }
    return new Response('not found', {
      status: 404,
      headers: { 'content-type': 'text/plain' },
    });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function readCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

function multipartForm(fieldName: string, filename: string, contentType: string, data: Buffer) {
  const boundary = '----RinovaAdminSourcesBoundary';
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

function makeZip(files: Record<string, string | Uint8Array>): Buffer {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) {
    entries[name] = typeof content === 'string' ? strToU8(content) : content;
  }
  return Buffer.from(zipSync(entries));
}

function errorOf(response: LightMyRequestResponse): {
  code: string;
  message: string;
  details?: unknown;
} {
  return (response.json() as { error: { code: string; message: string; details?: unknown } })
    .error;
}

async function setupApp(
  options: { offlineMode?: boolean; maxUploadMb?: number } = {},
): Promise<TestApp> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-admin-routes-'));
  const sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  const orm = createOrm(sqlite);
  const baseConfig = loadConfig({ DATA_DIR: dataDir });
  const config: AppConfig = {
    ...baseConfig,
    offlineMode: options.offlineMode ?? false,
    maxUploadMb: options.maxUploadMb ?? 50,
  };
  const app = Fastify({
    logger: false,
    bodyLimit: config.maxUploadMb * 1024 * 1024,
  });
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof AppError) {
      return reply
        .code(error.statusCode)
        .send(errorBody(error.code, error.message, error.details));
    }
    if (error.validation) {
      return reply
        .code(400)
        .send(errorBody(ERROR_CODES.VALIDATION_ERROR, '请求参数不合法', error.validation));
    }
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply
        .code(statusCode)
        .send(errorBody(error.code ?? ERROR_CODES.BAD_REQUEST, error.message));
    }
    return reply.code(500).send(errorBody(ERROR_CODES.INTERNAL_ERROR, '服务器内部错误'));
  });
  const authService = createAuthService({ sqlite, orm, config });
  const usersService = createUsersService({ sqlite, orm, config });
  const fetchMock = createFetchMock();
  app.register(cookie);
  app.register(multipart, { limits: { fileSize: 512, files: 1 } });
  registerAuthGuard(app, { authService });
  app.register(authRoutes, { config, authService });
  app.register(usersRoutes, { config, usersService });
  const adminService = createAdminSourcesService({
    orm,
    sqlite,
    config,
    apiBaseUrl: 'https://api.iconify.test',
    fetchImpl: fetchMock.fetchImpl,
    timeoutMs: 500,
  });
  app.register(adminSourcesRoutes, { adminService, config });
  app.register(sourcesRoutes, {
    sourcesService: createSourcesService({ sqlite, orm, config }),
    adminSourcesService: adminService,
    config,
  });
  await app.ready();

  cleanups.push(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });
  cleanups.push(() => {
    if (sqlite.open) {
      sqlite.close();
    }
  });
  cleanups.push(async () => {
    await app.close();
  });

  const setup = await app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
  });
  expect(setup.statusCode).toBe(201);
  const adminCookie = readCookie(setup);
  return { app, sqlite, orm, dataDir, config, adminCookie, fetchMock };
}

async function createMemberCookie(ctx: TestApp): Promise<string> {
  const created = await ctx.app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: ctx.adminCookie },
    payload: { username: 'member', displayName: '普通成员' },
  });
  expect(created.statusCode).toBe(201);
  const createdBody = created.json() as { temporaryPassword: string };
  const login = await ctx.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'member', password: createdBody.temporaryPassword },
  });
  expect(login.statusCode).toBe(200);
  return readCookie(login);
}

function localJsonPayload(padding = 0): Buffer {
  const manifest = {
    name: '路由本地库',
    author: 'Route Team',
    license: 'MIT',
    description: 'x'.repeat(padding),
    icons: [
      {
        key: 'search',
        displayName: '搜索',
        body: '<path d="M2 2h8v8H2z"/>',
        tags: ['find'],
      },
    ],
  };
  return Buffer.from(JSON.stringify(manifest));
}

describe('admin sources routes', () => {
  it('supports list, iconify catalog and enable, update, custom url and local uploads', async () => {
    const ctx = await setupApp();
    const { app, adminCookie } = ctx;

    const initialList = await app.inject({
      method: 'GET',
      url: '/api/admin/sources',
      headers: { cookie: adminCookie },
    });
    expect(initialList.statusCode).toBe(200);
    expect(initialList.json()).toEqual({ sources: [], teamDefaultSourceIds: [] });

    const catalog = await app.inject({
      method: 'GET',
      url: '/api/admin/sources/iconify/catalog?q=lu',
      headers: { cookie: adminCookie },
    });
    expect(catalog.statusCode).toBe(200);
    const catalogBody = catalog.json() as AdminIconifyCatalogResponse;
    expect(catalogBody.query).toBe('lu');
    expect(catalogBody.total).toBe(1);
    expect(catalogBody.items[0]).toMatchObject({
      prefix: 'lucide',
      name: 'Lucide',
      enabled: false,
      sourceId: null,
      canEnable: true,
      missingFields: [],
    });

    const enabled = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/iconify/lucide/enable',
      headers: { cookie: adminCookie },
    });
    expect(enabled.statusCode).toBe(200);
    const enabledSource = (enabled.json() as { source: IconSourceItem }).source;
    expect(enabledSource).toMatchObject({
      kind: 'iconify',
      code: 'iconify:lucide',
      enabled: true,
      isDefaultScope: false,
      localSynced: false,
      activeSnapshotVer: 0,
    });

    const patchedDefault = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sources/${enabledSource.id}`,
      headers: { cookie: adminCookie },
      payload: { isDefaultScope: true, name: '  Lucide 团队  ' },
    });
    expect(patchedDefault.statusCode).toBe(200);
    expect((patchedDefault.json() as { source: IconSourceItem }).source).toMatchObject({
      name: 'Lucide 团队',
      isDefaultScope: true,
      enabled: true,
    });
    const afterDefault = await app.inject({
      method: 'GET',
      url: '/api/admin/sources',
      headers: { cookie: adminCookie },
    });
    expect(
      (afterDefault.json() as { teamDefaultSourceIds: string[] }).teamDefaultSourceIds,
    ).toEqual([enabledSource.id]);

    const disabled = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sources/${enabledSource.id}`,
      headers: { cookie: adminCookie },
      payload: { enabled: false },
    });
    expect(disabled.statusCode).toBe(200);
    expect((disabled.json() as { source: IconSourceItem }).source).toMatchObject({
      enabled: false,
      isDefaultScope: false,
    });
    const afterDisable = await app.inject({
      method: 'GET',
      url: '/api/admin/sources',
      headers: { cookie: adminCookie },
    });
    expect(
      (afterDisable.json() as { teamDefaultSourceIds: string[] }).teamDefaultSourceIds,
    ).toEqual([]);

    const customUrl = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/custom-url',
      headers: { cookie: adminCookie },
      payload: { baseUrl: 'https://icons.example/' },
    });
    expect(customUrl.statusCode).toBe(201);
    const customSource = (customUrl.json() as { source: IconSourceItem }).source;
    expect(customSource).toMatchObject({
      kind: 'custom_url',
      enabled: true,
      localSynced: false,
      activeSnapshotVer: 0,
      config: {
        baseUrl: 'https://icons.example',
        searchEndpoint: 'https://icons.example/search',
        iconEndpoint: 'https://icons.example/icon',
      },
    });

    const jsonForm = multipartForm(
      'file',
      'icons.json',
      'application/json',
      localJsonPayload(2000),
    );
    const localJson = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, ...jsonForm.headers },
      payload: jsonForm.payload,
    });
    expect(localJson.statusCode).toBe(201);
    expect((localJson.json() as { source: IconSourceItem }).source).toMatchObject({
      kind: 'local_json',
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
    });

    const zipBuffer = makeZip({
      'manifest.json': JSON.stringify({
        name: '路由压缩包',
        author: 'Route Team',
        license: 'MIT',
        icons: [{ key: 'search', file: 'icons/search.svg' }],
      }),
      'icons/search.svg': SAFE_SVG,
    });
    const zipForm = multipartForm('file', 'icons.zip', 'application/zip', zipBuffer);
    const localZip = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-zip',
      headers: { cookie: adminCookie, ...zipForm.headers },
      payload: zipForm.payload,
    });
    expect(localZip.statusCode).toBe(201);
    expect((localZip.json() as { source: IconSourceItem }).source).toMatchObject({
      kind: 'local_zip',
      enabled: true,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: 1,
    });

    const finalList = await app.inject({
      method: 'GET',
      url: '/api/admin/sources',
      headers: { cookie: adminCookie },
    });
    expect(finalList.statusCode).toBe(200);
    expect((finalList.json() as { sources: IconSourceItem[] }).sources).toHaveLength(4);
    expect(ctx.fetchMock.calls.map((call) => call.url)).toEqual([
      'https://api.iconify.test/collections',
      'https://api.iconify.test/collections',
      'https://icons.example/manifest.json',
      'https://icons.example/search?query=search&limit=1&start=0',
      'https://icons.example/icon?key=search',
    ]);
  });

  it('blocks members and unauthenticated callers on every admin source endpoint', async () => {
    const ctx = await setupApp();
    const { app, adminCookie } = ctx;
    const memberCookie = await createMemberCookie(ctx);
    const jsonForm = multipartForm(
      'file',
      'icons.json',
      'application/json',
      localJsonPayload(),
    );
    const zipForm = multipartForm(
      'file',
      'icons.zip',
      'application/zip',
      makeZip({
        'manifest.json': JSON.stringify({
          name: '成员包',
          author: 'Team',
          license: 'MIT',
          icons: [{ key: 'search', file: 'icons/search.svg' }],
        }),
        'icons/search.svg': SAFE_SVG,
      }),
    );

    const requests: InjectOptions[] = [
      { method: 'GET', url: '/api/admin/sources' },
      { method: 'GET', url: '/api/admin/sources/iconify/catalog?q=lu' },
      { method: 'POST', url: '/api/admin/sources/iconify/lucide/enable' },
      {
        method: 'POST',
        url: '/api/admin/sources/custom-url',
        payload: { baseUrl: 'https://icons.example/' },
      },
      {
        method: 'POST',
        url: '/api/admin/sources/local-json',
        headers: jsonForm.headers,
        payload: jsonForm.payload,
      },
      {
        method: 'POST',
        url: '/api/admin/sources/local-zip',
        headers: zipForm.headers,
        payload: zipForm.payload,
      },
      {
        method: 'PATCH',
        url: '/api/admin/sources/any-id',
        payload: { enabled: true },
      },
    ];

    for (const request of requests) {
      const response = await app.inject({
        ...request,
        headers: { ...(request.headers ?? {}), cookie: memberCookie },
      });
      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('FORBIDDEN');
    }
    expect(ctx.fetchMock.calls).toHaveLength(0);
    expect(listSources(ctx.orm)).toHaveLength(0);

    const anonymous = await app.inject({
      method: 'GET',
      url: '/api/admin/sources',
    });
    expect(anonymous.statusCode).toBe(401);
    expect(errorOf(anonymous).code).toBe('UNAUTHENTICATED');

    const adminList = await app.inject({
      method: 'GET',
      url: '/api/admin/sources',
      headers: { cookie: adminCookie },
    });
    expect(adminList.statusCode).toBe(200);
    expect(listSources(ctx.orm)).toHaveLength(0);
  });

  it('validates uploads and upload size limits', async () => {
    const ctx = await setupApp({ maxUploadMb: 1 });
    const { app, adminCookie } = ctx;

    const notMultipart = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, 'content-type': 'application/json' },
      payload: { name: 'x' },
    });
    expect(notMultipart.statusCode).toBe(400);
    expect(errorOf(notMultipart).code).toBe('VALIDATION_ERROR');
    expect(errorOf(notMultipart).message).toContain('multipart');

    const wrongField = multipartForm(
      'avatar',
      'icons.json',
      'application/json',
      localJsonPayload(),
    );
    const wrongFieldResponse = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, ...wrongField.headers },
      payload: wrongField.payload,
    });
    expect(wrongFieldResponse.statusCode).toBe(400);
    expect(errorOf(wrongFieldResponse).code).toBe('VALIDATION_ERROR');
    expect(errorOf(wrongFieldResponse).message).toContain('file');

    const wrongExtension = multipartForm(
      'file',
      'icons.txt',
      'text/plain',
      localJsonPayload(),
    );
    const wrongExtResponse = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, ...wrongExtension.headers },
      payload: wrongExtension.payload,
    });
    expect(wrongExtResponse.statusCode).toBe(400);
    expect(errorOf(wrongExtResponse).code).toBe('VALIDATION_ERROR');
    expect(errorOf(wrongExtResponse).message).toContain('.json');

    const wrongZipExt = multipartForm('file', 'icons.json', 'application/json', localJsonPayload());
    const wrongZipExtResponse = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-zip',
      headers: { cookie: adminCookie, ...wrongZipExt.headers },
      payload: wrongZipExt.payload,
    });
    expect(wrongZipExtResponse.statusCode).toBe(400);
    expect(errorOf(wrongZipExtResponse).message).toContain('.zip');

    const big = multipartForm(
      'file',
      'big.json',
      'application/json',
      Buffer.alloc(1024 * 1024 + 1024, 0x61),
    );
    const tooLarge = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, ...big.headers },
      payload: big.payload,
    });
    expect(tooLarge.statusCode).toBe(413);
    expect(errorOf(tooLarge).code).toBe('SOURCE_UPLOAD_TOO_LARGE');

    expect(listSources(ctx.orm)).toHaveLength(0);
  });

  it('returns clear validation and source errors for invalid payloads and files', async () => {
    const ctx = await setupApp();
    const { app, adminCookie } = ctx;

    const badUrl = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/custom-url',
      headers: { cookie: adminCookie },
      payload: { baseUrl: 'ftp://icons.example' },
    });
    expect(badUrl.statusCode).toBe(400);
    expect(errorOf(badUrl).code).toBe('VALIDATION_ERROR');
    expect(ctx.fetchMock.calls).toHaveLength(0);

    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/admin/sources/any-id',
      headers: { cookie: adminCookie },
      payload: { name: '   ' },
    });
    expect(badPatch.statusCode).toBe(400);
    expect(errorOf(badPatch).code).toBe('VALIDATION_ERROR');

    const missingPatch = await app.inject({
      method: 'PATCH',
      url: '/api/admin/sources/missing-id',
      headers: { cookie: adminCookie },
      payload: { enabled: true },
    });
    expect(missingPatch.statusCode).toBe(404);
    expect(errorOf(missingPatch).code).toBe('SOURCE_NOT_FOUND');

    const dangerManifest = {
      name: '危险库',
      author: 'Team',
      license: 'MIT',
      icons: [{ key: 'evil', svg: UNSAFE_SVG }],
    };
    const dangerForm = multipartForm(
      'file',
      'danger.json',
      'application/json',
      Buffer.from(JSON.stringify(dangerManifest)),
    );
    const danger = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, ...dangerForm.headers },
      payload: dangerForm.payload,
    });
    expect(danger.statusCode).toBe(400);
    expect(errorOf(danger).code).toBe('SOURCE_ICON_INVALID');
    expect(errorOf(danger).message).toContain('evil');
    expect(listSources(ctx.orm)).toHaveLength(0);
  });

  it('blocks external lookups in offline mode while local uploads still work', async () => {
    const ctx = await setupApp({ offlineMode: true });
    const { app, adminCookie } = ctx;

    const catalog = await app.inject({
      method: 'GET',
      url: '/api/admin/sources/iconify/catalog',
      headers: { cookie: adminCookie },
    });
    expect(catalog.statusCode).toBe(503);
    expect(errorOf(catalog).code).toBe('SOURCE_OFFLINE_UNAVAILABLE');

    const customUrl = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/custom-url',
      headers: { cookie: adminCookie },
      payload: { baseUrl: 'https://icons.example/' },
    });
    expect(customUrl.statusCode).toBe(503);
    expect(errorOf(customUrl).code).toBe('SOURCE_OFFLINE_UNAVAILABLE');
    expect(ctx.fetchMock.calls).toHaveLength(0);

    const form = multipartForm(
      'file',
      'offline.json',
      'application/json',
      localJsonPayload(),
    );
    const uploaded = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/local-json',
      headers: { cookie: adminCookie, ...form.headers },
      payload: form.payload,
    });
    expect(uploaded.statusCode).toBe(201);
    expect((uploaded.json() as { source: IconSourceItem }).source.kind).toBe('local_json');
  });
});

it('成员预览与对比先鉴权，按模式校验，成功后不修改图库', async () => {
  const ctx = await setupApp();
  const cookie = await createMemberCookie(ctx);
  const before = listSources(ctx.orm);
  const post = (action: 'preview' | 'compare', payload: Record<string, unknown>, anonymous = false) =>
    ctx.app.inject({
      method: 'POST', url: '/api/sources/iconify/' + action,
      headers: anonymous ? {} : { cookie }, payload,
    });
  const browse = { mode: 'browse', prefix: 'lucide', query: '', page: 1 };
  const sample = { mode: 'samples', prefix: 'lucide' };
  expect((await post('preview', sample, true)).statusCode).toBe(401);
  expect((await post('compare', { query: 'home' }, true)).statusCode).toBe(401);
  expect((await post('preview', sample)).statusCode).toBe(400);
  expect((await post('preview', { ...browse, prefix: '../etc' })).statusCode).toBe(400);
  expect((await post('preview', { ...browse, page: 0 })).statusCode).toBe(400);
  expect((await post('compare', { query: '  ' })).statusCode).toBe(400);
  expect(ctx.fetchMock.calls).toHaveLength(0);
  for (const input of [browse, { ...sample, samples: [] }]) {
    const response = await post('preview', input);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      total: 1, icons: [{ name: 'house', svg: expect.stringContaining('<svg') }],
    });
  }
  const comparison = await post('compare', { query: 'home' });
  expect(comparison.statusCode).toBe(200);
  expect(comparison.json()).toMatchObject({ groups: [{ prefix: 'lucide', names: ['house'] }] });
  expect(listSources(ctx.orm)).toEqual(before);
});
