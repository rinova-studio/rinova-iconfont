import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

const SVG_HOME =
  '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24"><path d="M4 4 L14 4 L14 14 L4 14 Z" fill="#00AA00"/></svg>';
const SVG_USER =
  '<svg viewBox="0 0 24 24"><path d="M6 6 L18 6 L18 18 L6 18 Z" fill="#0000FF"/></svg>';
const SVG_FULL =
  '<svg viewBox="0 0 24 24"><path d="M8 2 L16 2 L16 22 L8 22 Z" fill="#444444"/></svg>';
const SVG_MULTI_1 =
  '<svg viewBox="0 0 24 24"><path d="M1 1 L8 1 L8 8 L1 8 Z" fill="#FF0000"/><path d="M12 12 L20 12 L20 20 L12 20 Z" fill="#0000FF"/></svg>';
const SVG_MULTI_2 =
  '<svg viewBox="0 0 24 24"><path d="M2 3 L9 3 L9 9 L2 9 Z" fill="#00AA00"/><path d="M11 13 L21 13 L21 21 L11 21 Z" fill="#AA00AA"/></svg>';
const SVG_MULTI_3 =
  '<svg viewBox="0 0 24 24"><path d="M3 2 L10 2 L10 10 L3 10 Z" fill="#123456"/><path d="M12 12 L21 12 L21 20 L12 20 Z" fill="#ABCDEF"/></svg>';

interface IconBody {
  icon: {
    id: string;
    projectId: string;
    groupId: string | null;
    slug: string;
    displayName: string;
    keywords: string[];
    mode: 'font' | 'svg-only';
    unicode: number | null;
    isMulticolor: boolean;
    originalSvg: string;
    monochromeSvg: string | null;
    monochromeStale: boolean;
    version: number;
    updatedByName: string | null;
    updatedAt: number;
    createdAt: number;
  };
}

interface BatchDeletePreviewBody {
  total: number;
  icons: Array<{
    id: string;
    slug: string;
    mode: string;
    unicode: number | null;
    className: string | null;
    version: number;
  }>;
  invalidReferences: Array<{
    iconId: string;
    slug: string;
    displayName: string;
    className: string;
    unicode: number | null;
    unicodeLabel: string | null;
  }>;
}

interface BatchMonochromePreviewBody {
  total: number;
  convertible: number;
  skipped: number;
  failed: number;
  items: Array<{
    iconId: string;
    slug: string;
    status: 'ready' | 'skipped' | 'failed';
    previewSvg?: string;
    monochromeStale?: boolean;
    hasMonochrome?: boolean;
    reason?: string;
    message?: string;
  }>;
}

interface BatchMonochromeConfirmBody {
  total: number;
  confirmed: number;
  skipped: number;
  failed: number;
  results: Array<{
    iconId: string;
    slug: string;
    displayName: string;
    status: 'confirmed' | 'skipped' | 'failed';
    reason?: string;
    message?: string;
    icon?: IconBody['icon'];
  }>;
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

async function createGroup(name: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/groups`,
    headers: { cookie: adminCookie },
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { group: { id: string } }).group.id;
}

async function importIcon(payload: Record<string, unknown>): Promise<IconBody['icon']> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload,
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as IconBody).icon;
}

async function getIcon(iconId: string): Promise<IconBody['icon']> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}/icons/${iconId}`,
    headers: { cookie: adminCookie },
  });
  expect(response.statusCode).toBe(200);
  return (response.json() as IconBody).icon;
}

async function getProjectRevision(): Promise<number> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { cookie: adminCookie },
  });
  return (response.json() as { project: { draftRevision: number } }).project.draftRevision;
}

async function postBatch(pathName: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/batch/${pathName}`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function exportSvgs(payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/svg-export`,
    headers: { cookie: adminCookie },
    payload,
  });
}

function unicodeRows() {
  return sqlite
    .prepare(
      'SELECT codepoint, icon_id, first_slug FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
    )
    .all(projectId) as Array<{ codepoint: number; icon_id: string | null; first_slug: string }>;
}

