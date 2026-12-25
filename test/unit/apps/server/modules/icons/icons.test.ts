import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

interface IconBody {
  icon: {
    id: string;
    projectId: string;
    groupId: string | null;
    slug: string;
    displayName: string;
    keywords: string[];
    mode: string;
    unicode: number | null;
    isMulticolor: boolean;
    originalSvg: string;
    transform: Record<string, unknown>;
    sourceMeta: { kind: string; sourceName: string; license: string };
    version: number;
    updatedBy: string | null;
    updatedByName: string | null;
    updatedAt: number;
    createdAt: number;
  };
}

const SVG_HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 11 12 3l9 8v9z"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/></svg>';
const SVG_EDIT =
  '<svg width="24" height="24"><rect x="3" y="3" width="18" height="18"/></svg>';
const SVG_CROWN =
  '<svg viewBox="0 0 24 24"><polygon points="2,18 5,6 12,13 19,6 22,18"/></svg>';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function createProject(name = '管理后台'): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { project: { id: string } }).project.id;
}

async function createGroup(projectId: string, name: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/groups`,
    headers: { cookie: adminCookie },
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { group: { id: string } }).group.id;
}

async function analyze(projectId: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/analyze`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function commit(projectId: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload,
  });
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-icons-'));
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

describe('POST /api/projects/:id/imports/analyze', () => {
  it('requires authentication', async () => {
    const projectId = await createProject();
    const response = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/imports/analyze`,
      payload: { svg: SVG_HOME },
    });
    expect(response.statusCode).toBe(401);
  });

  it('analyzes pasted SVG source', async () => {
    const projectId = await createProject();
    const response = await analyze(projectId, { svg: SVG_HOME });

    expect(response.statusCode).toBe(200);
    const analysis = (response.json() as { analysis: Record<string, unknown> }).analysis;
    expect(analysis).toMatchObject({
      viewBox: '0 0 24 24',
      suggestedSlug: null,
      suggestedDisplayName: null,
      slugAvailable: null,
    });
    expect(String(analysis.sanitizedSvg)).toContain('<svg');
    expect(String(analysis.sanitizedSvg)).toContain('viewBox="0 0 24 24"');
  });

  it('suggests slug and display name from an ASCII filename and checks availability', async () => {
    const projectId = await createProject();
    const response = await analyze(projectId, { svg: SVG_HOME, fileName: 'Home Icon.svg' });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { analysis: Record<string, unknown> }).analysis).toMatchObject({
      suggestedSlug: 'home-icon',
      suggestedDisplayName: 'Home Icon',
      slugAvailable: true,
    });

    await commit(projectId, { svg: SVG_HOME, slug: 'home-icon' });
    const again = await analyze(projectId, { svg: SVG_HOME, fileName: 'Home Icon.svg' });
    expect((again.json() as { analysis: Record<string, unknown> }).analysis.slugAvailable).toBe(false);

    const explicit = await analyze(projectId, { svg: SVG_HOME, slug: 'home-icon' });
    expect((explicit.json() as { analysis: Record<string, unknown> }).analysis.slugAvailable).toBe(false);
  });

  it('suggests slug via offline dictionary for Chinese filenames', async () => {
    const projectId = await createProject();
    const dictResponse = await analyze(projectId, { svg: SVG_HOME, fileName: '首页.svg' });
    expect((dictResponse.json() as { analysis: Record<string, unknown> }).analysis).toMatchObject({
      suggestedSlug: 'home',
      suggestedDisplayName: '首页',
      slugAvailable: true,
    });

    const pinyinResponse = await analyze(projectId, { svg: SVG_HOME, fileName: '星河入口.svg' });
    expect((pinyinResponse.json() as { analysis: Record<string, unknown> }).analysis).toMatchObject({
      suggestedSlug: 'xing-he-ru-kou',
      suggestedDisplayName: '星河入口',
      slugAvailable: true,
    });
  });

  it('returns specific errors for invalid SVG content', async () => {
    const projectId = await createProject();
    const cases: Array<[string, string]> = [
      [`${SVG_HOME}${SVG_HOME}`, 'MULTIPLE_SVGS_NOT_ALLOWED'],
      ['<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT'],
      ['<svg viewBox="0 0 24 24"></svg>', 'EMPTY_SVG_CANVAS'],
      ['<svg viewBox="0 0 24 24"><path d="M0 0h1"></svg>', 'SVG_PARSE_ERROR'],
    ];
    for (const [svg, code] of cases) {
      const response = await analyze(projectId, { svg });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code } });
    }
  });

  it('rejects missing payload fields and archived projects', async () => {
    const projectId = await createProject();
    const missing = await analyze(projectId, {});
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const archived = await analyze(projectId, { svg: SVG_HOME });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toEqual({
      error: { code: 'PROJECT_ARCHIVED', message: '项目已归档，只读' },
    });

    const missingProject = await analyze('01MA0000000000000000000000', { svg: SVG_HOME });
    expect(missingProject.statusCode).toBe(404);
    expect(missingProject.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});

describe('POST /api/projects/:id/imports/commit', () => {
  it('commits a pasted SVG with metadata and bumps project draft revision', async () => {
    const projectId = await createProject();
    const response = await commit(projectId, {
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      keywords: ['主页', '房子', '主页', 'house'],
    });

    expect(response.statusCode).toBe(201);
    const icon = (response.json() as IconBody).icon;
    expect(icon.id).toMatch(/^[0-9A-Z]{26}$/);
    expect(icon).toMatchObject({
      projectId,
      groupId: null,
      slug: 'home',
      displayName: '首页',
      keywords: ['主页', '房子', 'house'],
      mode: 'font',
      unicode: 0xe001,
      isMulticolor: false,
      version: 1,
      updatedByName: '管理员',
      sourceMeta: { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' },
      transform: {
        scale: 100,
        offsetX: 0,
        offsetY: 0,
        rotate: 0,
        flipH: false,
        flipV: false,
      },
    });
    expect(icon.originalSvg).toContain('<path');
    expect(icon.originalSvg).toContain('xmlns="http://www.w3.org/2000/svg"');

    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}`,
      headers: { cookie: adminCookie },
    });
    expect(detail.json().project).toMatchObject({
      iconCount: 1,
      draftRevision: 1,
      draftStatus: 'unreleased',
    });
  });

  it('records local file source metadata, group and fills missing display name', async () => {
    const projectId = await createProject();
    const groupId = await createGroup(projectId, '导航');
    const response = await commit(projectId, {
      svg: SVG_SEARCH,
      slug: 'search',
      groupId,
      fileName: 'Search.svg',
    });

    expect(response.statusCode).toBe(201);
    const icon = (response.json() as IconBody).icon;
    expect(icon.displayName).toBe('');
    expect(icon.keywords).toEqual([]);
    expect(icon.groupId).toBe(groupId);
    expect(icon.sourceMeta).toEqual({
      kind: 'local_file',
      sourceName: 'Search.svg',
      license: '团队自有',
    });
  });

  it('rejects duplicate slugs, invalid slugs and invalid SVG content', async () => {
    const projectId = await createProject();
    const first = await commit(projectId, { svg: SVG_HOME, slug: 'home' });
    expect(first.statusCode).toBe(201);

    const duplicate = await commit(projectId, { svg: SVG_SEARCH, slug: 'home' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      error: { code: 'ICON_SLUG_CONFLICT', message: '英文标识已存在' },
    });

    for (const slug of ['Home', '2home', 'home_alt', 'a--b', 'home-']) {
      const invalidSlug = await commit(projectId, { svg: SVG_SEARCH, slug });
      expect(invalidSlug.statusCode).toBe(400);
      expect(invalidSlug.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    }

    const unsafe = await commit(projectId, {
      svg: '<svg viewBox="0 0 24 24"><script>x</script><path d="M0 0h1"/></svg>',
      slug: 'unsafe',
    });
    expect(unsafe.statusCode).toBe(400);
    expect(unsafe.json()).toMatchObject({ error: { code: 'UNSAFE_SVG_CONTENT' } });
  });

  it('rejects unknown groups, archived projects and unknown projects', async () => {
    const projectId = await createProject();
    const otherProjectId = await createProject('另一个项目');
    const foreignGroup = await createGroup(otherProjectId, '导航');

    const badGroup = await commit(projectId, {
      svg: SVG_HOME,
      slug: 'home',
      groupId: foreignGroup,
    });
    expect(badGroup.statusCode).toBe(404);
    expect(badGroup.json()).toEqual({
      error: { code: 'GROUP_NOT_FOUND', message: '分组不存在' },
    });

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const archived = await commit(projectId, { svg: SVG_HOME, slug: 'home' });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const missing = await commit('01MA0000000000000000000000', { svg: SVG_HOME, slug: 'home' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});

describe('GET /api/projects/:id/icons', () => {
  async function seedFourIcons(projectId: string) {
    const nav = await createGroup(projectId, '导航');
    const actions = await createGroup(projectId, '操作');
    const home = (await commit(projectId, {
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      keywords: ['主页', 'house'],
      groupId: nav,
    })).json() as IconBody;
    const search = (await commit(projectId, {
      svg: SVG_SEARCH,
      slug: 'search',
      displayName: '搜索',
      keywords: ['查找'],
      groupId: nav,
    })).json() as IconBody;
    const edit = (await commit(projectId, {
      svg: SVG_EDIT,
      slug: 'edit',
      displayName: '首页',
      keywords: ['修改'],
      groupId: actions,
    })).json() as IconBody;
    const crown = (await commit(projectId, {
      svg: SVG_CROWN,
      slug: 'crown',
      displayName: '会员皇冠',
      keywords: ['vip'],
    })).json() as IconBody;
    sqlite.prepare('UPDATE project_icons SET created_at = ? WHERE id = ?').run(1000, home.icon.id);
    sqlite.prepare('UPDATE project_icons SET created_at = ? WHERE id = ?').run(2000, search.icon.id);
    sqlite.prepare('UPDATE project_icons SET created_at = ? WHERE id = ?').run(3000, edit.icon.id);
    sqlite.prepare('UPDATE project_icons SET created_at = ? WHERE id = ?').run(4000, crown.icon.id);
    return { nav, actions, home: home.icon, search: search.icon, edit: edit.icon, crown: crown.icon };
  }

  it('paginates icons ordered by newest first', async () => {
    const projectId = await createProject();
    const seeded = await seedFourIcons(projectId);

    const page1 = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?page=1&pageSize=2`,
      headers: { cookie: adminCookie },
    });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json() as {
      icons: Array<{ id: string }>;
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
    };
    expect(body1.total).toBe(4);
    expect(body1.page).toBe(1);
    expect(body1.pageSize).toBe(2);
    expect(body1.totalPages).toBe(2);
    expect(body1.icons.map((icon) => icon.id)).toEqual([seeded.crown.id, seeded.edit.id]);

    const page2 = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?page=2&pageSize=2`,
      headers: { cookie: adminCookie },
    });
    expect((page2.json() as { icons: Array<{ id: string }> }).icons.map((icon) => icon.id)).toEqual([
      seeded.search.id,
      seeded.home.id,
    ]);

    const page3 = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?page=3&pageSize=2`,
      headers: { cookie: adminCookie },
    });
    expect((page3.json() as { icons: unknown[] }).icons).toEqual([]);
    expect((page3.json() as { totalPages: number }).totalPages).toBe(2);
  });

  it('searches by slug, display name and keywords case-insensitively', async () => {
    const projectId = await createProject();
    const seeded = await seedFourIcons(projectId);

    const bySlug = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=HOME`,
      headers: { cookie: adminCookie },
    });
    expect((bySlug.json() as { icons: Array<{ id: string }> }).icons.map((i) => i.id)).toEqual([
      seeded.home.id,
    ]);

    const byDisplayName = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=${encodeURIComponent('首页')}`,
      headers: { cookie: adminCookie },
    });
    expect((byDisplayName.json() as { icons: Array<{ slug: string }> }).icons.map((i) => i.slug).sort()).toEqual([
      'edit',
      'home',
    ]);

    const byKeyword = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=${encodeURIComponent('主页')}`,
      headers: { cookie: adminCookie },
    });
    expect((byKeyword.json() as { icons: Array<{ id: string }> }).icons.map((i) => i.id)).toEqual([
      seeded.home.id,
    ]);

    const byEnglishKeyword = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=HOUSE`,
      headers: { cookie: adminCookie },
    });
    expect((byEnglishKeyword.json() as { icons: Array<{ id: string }> }).icons.map((i) => i.id)).toEqual([
      seeded.home.id,
    ]);

    const noMatch = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=notfound`,
      headers: { cookie: adminCookie },
    });
    expect(noMatch.json()).toMatchObject({ icons: [], total: 0, totalPages: 0 });

    const literalPercent = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=%25`,
      headers: { cookie: adminCookie },
    });
    expect((literalPercent.json() as { total: number }).total).toBe(0);
  });

  it('filters by group, ungrouped and combined search', async () => {
    const projectId = await createProject();
    const seeded = await seedFourIcons(projectId);

    const nav = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?groupId=${seeded.nav}`,
      headers: { cookie: adminCookie },
    });
    expect((nav.json() as { icons: Array<{ id: string }> }).icons.map((i) => i.id)).toEqual([
      seeded.search.id,
      seeded.home.id,
    ]);

    const ungrouped = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?groupId=ungrouped`,
      headers: { cookie: adminCookie },
    });
    expect((ungrouped.json() as { icons: Array<{ id: string }> }).icons.map((i) => i.id)).toEqual([
      seeded.crown.id,
    ]);

    const combined = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?groupId=${seeded.nav}&q=${encodeURIComponent('首页')}`,
      headers: { cookie: adminCookie },
    });
    expect((combined.json() as { icons: Array<{ id: string }> }).icons.map((i) => i.id)).toEqual([
      seeded.home.id,
    ]);

    const invalidGroup = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?groupId=01MA0000000000000000000000`,
      headers: { cookie: adminCookie },
    });
    expect(invalidGroup.statusCode).toBe(404);
    expect(invalidGroup.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });
  });

  it('validates pagination parameters and returns single icon detail', async () => {
    const projectId = await createProject();
    const seeded = await seedFourIcons(projectId);

    const badPage = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?page=0`,
      headers: { cookie: adminCookie },
    });
    expect(badPage.statusCode).toBe(400);
    expect(badPage.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const badSize = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?pageSize=501`,
      headers: { cookie: adminCookie },
    });
    expect(badSize.statusCode).toBe(400);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${seeded.home.id}`,
      headers: { cookie: adminCookie },
    });
    expect(detail.statusCode).toBe(200);
    expect((detail.json() as IconBody).icon).toMatchObject({
      id: seeded.home.id,
      slug: 'home',
      displayName: '首页',
      groupId: seeded.nav,
    });

    const missing = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/01MA0000000000000000000000`,
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      error: { code: 'ICON_NOT_FOUND', message: '图标不存在' },
    });

    const missingProject = await app.inject({
      method: 'GET',
      url: '/api/projects/01MA0000000000000000000000/icons',
      headers: { cookie: adminCookie },
    });
    expect(missingProject.statusCode).toBe(404);
    expect(missingProject.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});

it('名称、工作图形和变换在同一版本中保存，冲突时全部保留', async () => {
  const projectId = await createProject();
  const first = (await commit(projectId, { svg: SVG_HOME, slug: 'home' })).json<IconBody>().icon;
  const url = `/api/projects/${projectId}/icons/${first.id}`;
  const headers = { cookie: adminCookie };
  const update = (displayName: string, svg: string) => app.inject({
    method: 'PATCH', url, headers,
    payload: {
      expectedVersion: first.version, displayName,
      adjustment: { svg, transform: { ...first.transform, flipH: true, rotate: 90 } },
    },
  });
  const saved = (await update('新图形', SVG_EDIT)).json<IconBody>().icon;
  expect(saved).toMatchObject({
    version: first.version + 1, sourceMeta: first.sourceMeta,
    unicode: first.unicode, displayName: '新图形', transform: { flipH: true, rotate: 90 },
  });
  expect(saved.originalSvg).toContain('<rect');
  expect((await update('过期修改', SVG_HOME)).statusCode).toBe(409);
  expect((await app.inject({method:'GET',url,headers})).json<IconBody>().icon).toEqual(saved);
});

it('AI 编辑将已有单色字体图标直接改为多色后自动切换为 svg-only 并保留造型、透明背景与永久 Unicode', async () => {
  const projectId = await createProject();
  const monoSvg =
    '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const first = (await commit(projectId, { svg: monoSvg, slug: 'shield-check', displayName: '校验' }))
    .json<IconBody>().icon;
  expect(first).toMatchObject({
    mode: 'font',
    isMulticolor: false,
    unicode: 0xe001,
  });

  const multicolorSvg =
    '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" stroke="#2563EB" stroke-width="2"/><path d="M9 12l2 2 4-4" stroke="#10B981" stroke-width="2" stroke-linecap="round"/></svg>';
  const res = await app.inject({
    method: 'PATCH',
    url: `/api/projects/${projectId}/icons/${first.id}`,
    headers: { cookie: adminCookie },
    payload: {
      expectedVersion: first.version,
      adjustment: {
        svg: multicolorSvg,
        transform: first.transform,
      },
    },
  });
  expect(res.statusCode).toBe(200);
  const updated = res.json<IconBody>().icon;
  expect(updated).toMatchObject({
    id: first.id,
    slug: 'shield-check',
    displayName: '校验',
    mode: 'svg-only',
    isMulticolor: true,
    unicode: 0xe001,
    monochromeSvg: null,
    monochromeStale: false,
    version: first.version + 1,
  });
  expect(updated.originalSvg).toContain('fill="none"');
  expect(updated.originalSvg).toContain('#2563EB');
  expect(updated.originalSvg).toContain('#10B981');
});
