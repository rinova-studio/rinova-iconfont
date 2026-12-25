import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CopyAnalyzeResponse, CopyCommitResponse, IconItem } from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

const STAR_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L15 9L22 9L16.5 13.5L18.5 21L12 16.5L5.5 21L7.5 13.5L2 9L9 9L12 2Z"/></svg>';
const BELL_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 3C8.5 3 6 5.5 6 9V15L4 17V18H20V17L18 15V9C18 5.5 15.5 3 12 3Z"/></svg>';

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

async function createProject(name: string, slug: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name, slug },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { project: { id: string } }).project.id;
}

async function importIcon(projectId: string, slug: string, displayName: string, svg: string): Promise<IconItem> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload: { slug, displayName, svg },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { icon: IconItem }).icon;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-copy-service-'));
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

describe('cross-project icon copy', () => {
  it('analyzes and deep-copies draft icons independently into another project', async () => {
    const sourceId = await createProject('源项目', 'src-proj');
    const targetId = await createProject('目标项目', 'dst-proj');
    const star = await importIcon(sourceId, 'star', '收藏', STAR_SVG);

    const analyzeRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${targetId}/copy/analyze`,
      headers: { cookie: adminCookie },
      payload: {
        items: [
          {
            clientKey: 'k1',
            sourceProjectId: sourceId,
            sourceType: 'draft',
            sourceIconId: star.id,
            expectedSourceUpdatedAt: star.updatedAt,
          },
        ],
      },
    });
    expect(analyzeRes.statusCode).toBe(200);
    const analyzed = analyzeRes.json() as CopyAnalyzeResponse;
    expect(analyzed.readyCount).toBe(1);
    expect(analyzed.items[0]!.status).toBe('ready');

    const commitRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${targetId}/copy/commit`,
      headers: { cookie: adminCookie },
      payload: {
        items: [
          {
            clientKey: 'k1',
            sourceProjectId: sourceId,
            sourceType: 'draft',
            sourceIconId: star.id,
            expectedSourceUpdatedAt: star.updatedAt,
          },
        ],
      },
    });
    expect(commitRes.statusCode).toBe(200);
    const committed = commitRes.json() as CopyCommitResponse;
    expect(committed.createdCount).toBe(1);
    expect(committed.results[0]!.icon?.slug).toBe('star');
    expect(committed.results[0]!.icon?.id).not.toBe(star.id);
  });

  it('flags same-project copy, slug conflicts, and archived target projects', async () => {
    const sourceId = await createProject('源项目', 'src-proj-2');
    const targetId = await createProject('目标项目', 'dst-proj-2');
    const bell = await importIcon(sourceId, 'bell', '通知', BELL_SVG);
    await importIcon(targetId, 'bell', '已有通知', STAR_SVG);

    // Same-project check
    const sameRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${sourceId}/copy/analyze`,
      headers: { cookie: adminCookie },
      payload: {
        items: [
          {
            clientKey: 'same',
            sourceProjectId: sourceId,
            sourceType: 'draft',
            sourceIconId: bell.id,
          },
        ],
      },
    });
    expect((sameRes.json() as CopyAnalyzeResponse).items[0]!.status).toBe('same_project');

    // Slug conflict check + rename commit
    const conflictRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${targetId}/copy/analyze`,
      headers: { cookie: adminCookie },
      payload: {
        items: [
          {
            clientKey: 'c1',
            sourceProjectId: sourceId,
            sourceType: 'draft',
            sourceIconId: bell.id,
          },
        ],
      },
    });
    expect((conflictRes.json() as CopyAnalyzeResponse).items[0]!.status).toBe('slug_conflict');

    const renamedCommit = await app.inject({
      method: 'POST',
      url: `/api/projects/${targetId}/copy/commit`,
      headers: { cookie: adminCookie },
      payload: {
        items: [
          {
            clientKey: 'c1',
            sourceProjectId: sourceId,
            sourceType: 'draft',
            sourceIconId: bell.id,
            slug: 'bell-new',
          },
        ],
      },
    });
    const renamedBody = renamedCommit.json() as CopyCommitResponse;
    expect(renamedBody.createdCount).toBe(1);
    expect(renamedBody.results[0]!.targetSlug).toBe('bell-new');

    // Archived target check
    await app.inject({
      method: 'POST',
      url: `/api/projects/${targetId}/archive`,
      headers: { cookie: adminCookie },
    });
    const archivedAnalyze = await app.inject({
      method: 'POST',
      url: `/api/projects/${targetId}/copy/analyze`,
      headers: { cookie: adminCookie },
      payload: {
        items: [
          {
            clientKey: 'arch',
            sourceProjectId: sourceId,
            sourceType: 'draft',
            sourceIconId: bell.id,
            slug: 'bell-archived',
          },
        ],
      },
    });
    const archBody = archivedAnalyze.json() as CopyAnalyzeResponse;
    expect(archBody.targetArchived).toBe(true);
    expect(archBody.items[0]!.status).toBe('target_archived');
  });
});