function historyRows() {
  return sqlite
    .prepare(
      'SELECT slug, last_unicode, last_mode, fate, renamed_to_slug FROM project_slug_history WHERE project_id = ? ORDER BY slug',
    )
    .all(projectId) as Array<{
    slug: string;
    last_unicode: number | null;
    last_mode: string;
    fate: string;
    renamed_to_slug: string | null;
  }>;
}

function iconDbRow(iconId: string) {
  return sqlite
    .prepare(
      'SELECT mode, unicode, monochrome_svg, monochrome_stale, version, keywords_json, group_id FROM project_icons WHERE id = ?',
    )
    .get(iconId) as {
    mode: string;
    unicode: number | null;
    monochrome_svg: string | null;
    monochrome_stale: number;
    version: number;
    keywords_json: string;
    group_id: string | null;
  };
}

function setArchived(): void {
  sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-batches-'));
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
  const project = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name: '批量测试项目', slug: 'batch-test' },
  });
  projectId = (project.json() as { project: { id: string } }).project.id;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('batch selection and operations', () => {
  it('resolves exact ids and filter complement selections for batch group moves', async () => {
    const groupA = await createGroup('导航');
    const home = await importIcon({
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      keywords: ['首页'],
      groupId: groupA,
    });
    const search = await importIcon({
      svg: SVG_SEARCH,
      slug: 'search',
      displayName: '搜索',
      keywords: ['搜索'],
      groupId: groupA,
    });
    const user = await importIcon({
      svg: SVG_USER,
      slug: 'user',
      displayName: '用户',
      keywords: ['用户'],
    });
    const badge = await importIcon({
      svg: SVG_MULTI_1,
      slug: 'badge',
      displayName: '徽标',
      keywords: ['多色'],
    });
    expect(await getProjectRevision()).toBe(5);

    const move1 = await postBatch('move-group', {
      selection: { mode: 'ids', ids: [home.id, user.id] },
      groupId: groupA,
    });
    expect(move1.statusCode).toBe(200);
    expect(move1.json()).toEqual({ total: 2, updated: 1, unchanged: 1 });
    expect(await getProjectRevision()).toBe(6);
    expect(await getIcon(home.id)).toMatchObject({ groupId: groupA, version: 1 });
    expect(await getIcon(user.id)).toMatchObject({
      groupId: groupA,
      version: 2,
      updatedByName: '管理员',
    });

    const move2 = await postBatch('move-group', {
      selection: {
        mode: 'complement',
        filter: { groupId: groupA },
        excludeIds: [home.id, user.id],
      },
      groupId: null,
    });
    expect(move2.statusCode).toBe(200);
    expect(move2.json()).toEqual({ total: 1, updated: 1, unchanged: 0 });
    expect(await getProjectRevision()).toBe(7);
    expect(await getIcon(search.id)).toMatchObject({ groupId: null, version: 2 });

    const move3 = await postBatch('move-group', {
      selection: { mode: 'complement', filter: { q: 'U+E002' } },
      groupId: groupA,
    });
    expect(move3.statusCode).toBe(200);
    expect(move3.json()).toEqual({ total: 1, updated: 1, unchanged: 0 });
    expect(await getProjectRevision()).toBe(8);
    expect(await getIcon(search.id)).toMatchObject({ groupId: groupA, version: 3 });

    const move4 = await postBatch('move-group', {
      selection: { mode: 'ids', ids: [badge.id, user.id] },
      groupId: '',
    });
    expect(move4.statusCode).toBe(200);
    expect(move4.json()).toEqual({ total: 2, updated: 1, unchanged: 1 });
    expect(await getProjectRevision()).toBe(9);
    expect(await getIcon(user.id)).toMatchObject({ groupId: null, version: 3 });
    expect(await getIcon(badge.id)).toMatchObject({ groupId: null, version: 1 });

    const empty = await postBatch('move-group', {
      selection: {
        mode: 'complement',
        filter: { groupId: groupA },
        excludeIds: [home.id, search.id],
      },
      groupId: null,
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', details: [expect.objectContaining({ path: 'selection' })] },
    });

    const missing = await postBatch('move-group', {
      selection: { mode: 'ids', ids: [home.id, 'missing-icon'] },
      groupId: null,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      error: { code: 'ICON_NOT_FOUND', details: { missingIds: ['missing-icon'] } },
    });
    expect(await getIcon(home.id)).toMatchObject({ groupId: groupA, version: 1 });

    const missingGroup = await postBatch('move-group', {
      selection: { mode: 'ids', ids: [home.id] },
      groupId: 'missing-group',
    });
    expect(missingGroup.statusCode).toBe(404);
    expect(missingGroup.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });

    const missingFilterGroup = await postBatch('move-group', {
      selection: { mode: 'complement', filter: { groupId: 'missing-group' } },
      groupId: null,
    });
    expect(missingFilterGroup.statusCode).toBe(404);
    expect(missingFilterGroup.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });
    expect(await getProjectRevision()).toBe(9);

    setArchived();
    const archived = await postBatch('move-group', {
      selection: { mode: 'ids', ids: [home.id] },
      groupId: null,
    });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
    expect(await getProjectRevision()).toBe(9);
  });

  it('adds deduplicated keywords transactionally and reports keyword limit violations', async () => {
    const home = await importIcon({
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      keywords: ['首页'],
    });
    const search = await importIcon({
      svg: SVG_SEARCH,
      slug: 'search',
      displayName: '搜索',
      keywords: ['搜索'],
    });
    const user = await importIcon({ svg: SVG_USER, slug: 'user', displayName: '用户' });
    const full = await importIcon({
      svg: SVG_FULL,
      slug: 'full',
      displayName: '满词',
      keywords: Array.from({ length: 20 }, (_, index) => `kw${index + 1}`),
    });
    expect(await getProjectRevision()).toBe(4);

    const added = await postBatch('add-keywords', {
      selection: { mode: 'ids', ids: [home.id, search.id] },
      keywords: [' 导航 ', '首页', '导航'],
    });
    expect(added.statusCode).toBe(200);
    expect(added.json()).toEqual({ total: 2, updated: 2, unchanged: 0 });
    expect(await getProjectRevision()).toBe(6);
    expect(await getIcon(home.id)).toMatchObject({
      keywords: ['首页', '导航'],
      unicode: 0xe001,
      slug: 'home',
      version: 2,
    });
    expect(await getIcon(search.id)).toMatchObject({
      keywords: ['搜索', '导航', '首页'],
      unicode: 0xe002,
      version: 2,
    });
    expect(await getIcon(user.id)).toMatchObject({ keywords: [], version: 1 });

    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=${encodeURIComponent('导航')}`,
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as { total: number; icons: IconBody['icon'][] };
    expect(listBody.total).toBe(2);
    expect(listBody.icons.map((icon) => icon.slug).sort()).toEqual(['home', 'search']);

    const repeat = await postBatch('add-keywords', {
      selection: { mode: 'ids', ids: [home.id, search.id] },
      keywords: ['导航', '首页'],
    });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json()).toEqual({ total: 2, updated: 0, unchanged: 2 });
    expect(await getProjectRevision()).toBe(6);
    expect(await getIcon(home.id)).toMatchObject({ version: 2 });

    const limit = await postBatch('add-keywords', {
      selection: { mode: 'ids', ids: [home.id, full.id] },
      keywords: ['新词'],
    });
    expect(limit.statusCode).toBe(400);
    expect(limit.json()).toMatchObject({
      error: {
        code: 'KEYWORD_LIMIT_EXCEEDED',
        details: { icons: [{ id: full.id, slug: 'full', count: 21 }] },
      },
    });
    expect(await getIcon(home.id)).toMatchObject({
      keywords: ['首页', '导航'],
      version: 2,
    });
    expect(await getIcon(full.id)).toMatchObject({ keywords: expect.any(Array), version: 1 });
    expect((await getIcon(full.id)).keywords).toHaveLength(20);
    expect(await getProjectRevision()).toBe(6);

    for (const keywords of [[], [''], ['x'.repeat(31)]]) {
      const invalid = await postBatch('add-keywords', {
        selection: { mode: 'ids', ids: [home.id] },
        keywords,
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    }

    setArchived();
    const archived = await postBatch('add-keywords', {
      selection: { mode: 'ids', ids: [home.id] },
      keywords: ['归档'],
    });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
    expect(await getProjectRevision()).toBe(6);
  });

  it('previews delete impact and deletes icons while retaining unicode occupancy and history', async () => {
    const groupA = await createGroup('导航');
    const home = await importIcon({
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      groupId: groupA,
    });
    const user = await importIcon({ svg: SVG_USER, slug: 'user', displayName: '用户' });
    const badge = await importIcon({
      svg: SVG_MULTI_1,
      slug: 'badge',
      displayName: '徽标',
    });
    expect(await getProjectRevision()).toBe(4);

    const preview = await postBatch('delete-preview', {
      selection: { mode: 'ids', ids: [home.id, badge.id] },
    });
    expect(preview.statusCode).toBe(200);
    const previewBody = preview.json() as BatchDeletePreviewBody;
    expect(previewBody.total).toBe(2);
    expect(previewBody.icons).toHaveLength(2);
    expect(previewBody.icons.find((item) => item.id === home.id)).toMatchObject({
      slug: 'home',
      mode: 'font',
      unicode: 0xe001,
      className: 'icon-home',
      version: 1,
    });
    expect(previewBody.icons.find((item) => item.id === badge.id)).toMatchObject({
      slug: 'badge',
      mode: 'svg-only',
      unicode: null,
      className: null,
      version: 1,
    });
    expect(previewBody.invalidReferences).toEqual([
      {
        iconId: home.id,
        slug: 'home',
        displayName: '首页',
        className: 'icon-home',
        unicode: 0xe001,
        unicodeLabel: 'U+E001',
      },
    ]);
    expect(await getProjectRevision()).toBe(4);
    expect(historyRows()).toEqual([]);
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: home.id, first_slug: 'home' },
      { codepoint: 0xe002, icon_id: user.id, first_slug: 'user' },
    ]);

    const byText = await postBatch('delete-preview', {
      selection: { mode: 'complement', filter: { q: '用户' } },
    });
    expect(byText.statusCode).toBe(200);
    const byTextBody = byText.json() as BatchDeletePreviewBody;
    expect(byTextBody.total).toBe(1);
    expect(byTextBody.icons[0]).toMatchObject({ id: user.id, slug: 'user' });
    expect(byTextBody.invalidReferences[0]).toMatchObject({
      className: 'icon-user',
      unicodeLabel: 'U+E002',
    });

    const emptyPreview = await postBatch('delete-preview', {
      selection: {
        mode: 'complement',
        filter: { groupId: groupA },
        excludeIds: [home.id],
      },
    });
    expect(emptyPreview.statusCode).toBe(400);
    expect(emptyPreview.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const deleted = await postBatch('delete', {
      selection: {
        mode: 'complement',
        filter: {},
        excludeIds: [user.id],
      },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ total: 2, deleted: 2 });
    expect(await getProjectRevision()).toBe(6);
    expect(await getIcon(user.id)).toMatchObject({ id: user.id, version: 1 });
    for (const removedId of [home.id, badge.id]) {
      const missing = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/icons/${removedId}`,
        headers: { cookie: adminCookie },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toMatchObject({ error: { code: 'ICON_NOT_FOUND' } });
    }
    expect(historyRows()).toEqual([
      {
        slug: 'badge',
        last_unicode: null,
        last_mode: 'svg-only',
        fate: 'deleted',
        renamed_to_slug: null,
      },
      {
        slug: 'home',
        last_unicode: 0xe001,
        last_mode: 'font',
        fate: 'deleted',
        renamed_to_slug: null,
      },
    ]);
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: null, first_slug: 'home' },
      { codepoint: 0xe002, icon_id: user.id, first_slug: 'user' },
    ]);

    const retryDeleted = await postBatch('delete', {
      selection: { mode: 'ids', ids: [home.id] },
    });
    expect(retryDeleted.statusCode).toBe(404);
    expect(retryDeleted.json()).toMatchObject({
      error: { code: 'ICON_NOT_FOUND', details: { missingIds: [home.id] } },
    });
    const emptyDelete = await postBatch('delete', {
      selection: { mode: 'complement', filter: {}, excludeIds: [user.id] },
    });
    expect(emptyDelete.statusCode).toBe(400);
    expect(await getProjectRevision()).toBe(6);

    const unauth = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/batch/delete`,
      payload: { selection: { mode: 'ids', ids: [user.id] } },
    });
    expect(unauth.statusCode).toBe(401);

    setArchived();
    const archivedDelete = await postBatch('delete', {
      selection: { mode: 'ids', ids: [user.id] },
    });
    expect(archivedDelete.statusCode).toBe(403);
    expect(archivedDelete.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
    const archivedPreview = await postBatch('delete-preview', {
      selection: { mode: 'ids', ids: [user.id] },
    });
    expect(archivedPreview.statusCode).toBe(200);
    expect((archivedPreview.json() as BatchDeletePreviewBody).total).toBe(1);
    expect(await getProjectRevision()).toBe(6);
  });

  it('previews batch monochrome conversion item by item without side effects', async () => {
    const badgeOne = await importIcon({ svg: SVG_MULTI_1, slug: 'badge-one' });
    const home = await importIcon({ svg: SVG_HOME, slug: 'home' });
    const badgeBad = await importIcon({ svg: SVG_MULTI_2, slug: 'badge-bad' });
    sqlite
      .prepare('UPDATE project_icons SET original_svg = ? WHERE id = ?')
      .run('not-an-svg', badgeBad.id);
    expect(await getProjectRevision()).toBe(3);

    const preview = await postBatch('monochrome-preview', {
      selection: { mode: 'ids', ids: [badgeOne.id, home.id, badgeBad.id] },
    });
    expect(preview.statusCode).toBe(200);
    const body = preview.json() as BatchMonochromePreviewBody;
    expect(body).toMatchObject({ total: 3, convertible: 1, skipped: 1, failed: 1 });
    expect(body.items).toHaveLength(3);
    const ready = body.items.find((item) => item.iconId === badgeOne.id)!;
    expect(ready).toMatchObject({
      slug: 'badge-one',
      status: 'ready',
      monochromeStale: false,
      hasMonochrome: false,
    });
    expect(ready.previewSvg).toContain('fill="currentColor"');
    expect(ready.previewSvg).not.toContain('#FF0000');
    expect(body.items.find((item) => item.iconId === home.id)).toMatchObject({
      slug: 'home',
      status: 'skipped',
      reason: 'NOT_MULTICOLOR',
      message: '仅多色图标支持单色转换',
    });
    const failed = body.items.find((item) => item.iconId === badgeBad.id)!;
    expect(failed).toMatchObject({
      slug: 'badge-bad',
      status: 'failed',
      reason: 'MONOCHROME_CONVERSION_FAILED',
    });
    expect(failed.message).toContain('单色转换失败');

    expect(iconDbRow(badgeOne.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      monochrome_stale: 0,
      version: 1,
    });
    expect(iconDbRow(badgeBad.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      version: 1,
    });
    expect(await getProjectRevision()).toBe(3);
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: home.id, first_slug: 'home' },
    ]);

    const missing = await postBatch('monochrome-preview', {
      selection: { mode: 'ids', ids: [badgeOne.id, 'missing-icon'] },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      error: { code: 'ICON_NOT_FOUND', details: { missingIds: ['missing-icon'] } },
    });

    const unauth = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/batch/monochrome-preview`,
      payload: { selection: { mode: 'ids', ids: [badgeOne.id] } },
    });
    expect(unauth.statusCode).toBe(401);

    setArchived();
    const archivedPreview = await postBatch('monochrome-preview', {
      selection: { mode: 'ids', ids: [badgeOne.id] },
    });
    expect(archivedPreview.statusCode).toBe(200);
    expect((archivedPreview.json() as BatchMonochromePreviewBody).convertible).toBe(1);
    expect(await getProjectRevision()).toBe(3);
  });

  it('confirms only successful monochrome conversions and skips failures without allocating codes', async () => {
    const home = await importIcon({ svg: SVG_HOME, slug: 'home' });
    const badgeOne = await importIcon({ svg: SVG_MULTI_1, slug: 'badge-one' });
    const badgeTwo = await importIcon({ svg: SVG_MULTI_2, slug: 'badge-two' });
    const badgeBad = await importIcon({ svg: SVG_MULTI_3, slug: 'badge-bad' });
    sqlite
      .prepare('UPDATE project_icons SET original_svg = ? WHERE id = ?')
      .run('not-an-svg', badgeBad.id);
    expect(await getProjectRevision()).toBe(4);

    const confirmed = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeOne.id, home.id, badgeBad.id] },
    });
    expect(confirmed.statusCode).toBe(200);
    const body = confirmed.json() as BatchMonochromeConfirmBody;
    expect(body).toMatchObject({ total: 3, confirmed: 1, skipped: 1, failed: 1 });
    expect(body.results).toHaveLength(3);
    const confirmedItem = body.results.find((item) => item.iconId === badgeOne.id)!;
    expect(confirmedItem).toMatchObject({
      slug: 'badge-one',
      status: 'confirmed',
      icon: {
        id: badgeOne.id,
        slug: 'badge-one',
        mode: 'font',
        unicode: 0xe002,
        monochromeStale: false,
        version: 2,
        updatedByName: '管理员',
      },
    });
    expect(confirmedItem.icon?.monochromeSvg).toContain('fill="currentColor"');
    expect(body.results.find((item) => item.iconId === home.id)).toMatchObject({
      status: 'skipped',
      reason: 'NOT_MULTICOLOR',
    });
    expect(body.results.find((item) => item.iconId === badgeBad.id)).toMatchObject({
      status: 'failed',
      reason: 'MONOCHROME_CONVERSION_FAILED',
    });
    expect(body.results.find((item) => item.iconId === badgeBad.id)?.message).toContain(
      '单色转换失败',
    );
    expect(await getProjectRevision()).toBe(5);
    expect(await getIcon(home.id)).toMatchObject({ version: 1, unicode: 0xe001 });
    expect(iconDbRow(badgeBad.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      monochrome_stale: 0,
      version: 1,
    });
    expect(iconDbRow(badgeTwo.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      version: 1,
    });
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: home.id, first_slug: 'home' },
      { codepoint: 0xe002, icon_id: badgeOne.id, first_slug: 'badge-one' },
    ]);

    const second = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeTwo.id] },
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as BatchMonochromeConfirmBody;
    expect(secondBody).toMatchObject({ total: 1, confirmed: 1, skipped: 0, failed: 0 });
    expect(secondBody.results[0]).toMatchObject({
      status: 'confirmed',
      icon: { id: badgeTwo.id, mode: 'font', unicode: 0xe003, version: 2 },
    });
    expect(await getProjectRevision()).toBe(6);

    const reconfirm = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeOne.id] },
    });
    expect(reconfirm.statusCode).toBe(200);
    expect((reconfirm.json() as BatchMonochromeConfirmBody).results[0]).toMatchObject({
      status: 'confirmed',
      icon: { id: badgeOne.id, mode: 'font', unicode: 0xe002, version: 3 },
    });
    expect(await getProjectRevision()).toBe(7);

    const missing = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeOne.id, 'missing-icon'] },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      error: { code: 'ICON_NOT_FOUND', details: { missingIds: ['missing-icon'] } },
    });
    const empty = await postBatch('monochrome-confirm', {
      selection: { mode: 'complement', filter: { q: '不存在' } },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    expect(await getProjectRevision()).toBe(7);

    const unauth = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/batch/monochrome-confirm`,
      payload: { selection: { mode: 'ids', ids: [badgeOne.id] } },
    });
    expect(unauth.statusCode).toBe(401);

    setArchived();
    const archived = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeOne.id] },
    });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
    expect(await getProjectRevision()).toBe(7);
  });

  it('rolls back batch monochrome confirmation when available unicode codes cannot cover all confirmed icons', async () => {
    const insert = sqlite.prepare(
      'INSERT INTO project_unicodes (project_id, codepoint, icon_id, first_slug, allocated_at) VALUES (?, ?, NULL, ?, ?)',
    );
    const seed = sqlite.transaction(() => {
      for (let code = 0xe001; code <= 0xf8fe; code += 1) {
        insert.run(projectId, code, 'seed', 1);
      }
    });
    seed();
    const badgeOne = await importIcon({ svg: SVG_MULTI_1, slug: 'badge-one' });
    const badgeTwo = await importIcon({ svg: SVG_MULTI_2, slug: 'badge-two' });
    expect(await getProjectRevision()).toBe(2);
    expect(unicodeRows()).toHaveLength(6398);

    const exhausted = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeOne.id, badgeTwo.id] },
    });
    expect(exhausted.statusCode).toBe(409);
    expect(exhausted.json()).toMatchObject({
      error: {
        code: 'UNICODE_EXHAUSTED',
        message: '可用 Unicode 编码不足：需要 2 个，仅剩 1 个',
        details: { requested: 2, available: 1, missing: 1, range: 'E001–F8FF' },
      },
    });
    expect(unicodeRows()).toHaveLength(6398);
    expect(await getProjectRevision()).toBe(2);
    for (const icon of [badgeOne, badgeTwo]) {
      expect(iconDbRow(icon.id)).toMatchObject({
        mode: 'svg-only',
        unicode: null,
        monochrome_svg: null,
        monochrome_stale: 0,
        version: 1,
      });
    }

    const one = await postBatch('monochrome-confirm', {
      selection: { mode: 'ids', ids: [badgeOne.id] },
    });
    expect(one.statusCode).toBe(200);
    expect((one.json() as BatchMonochromeConfirmBody).results[0]).toMatchObject({
      status: 'confirmed',
      icon: { id: badgeOne.id, mode: 'font', unicode: 0xf8ff, version: 2 },
    });
    expect(unicodeRows()).toHaveLength(6399);
    expect(iconDbRow(badgeTwo.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      version: 1,
    });
    expect(await getProjectRevision()).toBe(3);
  });

  it('exports selected draft svgs as a zip with adjusted or original files and notice', async () => {
    const groupA = await createGroup('导航');
    const home = await importIcon({
      svg: SVG_HOME,
      slug: 'home',
      displayName: '首页',
      groupId: groupA,
    });
    const badge = await importIcon({
      svg: SVG_MULTI_1,
      slug: 'badge',
      displayName: '徽标',
    });
    const search = await importIcon({
      svg: SVG_SEARCH,
      slug: 'search',
      displayName: '搜索',
      groupId: groupA,
    });
    const transform = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${home.id}/transform`,
      headers: { cookie: adminCookie },
      payload: {
        transform: {
          scale: 120,
          offsetX: 10,
          offsetY: 0,
          rotate: 90,
          flipH: false,
          flipV: false,
        },
        expectedVersion: 1,
      },
    });
    expect(transform.statusCode).toBe(200);
    expect(await getProjectRevision()).toBe(5);

    const adjusted = await exportSvgs({
      selection: { mode: 'ids', ids: [home.id, badge.id] },
    });
    expect(adjusted.statusCode).toBe(200);
    expect(adjusted.headers['content-type']).toContain('application/zip');
    expect(adjusted.headers['content-disposition']).toBe(
      'attachment; filename="batch-test-draft-svgs.zip"',
    );
    const adjustedZip = unzipSync(new Uint8Array(adjusted.rawPayload));
    expect(Object.keys(adjustedZip).sort()).toEqual(
      ['NOTICE.txt', 'svg/badge-draft.svg', 'svg/home-draft.svg'].sort(),
    );
    const adjustedHome = strFromU8(adjustedZip['svg/home-draft.svg']!);
    expect(adjustedHome).toContain('<g transform="matrix(');
    expect(adjustedHome).toContain('#FF0000');
    const adjustedBadge = strFromU8(adjustedZip['svg/badge-draft.svg']!);
    expect(adjustedBadge).toContain('#FF0000');
    expect(adjustedBadge).toContain('#0000FF');
    const adjustedNotice = strFromU8(adjustedZip['NOTICE.txt']!);
    expect(adjustedNotice).toContain('批量测试项目');
    expect(adjustedNotice).toContain('batch-test');
    expect(adjustedNotice).toContain('共享草稿');
    expect(adjustedNotice).toContain('调整后 SVG');
    expect(adjustedNotice).toContain('svg/home-draft.svg');
    expect(adjustedNotice).toContain('svg/badge-draft.svg');
    expect(adjustedNotice).toContain('粘贴源码');
    expect(adjustedNotice).toContain('团队自有');
    expect(adjustedNotice).not.toContain('search');
    expect(await getProjectRevision()).toBe(5);
    expect(await getIcon(home.id)).toMatchObject({ version: 2 });
    expect(await getIcon(badge.id)).toMatchObject({ version: 1 });

    const original = await exportSvgs({
      selection: { mode: 'ids', ids: [home.id, badge.id] },
      variant: 'original',
    });
    expect(original.statusCode).toBe(200);
    expect(original.headers['content-disposition']).toBe(
      'attachment; filename="batch-test-draft-original-svgs.zip"',
    );
    const originalZip = unzipSync(new Uint8Array(original.rawPayload));
    expect(Object.keys(originalZip).sort()).toEqual(
      ['NOTICE.txt', 'svg/badge-draft-original.svg', 'svg/home-draft-original.svg'].sort(),
    );
    const originalHome = strFromU8(originalZip['svg/home-draft-original.svg']!);
    expect(originalHome).toBe((await getIcon(home.id)).originalSvg);
    expect(originalHome).not.toContain('<g transform="matrix(');
    const originalBadge = strFromU8(originalZip['svg/badge-draft-original.svg']!);
    expect(originalBadge).toContain('#FF0000');
    expect(originalBadge).toContain('#0000FF');
    expect(strFromU8(originalZip['NOTICE.txt']!)).toContain('原始 SVG');
    expect(strFromU8(originalZip['NOTICE.txt']!)).toContain('共享草稿');

    const complement = await exportSvgs({
      selection: {
        mode: 'complement',
        filter: { groupId: groupA },
        excludeIds: [search.id],
      },
    });
    expect(complement.statusCode).toBe(200);
    const complementZip = unzipSync(new Uint8Array(complement.rawPayload));
    expect(Object.keys(complementZip).sort()).toEqual(['NOTICE.txt', 'svg/home-draft.svg'].sort());

    const byUnicode = await exportSvgs({
      selection: { mode: 'complement', filter: { q: 'U+E002' } },
      variant: 'original',
    });
    expect(byUnicode.statusCode).toBe(200);
    const byUnicodeZip = unzipSync(new Uint8Array(byUnicode.rawPayload));
    expect(Object.keys(byUnicodeZip).sort()).toEqual(
      ['NOTICE.txt', 'svg/search-draft-original.svg'].sort(),
    );
    expect(await getProjectRevision()).toBe(5);

    const invalidVariant = await exportSvgs({
      selection: { mode: 'ids', ids: [home.id] },
      variant: 'raw',
    });
    expect(invalidVariant.statusCode).toBe(400);
    expect(invalidVariant.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const empty = await exportSvgs({
      selection: {
        mode: 'complement',
        filter: { groupId: groupA },
        excludeIds: [home.id, search.id],
      },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const missing = await exportSvgs({
      selection: { mode: 'ids', ids: [home.id, 'missing-icon'] },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      error: { code: 'ICON_NOT_FOUND', details: { missingIds: ['missing-icon'] } },
    });

    const missingGroup = await exportSvgs({
      selection: { mode: 'complement', filter: { groupId: 'missing-group' } },
    });
    expect(missingGroup.statusCode).toBe(404);
    expect(missingGroup.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });

    const missingProject = await app.inject({
      method: 'POST',
      url: '/api/projects/missing-project/svg-export',
      headers: { cookie: adminCookie },
      payload: { selection: { mode: 'ids', ids: [home.id] } },
    });
    expect(missingProject.statusCode).toBe(404);
    expect(missingProject.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });

    const unauth = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/svg-export`,
      payload: { selection: { mode: 'ids', ids: [home.id] } },
    });
    expect(unauth.statusCode).toBe(401);

    setArchived();
    const archived = await exportSvgs({
      selection: { mode: 'ids', ids: [home.id] },
      variant: 'original',
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.headers['content-disposition']).toBe(
      'attachment; filename="batch-test-draft-original-svgs.zip"',
    );
    const archivedZip = unzipSync(new Uint8Array(archived.rawPayload));
    expect(Object.keys(archivedZip).sort()).toEqual(
      ['NOTICE.txt', 'svg/home-draft-original.svg'].sort(),
    );
    expect(await getProjectRevision()).toBe(5);
  });
});
