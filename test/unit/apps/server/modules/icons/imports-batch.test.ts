import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { createOrm, openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { projectIcons } from '@src/server/db/schema.js';
import { recordSlugHistory } from '@src/server/modules/icons/slug-history.js';
import { eq } from 'drizzle-orm';

const SVG_HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 11 L12 3 L21 11 L21 20 L3 20 Z" fill="#FF0000"/></svg>';
const SVG_HOME_EQUIV =
  '<svg viewBox="0 0 24 24" class="lucide"><path fill="#ff0000" data-name="ignored" d="M 3 11 L 12 3 L 21 11 L 21 20 L 3 20 Z"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24"><path d="M4 4 L10 10 L4 10 Z" fill="#00AA00"/></svg>';
const SVG_CROWN =
  '<svg viewBox="0 0 24 24"><path d="M2 18 L5 6 L12 13 L19 6 L22 18 Z" fill="#0000FF"/></svg>';
const SVG_MULTI =
  '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/><path d="M12 12 L20 12 L20 20 L12 20 Z" fill="#0000FF"/></svg>';
const SVG_UNSAFE =
  '<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h1"/></svg>';

interface IconBody {
  icon: {
    id: string;
    slug: string;
    displayName: string;
    keywords: string[];
    mode: string;
    unicode: number | null;
    isMulticolor: boolean;
    originalSvg: string;
    version: number;
    groupId: string | null;
    transform: Record<string, unknown>;
  };
}

interface BatchCommitResultItem {
  index: number;
  status: 'created' | 'replaced' | 'skipped';
  reason?: string;
  icon?: IconBody['icon'];
  existingIcon?: IconBody['icon'];
  history?: { slug: string; lastUnicode: number | null; fate: string; renamedToSlug: string | null };
  duplicateOf?: Array<{ slug: string; scope: string }>;
}

interface BatchCommitBody {
  results: BatchCommitResultItem[];
  icons: IconBody['icon'][];
}

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let projectId: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function commitSingle(payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function analyze(payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/analyze`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function analyzeBatch(items: Array<Record<string, unknown>>) {
  return analyze({ items });
}

async function commitBatch(items: Array<Record<string, unknown>>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload: { items },
  });
}

async function createProject(): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name: '批量导入测试项目' },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { project: { id: string } }).project.id;
}

async function getProjectRevision(id: string): Promise<number> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${id}`,
    headers: { cookie: adminCookie },
  });
  return (response.json() as { project: { draftRevision: number } }).project.draftRevision;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-batch-'));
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
  projectId = await createProject();
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('batch analyze', () => {
  it('reports per-item conflicts, duplicate graphics, history reuse and multicolor', async () => {
    const existing = await commitSingle({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    expect(existing.statusCode).toBe(201);
    const existingIcon = (existing.json() as IconBody).icon;

    const orm = createOrm(sqlite);
    recordSlugHistory(orm, {
      projectId,
      slug: 'legacy',
      lastUnicode: 0xe009,
      lastMode: 'font',
      lastSvg: SVG_SEARCH,
      fate: 'deleted',
      renamedToSlug: null,
      recordedByName: '林溪',
      recordedAt: 1000,
    });
    recordSlugHistory(orm, {
      projectId,
      slug: 'legacy',
      lastUnicode: 0xe010,
      lastMode: 'font',
      lastSvg: SVG_CROWN,
      fate: 'renamed',
      renamedToSlug: 'legacy-new',
      recordedByName: '陈默',
      recordedAt: 2000,
    });

    const response = await analyzeBatch([
      { svg: SVG_HOME_EQUIV, fileName: 'house.svg' },
      { svg: SVG_SEARCH, slug: 'home' },
      { svg: SVG_SEARCH, fileName: '用户管理.svg' },
      { svg: SVG_SEARCH, fileName: 'user-management.svg' },
      { svg: SVG_MULTI, fileName: '星河入口.svg' },
      { svg: SVG_UNSAFE, fileName: 'bad.svg' },
      { svg: SVG_HOME_EQUIV, slug: 'house' },
      { svg: SVG_CROWN, slug: 'legacy' },
    ]);
    expect(response.statusCode).toBe(200);
    const items = (response.json() as { items: Array<Record<string, any>> }).items;
    expect(items).toHaveLength(8);

    const byIndex = new Map(items.map((item) => [item.index as number, item]));
    expect(byIndex.get(5)).toMatchObject({
      ok: false,
      fileName: 'bad.svg',
      error: { code: 'UNSAFE_SVG_CONTENT' },
    });

    expect(byIndex.get(0)).toMatchObject({
      ok: true,
      analysis: {
        suggestedSlug: 'house',
        suggestedDisplayName: 'house',
        isMulticolor: false,
        mode: 'font',
        slugConflict: null,
        historyReuse: null,
        duplicateGraphic: {
          existingIcons: [expect.objectContaining({ id: existingIcon.id, slug: 'home' })],
          batchIndices: [6],
        },
      },
    });

    expect(byIndex.get(1)).toMatchObject({
      ok: true,
      analysis: {
        candidateSlug: 'home',
        slugAvailable: false,
        slugConflict: {
          existingIcon: expect.objectContaining({ id: existingIcon.id, slug: 'home' }),
        },
      },
    });

    const item2 = byIndex.get(2)!;
    expect(item2.analysis.suggestedSlug).toBe('user-management');
    expect(item2.analysis.batchSlugConflict).toEqual({ indices: [3], count: 2 });
    expect(item2.analysis.duplicateGraphic.batchIndices.sort()).toEqual([1, 3]);

    const item3 = byIndex.get(3)!;
    expect(item3.analysis.suggestedSlug).toBe('user-management');
    expect(item3.analysis.batchSlugConflict).toEqual({ indices: [2], count: 2 });

    expect(byIndex.get(4)).toMatchObject({
      ok: true,
      analysis: {
        suggestedSlug: 'xing-he-ru-kou',
        isMulticolor: true,
        mode: 'svg-only',
      },
    });

    expect(byIndex.get(7)).toMatchObject({
      ok: true,
      analysis: {
        candidateSlug: 'legacy',
        slugConflict: null,
        historyReuse: {
          slug: 'legacy',
          lastUnicode: 0xe010,
          fate: 'renamed',
          renamedToSlug: 'legacy-new',
          recordedByName: '陈默',
        },
      },
    });
  });

  it('keeps legacy single analysis shape and includes new fields', async () => {
    await commitSingle({ svg: SVG_HOME, slug: 'home', displayName: '首页' });

    const conflict = await analyze({ svg: SVG_CROWN, slug: 'home' });
    expect(conflict.statusCode).toBe(200);
    expect((conflict.json() as { analysis: Record<string, unknown> }).analysis).toMatchObject({
      slugAvailable: false,
      isMulticolor: false,
      mode: 'font',
      candidateSlug: 'home',
      slugConflict: { existingIcon: expect.objectContaining({ slug: 'home' }) },
      batchSlugConflict: null,
      duplicateGraphic: null,
      historyReuse: null,
    });

    const multi = await analyze({ svg: SVG_MULTI, fileName: 'multi.svg' });
    expect((multi.json() as { analysis: Record<string, unknown> }).analysis).toMatchObject({
      isMulticolor: true,
      mode: 'svg-only',
    });
  });

  it('rejects archived and missing projects', async () => {
    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const archived = await analyzeBatch([{ svg: SVG_HOME, slug: 'home' }]);
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const missing = await app.inject({
      method: 'POST',
      url: '/api/projects/01MA0000000000000000000000/imports/analyze',
      headers: { cookie: adminCookie },
      payload: { items: [{ svg: SVG_HOME, slug: 'home' }] },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});

describe('batch commit default decisions', () => {
  it('skips unresolved conflicts by default and imports valid items atomically', async () => {
    const existing = await commitSingle({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    expect(existing.statusCode).toBe(201);
    const orm = createOrm(sqlite);
    recordSlugHistory(orm, {
      projectId,
      slug: 'legacy',
      lastUnicode: null,
      lastMode: 'svg-only',
      lastSvg: SVG_SEARCH,
      fate: 'deleted',
      renamedToSlug: null,
      recordedByName: '林溪',
      recordedAt: 1000,
    });

    const response = await commitBatch([
      { svg: SVG_SEARCH, slug: 'skipped-one', skip: true },
      { svg: SVG_SEARCH, slug: 'home', displayName: '冲突项' },
      { svg: SVG_HOME_EQUIV, slug: 'house', displayName: '相同图形' },
      { svg: SVG_SEARCH, slug: 'legacy', displayName: '旧标识' },
      { svg: SVG_CROWN, slug: 'crown', displayName: '皇冠', keywords: ['vip'] },
      { svg: SVG_MULTI, slug: 'badge', displayName: '徽章' },
    ]);
    expect(response.statusCode).toBe(200);
    const body = response.json() as BatchCommitBody;
    expect(body.results).toHaveLength(6);
    const byIndex = new Map(body.results.map((result) => [result.index, result]));

    expect(byIndex.get(0)).toMatchObject({ status: 'skipped', reason: 'USER_SKIPPED' });
    expect(byIndex.get(1)).toMatchObject({
      status: 'skipped',
      reason: 'SLUG_CONFLICT',
      existingIcon: expect.objectContaining({ slug: 'home' }),
    });
    expect(byIndex.get(2)).toMatchObject({
      status: 'skipped',
      reason: 'DUPLICATE_GRAPHIC',
      duplicateOf: [expect.objectContaining({ slug: 'home', scope: 'project' })],
    });
    expect(byIndex.get(3)).toMatchObject({
      status: 'skipped',
      reason: 'HISTORY_REUSE_UNCONFIRMED',
      history: expect.objectContaining({ slug: 'legacy' }),
    });
    expect(byIndex.get(4)).toMatchObject({
      status: 'created',
      icon: expect.objectContaining({
        slug: 'crown',
        displayName: '皇冠',
        keywords: ['vip'],
        mode: 'font',
        isMulticolor: false,
      }),
    });
    expect(byIndex.get(5)).toMatchObject({
      status: 'created',
      icon: expect.objectContaining({
        slug: 'badge',
        mode: 'svg-only',
        isMulticolor: true,
      }),
    });
    expect(body.icons.map((icon) => icon.slug)).toEqual(['crown', 'badge']);
    expect(await getProjectRevision(projectId)).toBe(3);

    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons`,
      headers: { cookie: adminCookie },
    });
    expect((list.json() as { total: number }).total).toBe(3);
  });

  it('rejects duplicate slugs in the same batch without writing anything', async () => {
    const before = await getProjectRevision(projectId);
    const response = await commitBatch([
      { svg: SVG_SEARCH, slug: 'dup', displayName: '甲' },
      { svg: SVG_CROWN, slug: 'dup', displayName: '乙' },
    ]);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: 'BATCH_SLUG_CONFLICT',
        message: '同一批次存在重复的英文标识，请修改标识或仅保留一项',
        details: { conflicts: [{ slug: 'dup', indices: [0, 1] }] },
      },
    });
    expect(await getProjectRevision(projectId)).toBe(before);
    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons`,
      headers: { cookie: adminCookie },
    });
    expect((list.json() as { total: number }).total).toBe(0);

    const withSkipped = await commitBatch([
      { svg: SVG_SEARCH, slug: 'single', displayName: '保留' },
      { svg: SVG_CROWN, slug: 'single', displayName: '跳过', skip: true },
    ]);
    expect(withSkipped.statusCode).toBe(200);
    expect((withSkipped.json() as BatchCommitBody).icons.map((icon) => icon.slug)).toEqual(['single']);
  });
});

describe('batch commit explicit confirmations and replacement', () => {
  it('imports confirmed history reuse, duplicate graphics, and replaces existing icons', async () => {
    const existing = await commitSingle({
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      keywords: ['主页'],
    });
    expect(existing.statusCode).toBe(201);
    const home = (existing.json() as IconBody).icon;
    const orm = createOrm(sqlite);
    orm
      .update(projectIcons)
      .set({
        unicode: 0xe001,
        monochromeSvg: '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>',
        mode: 'font',
      })
      .where(eq(projectIcons.id, home.id))
      .run();
    recordSlugHistory(orm, {
      projectId,
      slug: 'legacy',
      lastUnicode: 0xe009,
      lastMode: 'font',
      lastSvg: SVG_SEARCH,
      fate: 'deleted',
      renamedToSlug: null,
      recordedByName: '林溪',
      recordedAt: 1000,
    });

    const response = await commitBatch([
      { svg: SVG_HOME_EQUIV, slug: 'house', displayName: '房子', allowDuplicateGraphic: true },
      { svg: SVG_SEARCH, slug: 'legacy', displayName: '复用', confirmHistoryReuse: true },
      {
        svg: SVG_MULTI,
        slug: 'home',
        displayName: '新首页',
        keywords: ['新主页'],
        replaceExisting: true,
      },
    ]);
    expect(response.statusCode).toBe(200);
    const body = response.json() as BatchCommitBody;
    const byIndex = new Map(body.results.map((result) => [result.index, result]));
    expect(byIndex.get(0)).toMatchObject({
      status: 'created',
      icon: { slug: 'house', unicode: 0xe002 },
    });
    expect(byIndex.get(1)).toMatchObject({
      status: 'created',
      icon: { slug: 'legacy', displayName: '复用', unicode: 0xe003 },
    });
    const replaced = byIndex.get(2)!;
    expect(replaced.status).toBe('replaced');
    expect(replaced.icon).toMatchObject({
      id: home.id,
      slug: 'home',
      displayName: '新首页',
      keywords: ['新主页'],
      unicode: 0xe001,
      isMulticolor: true,
      mode: 'svg-only',
      version: 2,
      groupId: null,
    });
    expect(replaced.icon?.originalSvg).toContain('#FF0000');
    expect(await getProjectRevision(projectId)).toBe(4);

    const stored = sqlite
      .prepare('SELECT monochrome_svg, monochrome_stale FROM project_icons WHERE id = ?')
      .get(home.id) as { monochrome_svg: string | null; monochrome_stale: number };
    expect(stored.monochrome_svg).not.toBeNull();
    expect(stored.monochrome_stale).toBe(1);
  });

  it('skips replacing an existing icon when the new graphic duplicates another icon', async () => {
    await commitSingle({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    await commitSingle({ svg: SVG_SEARCH, slug: 'search', displayName: '搜索' });

    const response = await commitBatch([
      { svg: SVG_SEARCH, slug: 'home', displayName: '替换为搜索', replaceExisting: true },
    ]);
    expect(response.statusCode).toBe(200);
    const body = response.json() as BatchCommitBody;
    expect(body.results[0]).toMatchObject({
      status: 'skipped',
      reason: 'DUPLICATE_GRAPHIC',
      duplicateOf: [expect.objectContaining({ slug: 'search', scope: 'project' })],
    });
    expect(body.icons).toEqual([]);
  });

  it('clears stale monochrome state when replacing with a single-color graphic', async () => {
    const existing = await commitSingle({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    const home = (existing.json() as IconBody).icon;
    const orm = createOrm(sqlite);
    orm
      .update(projectIcons)
      .set({ unicode: 0xe002, mode: 'font', monochromeSvg: '<svg/>', monochromeStale: true })
      .where(eq(projectIcons.id, home.id))
      .run();

    const response = await commitBatch([
      { svg: SVG_CROWN, slug: 'home', displayName: '皇冠首页', replaceExisting: true },
    ]);
    expect(response.statusCode).toBe(200);
    const result = (response.json() as BatchCommitBody).results[0]!;
    expect(result.status).toBe('replaced');
    expect(result.icon).toMatchObject({
      id: home.id,
      slug: 'home',
      unicode: 0xe002,
      mode: 'font',
      isMulticolor: false,
      version: 2,
    });
    const stored = sqlite
      .prepare('SELECT monochrome_svg, monochrome_stale FROM project_icons WHERE id = ?')
      .get(home.id) as { monochrome_svg: string | null; monochrome_stale: number };
    expect(stored.monochrome_svg).toBeNull();
    expect(stored.monochrome_stale).toBe(0);
  });

  it('handles duplicate graphics within the same batch per-item', async () => {
    const skipped = await commitBatch([
      { svg: SVG_SEARCH, slug: 'one', displayName: '一' },
      { svg: SVG_SEARCH, slug: 'two', displayName: '二' },
    ]);
    expect(skipped.statusCode).toBe(200);
    const skippedBody = skipped.json() as BatchCommitBody;
    expect(skippedBody.results.map((result) => result.status)).toEqual(['skipped', 'skipped']);
    expect(skippedBody.results[0]).toMatchObject({
      reason: 'DUPLICATE_GRAPHIC',
      duplicateOf: expect.arrayContaining([expect.objectContaining({ slug: 'two', scope: 'batch' })]),
    });
    expect(skippedBody.icons).toEqual([]);

    const confirmed = await commitBatch([
      { svg: SVG_SEARCH, slug: 'one', displayName: '一', allowDuplicateGraphic: true },
      { svg: SVG_SEARCH, slug: 'two', displayName: '二', allowDuplicateGraphic: true },
    ]);
    expect(confirmed.statusCode).toBe(200);
    expect((confirmed.json() as BatchCommitBody).icons.map((icon) => icon.slug)).toEqual([
      'one',
      'two',
    ]);
  });
});

describe('legacy single commit enforcement', () => {
  it('requires explicit confirmations for existing slug, history reuse and duplicate graphics', async () => {
    const existing = await commitSingle({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    const home = (existing.json() as IconBody).icon;
    const orm = createOrm(sqlite);
    recordSlugHistory(orm, {
      projectId,
      slug: 'legacy',
      lastUnicode: 0xe009,
      lastMode: 'font',
      lastSvg: SVG_SEARCH,
      fate: 'deleted',
      renamedToSlug: null,
      recordedByName: '林溪',
      recordedAt: 1000,
    });

    const slugConflict = await commitSingle({ svg: SVG_CROWN, slug: 'home' });
    expect(slugConflict.statusCode).toBe(409);
    expect(slugConflict.json()).toEqual({
      error: { code: 'ICON_SLUG_CONFLICT', message: '英文标识已存在' },
    });

    const historyConflict = await commitSingle({ svg: SVG_CROWN, slug: 'legacy' });
    expect(historyConflict.statusCode).toBe(409);
    expect(historyConflict.json()).toMatchObject({
      error: {
        code: 'SLUG_HISTORY_CONFIRMATION_REQUIRED',
        message: '该英文标识曾被历史图标使用，请确认复用',
        details: { history: expect.objectContaining({ slug: 'legacy' }) },
      },
    });

    const confirmedHistory = await commitSingle({
      svg: SVG_CROWN,
      slug: 'legacy',
      confirmHistoryReuse: true,
    });
    expect(confirmedHistory.statusCode).toBe(201);
    expect((confirmedHistory.json() as IconBody).icon.slug).toBe('legacy');

    const duplicate = await commitSingle({ svg: SVG_HOME_EQUIV, slug: 'house' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({
      error: {
        code: 'DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED',
        message: '检测到相同图形，请确认是否继续导入',
        details: { duplicates: [expect.objectContaining({ slug: 'home' })] },
      },
    });

    const confirmedDuplicate = await commitSingle({
      svg: SVG_HOME_EQUIV,
      slug: 'house',
      allowDuplicateGraphic: true,
    });
    expect(confirmedDuplicate.statusCode).toBe(201);

    const replaced = await commitSingle({
      svg: SVG_SEARCH,
      slug: 'home',
      displayName: '替换首页',
      replaceExisting: true,
    });
    expect(replaced.statusCode).toBe(201);
    expect((replaced.json() as IconBody).icon).toMatchObject({
      id: home.id,
      slug: 'home',
      displayName: '替换首页',
      version: 2,
    });
  });

  it('returns 400 for unsafe SVG and does not write', async () => {
    const response = await commitSingle({ svg: SVG_UNSAFE, slug: 'unsafe' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'UNSAFE_SVG_CONTENT' },
    });
  });
});

describe('batch validation and atomicity', () => {
  it('reports per-item SVG errors and rolls back the whole batch', async () => {
    const before = await getProjectRevision(projectId);
    const response = await commitBatch([
      { svg: SVG_CROWN, slug: 'valid' },
      { svg: SVG_UNSAFE, slug: 'bad' },
    ]);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: 'UNSAFE_SVG_CONTENT',
        details: {
          errors: [expect.objectContaining({ index: 1, code: 'UNSAFE_SVG_CONTENT' })],
        },
      },
    });
    expect(await getProjectRevision(projectId)).toBe(before);
    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons`,
      headers: { cookie: adminCookie },
    });
    expect((list.json() as { total: number }).total).toBe(0);
  });

  it('validates groups atomically and rejects unknown groups', async () => {
    const response = await commitBatch([
      { svg: SVG_CROWN, slug: 'valid' },
      { svg: SVG_SEARCH, slug: 'invalid-group', groupId: '01MA0000000000000000000000' },
    ]);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });
    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons`,
      headers: { cookie: adminCookie },
    });
    expect((list.json() as { total: number }).total).toBe(0);
  });

  it('rejects archived or missing projects and invalid batch payloads', async () => {
    const empty = await analyzeBatch([]);
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    const emptyCommit = await commitBatch([]);
    expect(emptyCommit.statusCode).toBe(400);

    const invalidSlug = await commitBatch([{ svg: SVG_CROWN, slug: 'Bad_Slug' }]);
    expect(invalidSlug.statusCode).toBe(400);
    expect(invalidSlug.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const archived = await commitBatch([{ svg: SVG_CROWN, slug: 'crown' }]);
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const missing = await app.inject({
      method: 'POST',
      url: '/api/projects/01MA0000000000000000000000/imports/commit',
      headers: { cookie: adminCookie },
      payload: { items: [{ svg: SVG_CROWN, slug: 'crown' }] },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});
