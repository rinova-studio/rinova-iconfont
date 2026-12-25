import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';

let dataDir: string;
let webDistDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;

function createWebDist(dir: string): void {
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><body><div id="app">Rinova SPA</div></body></html>');
  writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log("rinova");');
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-static-data-'));
  webDistDir = mkdtempSync(path.join(tmpdir(), 'rinova-static-web-'));
});

afterEach(async () => {
  if (app) {
    await app.close();
  }
  if (sqlite?.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(webDistDir, { recursive: true, force: true });
});

describe('production static web hosting', () => {
  it('serves built web assets and falls back to index.html for SPA routes', async () => {
    createWebDist(webDistDir);
    const config = { ...loadConfig({ DATA_DIR: dataDir }), webDistDir };
    sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
    app = buildApp({ config, sqlite, logger: false });

    const root = await app.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);
    expect(root.headers['content-type']).toContain('text/html');
    expect(root.body).toContain('Rinova SPA');

    const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.body).toContain('rinova');

    for (const spaPath of ['/setup', '/login', '/projects/01MA0000000000000000000000', '/admin']) {
      const response = await app.inject({ method: 'GET', url: spaPath });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Rinova SPA');
    }
  });

  it('keeps API 404 responses as JSON and does not swallow missing assets', async () => {
    createWebDist(webDistDir);
    const config = { ...loadConfig({ DATA_DIR: dataDir }), webDistDir };
    sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
    app = buildApp({ config, sqlite, logger: false });

    const apiMissing = await app.inject({ method: 'GET', url: '/api/not-exist' });
    expect(apiMissing.statusCode).toBe(404);
    expect(apiMissing.json()).toEqual({
      error: { code: 'NOT_FOUND', message: '资源不存在' },
    });

    const assetMissing = await app.inject({ method: 'GET', url: '/assets/missing.js' });
    expect(assetMissing.statusCode).toBe(404);
    expect(assetMissing.json()).toEqual({
      error: { code: 'NOT_FOUND', message: '资源不存在' },
    });
  });

  it('returns JSON 404 for non-API routes when no web build is present', async () => {
    const config = { ...loadConfig({ DATA_DIR: dataDir }), webDistDir };
    sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
    app = buildApp({ config, sqlite, logger: false });

    const response = await app.inject({ method: 'GET', url: '/setup' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: '资源不存在' },
    });
  });
});
