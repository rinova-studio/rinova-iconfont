import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HomeGalleryResponse } from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

const HOME_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M3 10L12 3L21 10V20H14V14H10V20H3V10Z"/></svg>';
const SEARCH_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="11" cy="11" r="7"/><path d="M21 21L16.5 16.5"/></svg>';
const DRAFT_ONLY_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="16" height="16"/></svg>';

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

async function createProject(name: string, slug: string): Promise<{ id: string; draftRevision: number }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name, slug },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { project: { id: string; draftRevision: number } }).project;
}

async function importIcon(
  projectId: string,
  input: { slug: string; displayName: string; keywords?: string[]; svg: string },
): Promise<{ id: string; unicode: number | null }> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload: input,
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { icon: { id: string; unicode: number | null } }).icon;
}

async function publishProject(projectId: string, version: string): Promise<void> {
  const projRes = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { cookie: adminCookie },
  });
  const rev = (projRes.json() as { project: { draftRevision: number } }).project.draftRevision;
  const pubRes = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/releases`,
    headers: { cookie: adminCookie },
    payload: { expectedDraftRevision: rev, version, notes: `发布 ${version}` },
  });
  expect(pubRes.statusCode).toBe(201);
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-home-gallery-'));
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

describe('GET /api/home/gallery', () => {
  it('excludes unpublished projects and never leaks draft-only icons', async () => {
    const published = await createProject('基础图标库', 'base-ui');
    const homeIcon = await importIcon(published.id, {
      slug: 'home',
      displayName: '首页',
      keywords: ['主页', '房子'],
      svg: HOME_SVG,
    });
    await publishProject(published.id, 'v1');

    // Add a draft-only icon AFTER v1 publish
    await importIcon(published.id, {
      slug: 'secret-draft',
      displayName: '未发布草稿图标',
      keywords: ['机密草稿'],
      svg: DRAFT_ONLY_SVG,
    });

    // Create an unpublished project with icons
    const unpublished = await createProject('未发布项目', 'unreleased-lib');
    await importIcon(unpublished.id, {
      slug: 'search',
      displayName: '搜索',
      svg: SEARCH_SVG,
    });

    const galleryRes = await app.inject({
      method: 'GET',
      url: '/api/home/gallery',
      headers: { cookie: adminCookie },
    });
    expect(galleryRes.statusCode).toBe(200);
    const body = galleryRes.json() as HomeGalleryResponse;

    expect(body.projects).toHaveLength(1);
    expect(body.projects[0]!.slug).toBe('base-ui');
    expect(body.projects[0]!.iconCount).toBe(1);
    expect(body.stats.publishedProjectCount).toBe(1);
    expect(body.stats.totalPublishedIcons).toBe(1);

    // Search for draft-only icon must return 0 projects
    const leakCheck = await app.inject({
      method: 'GET',
      url: '/api/home/gallery?q=secret-draft',
      headers: { cookie: adminCookie },
    });
    expect((leakCheck.json() as HomeGalleryResponse).projects).toHaveLength(0);

    // Search by published icon keyword & Unicode matches the published library
    const byKeyword = await app.inject({
      method: 'GET',
      url: `/api/home/gallery?q=${encodeURIComponent('房子')}`,
      headers: { cookie: adminCookie },
    });
    const keywordBody = byKeyword.json() as HomeGalleryResponse;
    expect(keywordBody.projects).toHaveLength(1);
    expect(keywordBody.projects[0]!.matchedIcons.map((i) => i.slug)).toEqual(['home']);

    if (homeIcon.unicode !== null) {
      const hex = homeIcon.unicode.toString(16).toUpperCase();
      const byUnicode = await app.inject({
        method: 'GET',
        url: `/api/home/gallery?q=${encodeURIComponent(`U+${hex}`)}`,
        headers: { cookie: adminCookie },
      });
      const uniBody = byUnicode.json() as HomeGalleryResponse;
      expect(uniBody.projects).toHaveLength(1);
      expect(uniBody.projects[0]!.matchedIcons[0]!.slug).toBe('home');
    }
  });

  it('filters active and archived published libraries while preserving global stats', async () => {
    const activeProj = await createProject('活跃库', 'active-lib');
    await importIcon(activeProj.id, { slug: 'home', displayName: '首页', svg: HOME_SVG });
    await publishProject(activeProj.id, 'v1');

    const archivedProj = await createProject('归档库', 'archived-lib');
    await importIcon(archivedProj.id, { slug: 'search', displayName: '搜索', svg: SEARCH_SVG });
    await publishProject(archivedProj.id, 'v1');
    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${archivedProj.id}/archive`,
      headers: { cookie: adminCookie },
    });
    expect(archiveRes.statusCode).toBe(200);

    const onlyArchived = await app.inject({
      method: 'GET',
      url: '/api/home/gallery?status=archived',
      headers: { cookie: adminCookie },
    });
    const archivedBody = onlyArchived.json() as HomeGalleryResponse;
    expect(archivedBody.projects).toHaveLength(1);
    expect(archivedBody.projects[0]!.slug).toBe('archived-lib');
    expect(archivedBody.stats.publishedProjectCount).toBe(2);
    expect(archivedBody.stats.activeProjectCount).toBe(1);
    expect(archivedBody.stats.archivedProjectCount).toBe(1);
  });
});
