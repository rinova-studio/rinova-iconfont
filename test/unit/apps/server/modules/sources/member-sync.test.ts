import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AuthUser } from '@rinova/shared';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '@src/server/config.js';
import {
  createOrm,
  openSqliteDatabase,
  type OrmDatabase,
  type SqliteDatabase,
} from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { createAdminSourcesService } from '@src/server/modules/sources/admin-service.js';
import { getSourceByCode, listSources, upsertIconifySource } from '@src/server/modules/sources/repository.js';
import { sourcesRoutes } from '@src/server/modules/sources/routes.js';
import { createSourcesService } from '@src/server/modules/sources/search-service.js';
import { createSyncService } from '@src/server/modules/sources/sync-service.js';

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

const MEMBER: AuthUser = {
  id: 'u-member',
  username: 'member',
  displayName: 'Member',
  role: 'member',
  avatarPath: null,
};

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;
let app: FastifyInstance | null;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-member-sync-'));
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
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function buildApp(options: {
  offlineMode?: boolean;
  actor?: AuthUser | null;
  fetchImpl: typeof fetch;
}): Promise<FastifyInstance> {
  const config = loadConfig({
    DATA_DIR: dataDir,
    OFFLINE_MODE: options.offlineMode ? 'true' : 'false',
    MAX_UPLOAD_MB: '20',
  });
  const adminSourcesService = createAdminSourcesService({
    orm,
    sqlite,
    config,
    apiBaseUrl: 'https://api.iconify.test',
    timeoutMs: 1000,
    fetchImpl: options.fetchImpl,
  });
  const syncService = createSyncService({
    sqlite,
    orm,
    config,
    apiBaseUrl: 'https://api.iconify.test',
    timeoutMs: 1000,
    maxRetries: 0,
    fetchImpl: options.fetchImpl,
  });
  const sourcesService = createSourcesService({
    sqlite,
    orm,
    config,
    apiBaseUrl: 'https://api.iconify.test',
    timeoutMs: 1000,
  });

  const server = Fastify({ logger: false });
  server.decorateRequest('authUser', null);
  server.addHook('onRequest', async (request) => {
    request.authUser = options.actor === undefined ? MEMBER : options.actor;
  });
  server.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(errorBody(error.code, error.message, error.details));
    }
    return reply.code(500).send(errorBody('INTERNAL_ERROR', error.message));
  });
  await server.register(sourcesRoutes, {
    sourcesService,
    adminSourcesService,
    syncService,
    config,
  });
  await server.ready();
  app = server;
  return server;
}

const SAMPLE_COLLECTIONS = {
  tabler: {
    name: 'Tabler Icons',
    total: 2,
    author: { name: 'Tabler', url: 'https://github.com/tabler/tabler-icons' },
    license: { title: 'MIT', spdx: 'MIT', url: 'https://github.com/tabler/tabler-icons/blob/master/LICENSE' },
  },
};

function createMockFetch(options: { failCollection?: boolean } = {}) {
  const requests: string[] = [];
  const fetchImpl = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
    void init;
    const urlStr = fetchUrl(input);
    requests.push(urlStr);
    const url = new URL(urlStr);
    if (url.pathname === '/collections') {
      return jsonResponse(SAMPLE_COLLECTIONS);
    }
    if (url.pathname === '/collection' && url.searchParams.get('prefix') === 'tabler') {
      if (options.failCollection) {
        return jsonResponse({ error: 'upstream error' }, 502);
      }
      return jsonResponse({
        prefix: 'tabler',
        total: 2,
        uncategorized: ['home', 'search'],
        hidden: [],
        aliases: {},
      });
    }
    if (url.pathname === '/tabler.json') {
      return jsonResponse({
        prefix: 'tabler',
        width: 24,
        height: 24,
        icons: {
          home: { body: '<path d="M3 10l9-7 9 7v11H3z"/>' },
          search: { body: '<circle cx="11" cy="11" r="7"/>' },
        },
        aliases: {},
      });
    }
    return jsonResponse({ error: 'not found' }, 404);
  }) as typeof fetch;
  return { fetchImpl, requests };
}

describe('POST /api/sources/iconify/:prefix/sync', () => {
  it('allows any authenticated member to directly sync an unadded Iconify library into local snapshot', async () => {
    const mock = createMockFetch();
    const server = await buildApp({ fetchImpl: mock.fetchImpl });

    expect(getSourceByCode(orm, 'iconify:tabler')).toBeNull();

    const res = await server.inject({
      method: 'POST',
      url: '/api/sources/iconify/tabler/sync',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as { success: boolean; error: string | null; source: { enabled: boolean; localSynced: boolean; activeSnapshotVer: number; iconCount: number; code: string } };
    expect(body.success).toBe(true);
    expect(body.error).toBeNull();
    expect(body.source.code).toBe('iconify:tabler');
    expect(body.source.enabled).toBe(true);
    expect(body.source.localSynced).toBe(true);
    expect(body.source.activeSnapshotVer).toBe(1);
    expect(body.source.iconCount).toBe(2);
  });

  it('cleans up temporary record when first-time sync fails so library never stays as online-only or disabled', async () => {
    const mock = createMockFetch({ failCollection: true });
    const server = await buildApp({ fetchImpl: mock.fetchImpl });

    const res = await server.inject({
      method: 'POST',
      url: '/api/sources/iconify/tabler/sync',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as { success: boolean; error: string | null };
    expect(body.success).toBe(false);
    expect(body.error).toBeTruthy();
    expect(getSourceByCode(orm, 'iconify:tabler')).toBeNull();
    expect(listSources(orm)).toHaveLength(0);
  });

  it('syncs a legacy already-enabled unsynced Iconify source directly to local', async () => {
    upsertIconifySource(orm, {
      prefix: 'tabler',
      metadata: SAMPLE_COLLECTIONS.tabler,
      enabled: true,
    });
    const mock = createMockFetch();
    const server = await buildApp({ fetchImpl: mock.fetchImpl });

    const res = await server.inject({
      method: 'POST',
      url: '/api/sources/iconify/tabler/sync',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as { success: boolean; source: { localSynced: boolean; activeSnapshotVer: number; iconCount: number } };
    expect(body.success).toBe(true);
    expect(body.source.localSynced).toBe(true);
    expect(body.source.activeSnapshotVer).toBe(1);
    expect(body.source.iconCount).toBe(2);
  });

  it('rejects disabled sources, offline mode, and unauthenticated requests', async () => {
    upsertIconifySource(orm, {
      prefix: 'tabler',
      metadata: SAMPLE_COLLECTIONS.tabler,
      enabled: false,
    });
    const mock = createMockFetch();
    const server = await buildApp({ fetchImpl: mock.fetchImpl });

    const disabledRes = await server.inject({
      method: 'POST',
      url: '/api/sources/iconify/tabler/sync',
    });
    expect(disabledRes.statusCode).toBe(400);

    await server.close();
    app = null;

    const offlineMock = createMockFetch();
    const offlineServer = await buildApp({ offlineMode: true, fetchImpl: offlineMock.fetchImpl });
    const offlineRes = await offlineServer.inject({
      method: 'POST',
      url: '/api/sources/iconify/lucide/sync',
    });
    expect(offlineRes.statusCode).toBe(503);
    expect(offlineMock.requests).toHaveLength(0);

    await offlineServer.close();
    app = null;

    const unauthServer = await buildApp({ actor: null, fetchImpl: mock.fetchImpl });
    const unauthRes = await unauthServer.inject({
      method: 'POST',
      url: '/api/sources/iconify/tabler/sync',
    });
    expect(unauthRes.statusCode).toBe(401);
  });
});
