import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { getOfflineSyncEnabled, setOfflineSyncEnabled } from '@src/server/modules/sources/settings.js';
import { createOrm } from '@src/server/db/client.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let memberCookie: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-v11-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
  await app.ready();

  const setup = await app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
  });
  adminCookie = getSessionCookie(setup);

  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: { username: 'linxi', displayName: '林溪' },
  });
  const tempPassword = (created.json() as { temporaryPassword: string }).temporaryPassword;
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'linxi', password: tempPassword },
  });
  memberCookie = getSessionCookie(login);
});

afterEach(async () => {
  await app.close();
  sqlite.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('V1.1 backend enhancements', () => {
  it('supports updating project description and returns enrichment fields', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: memberCookie },
      payload: { name: '核心业务', description: '初始简介' },
    });
    expect(createRes.statusCode).toBe(201);
    const createdProject = (createRes.json() as { project: { id: string; description: string; previewIcons?: unknown[] } }).project;
    expect(createdProject.description).toBe('初始简介');

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${createdProject.id}`,
      headers: { cookie: memberCookie },
      payload: { name: '核心业务 V2', description: '更新后的简介' },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = (patchRes.json() as { project: { name: string; description: string; latestReleaseVersion: string | null; previewIcons: unknown[] } }).project;
    expect(updated.name).toBe('核心业务 V2');
    expect(updated.description).toBe('更新后的简介');
    expect(updated.latestReleaseVersion).toBeNull();
    expect(Array.isArray(updated.previewIcons)).toBe(true);
  });

  it('persists offline sync global setting and enforces admin guard', async () => {
    const orm = createOrm(sqlite);
    expect(getOfflineSyncEnabled(orm)).toBe(true);

    const memberGet = await app.inject({
      method: 'GET',
      url: '/api/admin/settings/offline-sync',
      headers: { cookie: memberCookie },
    });
    expect(memberGet.statusCode).toBe(403);

    const adminGet = await app.inject({
      method: 'GET',
      url: '/api/admin/settings/offline-sync',
      headers: { cookie: adminCookie },
    });
    expect(adminGet.statusCode).toBe(200);
    expect((adminGet.json() as { enabled: boolean }).enabled).toBe(true);

    const adminPut = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings/offline-sync',
      headers: { cookie: adminCookie },
      payload: { enabled: false },
    });
    expect(adminPut.statusCode).toBe(200);
    expect((adminPut.json() as { enabled: boolean }).enabled).toBe(false);
    expect(getOfflineSyncEnabled(orm)).toBe(false);

    setOfflineSyncEnabled(orm, true);
    expect(getOfflineSyncEnabled(orm)).toBe(true);
  });

  it('allows authenticated members to upload local JSON source via /api/sources/local-json', async () => {
    const payload = JSON.stringify({
      name: '测试本地库',
      author: 'Rinova',
      license: 'MIT',
      icons: [
        {
          key: 'star',
          displayName: '星标',
          body: '<path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z"/>',
          tags: ['star', 'favorite'],
        },
      ],
    });
    const boundary = '----rinova-v11-boundary';
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="demo.json"',
      'Content-Type: application/json',
      '',
      payload,
      `--${boundary}--`,
      '',
    ].join('\r\n');

    const res = await app.inject({
      method: 'POST',
      url: '/api/sources/local-json',
      headers: {
        cookie: memberCookie,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });
    expect(res.statusCode).toBe(201);
    const json = res.json() as { source: { name: string; kind: string } };
    expect(json.source.kind).toBe('local_json');
    expect(json.source.name).toBe('测试本地库');
  });
});
