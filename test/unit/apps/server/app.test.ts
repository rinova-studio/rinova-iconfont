import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { AppError } from '@src/server/errors.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-app-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/health', () => {
  it('returns ok when the database responds', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', db: 'ok' });
  });

  it('returns 503 when the database is unavailable', async () => {
    sqlite.close();

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'error', db: 'error' });
  });
});

describe('unified error handling', () => {
  it('returns the unified NOT_FOUND envelope for unknown routes', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/not-exist' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: '资源不存在' },
    });
  });

  it('maps AppError to the configured status code and envelope', async () => {
    app.get('/api/test-app-error', { config: { public: true } }, () => {
      throw new AppError(409, 'ICON_CONFLICT', '图标已被其他成员修改', { currentVersion: 2 });
    });

    const response = await app.inject({ method: 'GET', url: '/api/test-app-error' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: 'ICON_CONFLICT',
        message: '图标已被其他成员修改',
        details: { currentVersion: 2 },
      },
    });
  });

  it('omits details when AppError has none', async () => {
    app.get('/api/test-forbidden', { config: { public: true } }, () => {
      throw new AppError(403, 'PROJECT_ARCHIVED', '项目已归档，只读');
    });

    const response = await app.inject({ method: 'GET', url: '/api/test-forbidden' });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: { code: 'PROJECT_ARCHIVED', message: '项目已归档，只读' },
    });
  });

  it('hides internal error details behind INTERNAL_ERROR', async () => {
    app.get('/api/test-crash', { config: { public: true } }, () => {
      throw new Error('secret internal detail');
    });

    const response = await app.inject({ method: 'GET', url: '/api/test-crash' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' },
    });
    expect(response.body).not.toContain('secret internal detail');
  });

  it('returns a 4xx envelope for malformed JSON bodies', async () => {
    app.post('/api/test-echo', { config: { public: true } }, async (request) => request.body);

    const response = await app.inject({
      method: 'POST',
      url: '/api/test-echo',
      headers: { 'content-type': 'application/json' },
      payload: '{invalid',
    });

    expect(response.statusCode).toBe(400);
    const body = response.json() as { error: { code: string; message: string } };
    expect(body.error.code).toBeTruthy();
    expect(body.error.message).toBeTruthy();
  });
});
