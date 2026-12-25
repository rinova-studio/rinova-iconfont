import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ApiTokenItem, CreateApiTokenResponse } from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-tokens-'));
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
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('read-only personal access tokens', () => {
  it('shows plaintext token once, enforces read-only scope, and revokes immediately', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/profile/tokens',
      headers: { cookie: adminCookie },
      payload: { name: 'Cursor MCP' },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as CreateApiTokenResponse;
    expect(created.plainToken.startsWith('rin_')).toBe(true);

    // Listing must never return the plaintext token again
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/profile/tokens',
      headers: { cookie: adminCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).not.toContain(created.plainToken);
    const list = listRes.json() as { tokens: ApiTokenItem[] };
    expect(list.tokens).toHaveLength(1);
    expect(list.tokens[0]!.name).toBe('Cursor MCP');

    // Read-only Bearer token can call /api/mcp (tools/list)
    const mcpRes = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { authorization: `Bearer ${created.plainToken}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(mcpRes.statusCode).toBe(200);

    // Read-only Bearer token is strictly forbidden from non-allowlisted endpoints
    const galleryRes = await app.inject({
      method: 'GET',
      url: '/api/home/gallery',
      headers: { authorization: `Bearer ${created.plainToken}` },
    });
    expect(galleryRes.statusCode).toBe(403);

    // Read-only Bearer token is strictly forbidden from mutating endpoints
    const writeRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { authorization: `Bearer ${created.plainToken}` },
      payload: { name: '非法写入' },
    });
    expect(writeRes.statusCode).toBe(403);

    // Read-only Bearer token cannot manage tokens
    const tokenListWithPat = await app.inject({
      method: 'GET',
      url: '/api/profile/tokens',
      headers: { authorization: `Bearer ${created.plainToken}` },
    });
    expect(tokenListWithPat.statusCode).toBe(403);

    // Revoke token -> takes effect immediately
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/profile/tokens/${created.token.id}`,
      headers: { cookie: adminCookie },
    });
    expect(revokeRes.statusCode).toBe(204);

    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { authorization: `Bearer ${created.plainToken}` },
      payload: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    expect(afterRevoke.statusCode).toBe(401);
  });
});
