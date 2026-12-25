import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

const SVG_A =
  '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/></svg>';
const SVG_B =
  '<svg viewBox="0 0 24 24"><path d="M4 4 L14 4 L14 14 L4 14 Z" fill="#00AA00"/></svg>';
const SVG_C =
  '<svg viewBox="0 0 24 24"><path d="M6 6 L18 6 L18 18 L6 18 Z" fill="#0000FF"/></svg>';
const SVG_MULTI_1 =
  '<svg viewBox="0 0 24 24"><path d="M1 1 L8 1 L8 8 L1 8 Z" fill="#FF0000"/><path d="M12 12 L20 12 L20 20 L12 20 Z" fill="#0000FF"/></svg>';
const SVG_MULTI_2 =
  '<svg viewBox="0 0 24 24"><path d="M2 3 L9 3 L9 9 L2 9 Z" fill="#00AA00"/><path d="M11 13 L21 13 L21 21 L11 21 Z" fill="#AA00AA"/></svg>';

const DEFAULT_TRANSFORM = {
  scale: 100,
  offsetX: 0,
  offsetY: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
};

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
    transform: typeof DEFAULT_TRANSFORM;
    sourceMeta: { kind: string; sourceName: string; license: string };
    version: number;
    updatedByName: string | null;
    updatedAt: number;
    createdAt: number;
  };
}

interface ProjectBody {
  project: {
    id: string;
    draftRevision: number;
    updatedAt: number;
  };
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

async function patchIcon(iconId: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'PATCH',
    url: `/api/projects/${projectId}/icons/${iconId}`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function deleteIcon(iconId: string, expectedVersion: number | string) {
  return app.inject({
    method: 'DELETE',
    url: `/api/projects/${projectId}/icons/${iconId}?expectedVersion=${expectedVersion}`,
    headers: { cookie: adminCookie },
  });
}

async function replaceIcon(iconId: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/${iconId}/replace`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function saveTransform(iconId: string, transform: Record<string, unknown>, expectedVersion: number) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/${iconId}/transform`,
    headers: { cookie: adminCookie },
    payload: { transform, expectedVersion },
  });
}

async function resetTransform(iconId: string, expectedVersion: number) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/${iconId}/transform/reset`,
    headers: { cookie: adminCookie },
    payload: { expectedVersion },
  });
}

async function getProjectRevision(): Promise<number> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { cookie: adminCookie },
  });
  return (response.json() as ProjectBody).project.draftRevision;
}

function slugHistoryRows(slug?: string) {
  const sql =
    'SELECT slug, last_unicode, last_mode, last_svg, fate, renamed_to_slug, recorded_by_name FROM project_slug_history WHERE project_id = ?' +
    (slug ? ' AND slug = ?' : '') +
    ' ORDER BY recorded_at, id';
  return (
    slug
      ? sqlite.prepare(sql).all(projectId, slug)
      : sqlite.prepare(sql).all(projectId)
  ) as Array<{
    slug: string;
    last_unicode: number | null;
    last_mode: string;
    last_svg: string;
    fate: string;
    renamed_to_slug: string | null;
    recorded_by_name: string;
  }>;
}

function unicodeRows() {
  return sqlite
    .prepare(
      'SELECT codepoint, icon_id, first_slug FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
    )
    .all(projectId) as Array<{ codepoint: number; icon_id: string | null; first_slug: string }>;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-maintenance-'));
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
    payload: { name: '单图维护测试项目' },
  });
  projectId = (project.json() as ProjectBody).project.id;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('single icon maintenance', () => {
  it('edits metadata, groups and slug with history reuse confirmation', async () => {
    const groupResponse = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '导航' },
    });
    expect(groupResponse.statusCode).toBe(201);
    const groupId = (groupResponse.json() as { group: { id: string } }).group.id;
    expect(await getProjectRevision()).toBe(1);

    const home = await importIcon({
      svg: SVG_A,
      slug: 'home',
      displayName: '首页',
      keywords: ['首页'],
    });
    expect(home).toMatchObject({
      slug: 'home',
      displayName: '首页',
      keywords: ['首页'],
      groupId: null,
      unicode: 0xe001,
      version: 1,
    });

    const edited = await patchIcon(home.id, {
      displayName: ' 首页图标 ',
      keywords: ['首页', '导航', '首页'],
      groupId,
      expectedVersion: 1,
    });
    expect(edited.statusCode).toBe(200);
    expect((edited.json() as IconBody).icon).toMatchObject({
      id: home.id,
      slug: 'home',
      displayName: '首页图标',
      keywords: ['首页', '导航'],
      groupId,
      unicode: 0xe001,
      version: 2,
      updatedByName: '管理员',
    });
    expect(await getProjectRevision()).toBe(3);

    const cleared = await patchIcon(home.id, {
      displayName: '',
      keywords: [],
      groupId: '',
      expectedVersion: 2,
    });
    expect(cleared.statusCode).toBe(200);
    expect((cleared.json() as IconBody).icon).toMatchObject({
      displayName: '',
      keywords: [],
      groupId: null,
      version: 3,
    });
    expect(await getProjectRevision()).toBe(4);

    const renamed = await patchIcon(home.id, { slug: 'home-new', expectedVersion: 3 });
    expect(renamed.statusCode).toBe(200);
    expect((renamed.json() as IconBody).icon).toMatchObject({
      id: home.id,
      slug: 'home-new',
      unicode: 0xe001,
      version: 4,
    });
    expect(slugHistoryRows('home')).toEqual([
      expect.objectContaining({
        slug: 'home',
        last_unicode: 0xe001,
        last_mode: 'font',
        fate: 'renamed',
        renamed_to_slug: 'home-new',
        recorded_by_name: '管理员',
      }),
    ]);
    expect(slugHistoryRows('home')[0]!.last_svg).toContain('#FF0000');
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: home.id, first_slug: 'home' },
    ]);
    expect(await getProjectRevision()).toBe(5);

    const box = await importIcon({ svg: SVG_B, slug: 'box' });
    const conflict = await patchIcon(box.id, { slug: 'home-new', expectedVersion: 1 });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ error: { code: 'ICON_SLUG_CONFLICT' } });
    expect(await getIcon(box.id)).toMatchObject({ slug: 'box', version: 1 });

    const historyRequired = await patchIcon(box.id, { slug: 'home', expectedVersion: 1 });
    expect(historyRequired.statusCode).toBe(409);
    expect(historyRequired.json()).toMatchObject({
      error: {
        code: 'SLUG_HISTORY_CONFIRMATION_REQUIRED',
        details: {
          history: {
            slug: 'home',
            fate: 'renamed',
            renamedToSlug: 'home-new',
            lastUnicode: 0xe001,
          },
        },
      },
    });
    const confirmReuse = await patchIcon(box.id, {
      slug: 'home',
      confirmHistoryReuse: true,
      expectedVersion: 1,
    });
    expect(confirmReuse.statusCode).toBe(200);
    expect((confirmReuse.json() as IconBody).icon).toMatchObject({
      id: box.id,
      slug: 'home',
      unicode: 0xe002,
      version: 2,
    });
    expect(slugHistoryRows('box')[0]).toMatchObject({
      fate: 'renamed',
      renamed_to_slug: 'home',
    });
    expect(await getIcon(home.id)).toMatchObject({ slug: 'home-new', unicode: 0xe001 });

    const missingGroup = await patchIcon(home.id, {
      groupId: 'missing-group',
      expectedVersion: 4,
    });
    expect(missingGroup.statusCode).toBe(404);
    expect(missingGroup.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });

    const emptyPatch = await patchIcon(home.id, { expectedVersion: 4 });
    expect(emptyPatch.statusCode).toBe(400);
    expect(emptyPatch.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const stale = await patchIcon(home.id, { displayName: '过期', expectedVersion: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        details: { current: expect.objectContaining({ id: home.id, version: 4 }) },
      },
    });

    const noOp = await patchIcon(home.id, { displayName: '', expectedVersion: 4 });
    expect(noOp.statusCode).toBe(200);
    expect((noOp.json() as IconBody).icon.version).toBe(4);
    expect(await getProjectRevision()).toBe(7);
  });

  it('deletes an icon while keeping its unicode occupied and recording history', async () => {
    const a = await importIcon({ svg: SVG_A, slug: 'a' });
    const b = await importIcon({ svg: SVG_B, slug: 'b' });

    const stale = await deleteIcon(a.id, 9);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        details: { current: expect.objectContaining({ id: a.id, version: 1 }) },
      },
    });

    const removed = await deleteIcon(a.id, 1);
    expect(removed.statusCode).toBe(204);
    expect(removed.body).toBe('');

    const missing = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${a.id}`,
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'ICON_NOT_FOUND' } });

    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: null, first_slug: 'a' },
      { codepoint: 0xe002, icon_id: b.id, first_slug: 'b' },
    ]);
    expect(slugHistoryRows('a')).toEqual([
      expect.objectContaining({
        slug: 'a',
        last_unicode: 0xe001,
        last_mode: 'font',
        fate: 'deleted',
        renamed_to_slug: null,
        recorded_by_name: '管理员',
      }),
    ]);
    expect(await getProjectRevision()).toBe(3);

    const reusedWithoutConfirm = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/imports/commit`,
      headers: { cookie: adminCookie },
      payload: { svg: SVG_C, slug: 'a', displayName: '新甲' },
    });
    expect(reusedWithoutConfirm.statusCode).toBe(409);
    expect(reusedWithoutConfirm.json()).toMatchObject({
      error: {
        code: 'SLUG_HISTORY_CONFIRMATION_REQUIRED',
        details: { history: { slug: 'a', fate: 'deleted', lastUnicode: 0xe001 } },
      },
    });

    const reused = await importIcon({
      svg: SVG_C,
      slug: 'a',
      displayName: '新甲',
      confirmHistoryReuse: true,
    });
    expect(reused.id).not.toBe(a.id);
    expect(reused).toMatchObject({ slug: 'a', unicode: 0xe003, version: 1 });
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: null, first_slug: 'a' },
      { codepoint: 0xe002, icon_id: b.id, first_slug: 'b' },
      { codepoint: 0xe003, icon_id: reused.id, first_slug: 'a' },
    ]);
  });

  it('replaces the original svg while preserving identifier and unicode', async () => {
    const home = await importIcon({ svg: SVG_A, slug: 'home', displayName: '首页' });
    const transformResponse = await saveTransform(
      home.id,
      { ...DEFAULT_TRANSFORM, scale: 130, rotate: 90 },
      1,
    );
    expect(transformResponse.statusCode).toBe(200);

    const stale = await replaceIcon(home.id, { svg: SVG_B, expectedVersion: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        details: { current: expect.objectContaining({ id: home.id, version: 2 }) },
      },
    });

    const unsafe = await replaceIcon(home.id, {
      svg: '<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>',
      expectedVersion: 2,
    });
    expect(unsafe.statusCode).toBe(400);
    expect(unsafe.json()).toMatchObject({ error: { code: 'UNSAFE_SVG_CONTENT' } });
    expect(await getIcon(home.id)).toMatchObject({ version: 2 });

    const replaced = await replaceIcon(home.id, {
      svg: SVG_B,
      fileName: 'new-home.svg',
      expectedVersion: 2,
    });
    expect(replaced.statusCode).toBe(200);
    const replacedIcon = (replaced.json() as IconBody).icon;
    expect(replacedIcon).toMatchObject({
      id: home.id,
      slug: 'home',
      displayName: '首页',
      mode: 'font',
      unicode: 0xe001,
      isMulticolor: false,
      monochromeSvg: null,
      monochromeStale: false,
      transform: DEFAULT_TRANSFORM,
      sourceMeta: { kind: 'local_file', sourceName: 'new-home.svg' },
      version: 3,
      updatedByName: '管理员',
    });
    expect(replacedIcon.originalSvg).toContain('#00AA00');
    expect(replacedIcon.originalSvg).not.toContain('#FF0000');
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: home.id, first_slug: 'home' },
    ]);

    const multi = await importIcon({ svg: SVG_MULTI_1, slug: 'multi' });
    expect(multi).toMatchObject({ mode: 'svg-only', unicode: null });
    const confirm = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${multi.id}/monochrome-confirm`,
      headers: { cookie: adminCookie },
      payload: { expectedVersion: 1 },
    });
    expect(confirm.statusCode).toBe(200);
    const confirmed = (confirm.json() as IconBody).icon;
    expect(confirmed).toMatchObject({ mode: 'font', unicode: 0xe002, version: 2 });
    expect(confirmed.monochromeSvg).toContain('fill="currentColor"');

    const replacedMulti = await replaceIcon(multi.id, {
      svg: SVG_MULTI_2,
      expectedVersion: 2,
    });
    expect(replacedMulti.statusCode).toBe(200);
    expect((replacedMulti.json() as IconBody).icon).toMatchObject({
      id: multi.id,
      slug: 'multi',
      mode: 'svg-only',
      unicode: 0xe002,
      isMulticolor: true,
      monochromeSvg: confirmed.monochromeSvg,
      monochromeStale: true,
      transform: DEFAULT_TRANSFORM,
      version: 3,
    });

    const singleAgain = await replaceIcon(multi.id, {
      svg: SVG_C,
      expectedVersion: 3,
    });
    expect(singleAgain.statusCode).toBe(200);
    expect((singleAgain.json() as IconBody).icon).toMatchObject({
      id: multi.id,
      slug: 'multi',
      mode: 'svg-only',
      unicode: 0xe002,
      isMulticolor: false,
      monochromeSvg: null,
      monochromeStale: false,
      version: 4,
    });
  });

  it('saves and resets optical transforms without altering original or monochrome svg', async () => {
    const multi = await importIcon({ svg: SVG_MULTI_1, slug: 'multi' });
    const confirm = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${multi.id}/monochrome-confirm`,
      headers: { cookie: adminCookie },
      payload: { expectedVersion: 1 },
    });
    const confirmed = (confirm.json() as IconBody).icon;
    expect(confirmed.monochromeSvg).not.toBeNull();

    const nextTransform = {
      scale: 125,
      offsetX: 5,
      offsetY: -3,
      rotate: 180,
      flipH: true,
      flipV: false,
    };
    const saved = await saveTransform(multi.id, nextTransform, 2);
    expect(saved.statusCode).toBe(200);
    expect((saved.json() as IconBody).icon).toMatchObject({
      id: multi.id,
      transform: nextTransform,
      unicode: confirmed.unicode,
      version: 3,
      updatedByName: '管理员',
    });
    const afterSave = await getIcon(multi.id);
    expect(afterSave.originalSvg).toBe(confirmed.originalSvg);
    expect(afterSave.monochromeSvg).toBe(confirmed.monochromeSvg);
    expect(afterSave.transform).toEqual(nextTransform);

    for (const invalidTransform of [
      { ...nextTransform, scale: 150 },
      { ...nextTransform, rotate: 45 },
      { ...nextTransform, offsetX: '10' },
    ]) {
      const invalid = await saveTransform(multi.id, invalidTransform as unknown as Record<string, unknown>, 3);
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    }
    expect(await getProjectRevision()).toBe(3);

    const stale = await saveTransform(multi.id, nextTransform, 2);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        details: { current: expect.objectContaining({ id: multi.id, version: 3 }) },
      },
    });

    const reset = await resetTransform(multi.id, 3);
    expect(reset.statusCode).toBe(200);
    expect((reset.json() as IconBody).icon).toMatchObject({
      transform: DEFAULT_TRANSFORM,
      unicode: confirmed.unicode,
      version: 4,
    });
    const afterReset = await getIcon(multi.id);
    expect(afterReset.originalSvg).toBe(confirmed.originalSvg);
    expect(afterReset.monochromeSvg).toBe(confirmed.monochromeSvg);
    expect(afterReset.transform).toEqual(DEFAULT_TRANSFORM);
    expect(await getProjectRevision()).toBe(4);

    const staleReset = await resetTransform(multi.id, 3);
    expect(staleReset.statusCode).toBe(409);
    expect(staleReset.json()).toMatchObject({ error: { code: 'ICON_CONFLICT' } });
  });

  it('downloads adjusted and original svg for a single icon', async () => {
    const multi = await importIcon({ svg: SVG_MULTI_1, slug: 'home' });
    const saved = await saveTransform(
      multi.id,
      { scale: 120, offsetX: 10, offsetY: 0, rotate: 90, flipH: false, flipV: false },
      1,
    );
    expect(saved.statusCode).toBe(200);

    const adjusted = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${multi.id}/svg`,
      headers: { cookie: adminCookie },
    });
    expect(adjusted.statusCode).toBe(200);
    expect(adjusted.headers['content-type']).toContain('image/svg+xml');
    expect(adjusted.headers['content-disposition']).toBe('attachment; filename="home-draft.svg"');
    expect(adjusted.body).toContain('<g transform="matrix(');
    expect(adjusted.body).toContain('#FF0000');
    expect(adjusted.body).toContain('#0000FF');
    expect(adjusted.body).not.toBe(multi.originalSvg);

    const adjustedExplicit = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${multi.id}/svg?variant=adjusted`,
      headers: { cookie: adminCookie },
    });
    expect(adjustedExplicit.statusCode).toBe(200);
    expect(adjustedExplicit.body).toBe(adjusted.body);

    const original = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${multi.id}/svg?variant=original`,
      headers: { cookie: adminCookie },
    });
    expect(original.statusCode).toBe(200);
    expect(original.headers['content-type']).toContain('image/svg+xml');
    expect(original.headers['content-disposition']).toBe(
      'attachment; filename="home-draft-original.svg"',
    );
    expect(original.body).toBe((await getIcon(multi.id)).originalSvg);
    expect(original.body).not.toContain('<g transform="matrix(');

    const invalid = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${multi.id}/svg?variant=raw`,
      headers: { cookie: adminCookie },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const unauth = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${multi.id}/svg`,
    });
    expect(unauth.statusCode).toBe(401);

    const missing = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/missing-icon/svg`,
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'ICON_NOT_FOUND' } });

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const archivedDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons/${multi.id}/svg`,
      headers: { cookie: adminCookie },
    });
    expect(archivedDownload.statusCode).toBe(200);
    expect(archivedDownload.body).toBe(adjusted.body);

    const archivedEdit = await patchIcon(multi.id, { displayName: '归档后', expectedVersion: 2 });
    expect(archivedEdit.statusCode).toBe(403);
    expect(archivedEdit.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
    const archivedReplace = await replaceIcon(multi.id, { svg: SVG_B, expectedVersion: 2 });
    expect(archivedReplace.statusCode).toBe(403);
    const archivedTransform = await saveTransform(multi.id, DEFAULT_TRANSFORM, 2);
    expect(archivedTransform.statusCode).toBe(403);
    const archivedReset = await resetTransform(multi.id, 2);
    expect(archivedReset.statusCode).toBe(403);
    const archivedDelete = await deleteIcon(multi.id, 2);
    expect(archivedDelete.statusCode).toBe(403);
  });

  it('searches icons by unicode in multiple formats alongside text', async () => {
    const a = await importIcon({
      svg: SVG_A,
      slug: 'a',
      displayName: '甲',
      keywords: ['首页'],
    });
    const b = await importIcon({ svg: SVG_B, slug: 'b', displayName: '乙' });
    const c = await importIcon({ svg: SVG_MULTI_1, slug: 'c', displayName: '丙', keywords: ['多色'] });
    expect(a.unicode).toBe(0xe001);
    expect(b.unicode).toBe(0xe002);
    expect(c.unicode).toBeNull();

    for (const q of [
      'E001',
      'e001',
      'U+E001',
      '0xE001',
      '\\e001',
      '\\uE001',
      '&#xE001;',
      '57345',
    ]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/icons?q=${encodeURIComponent(q)}`,
        headers: { cookie: adminCookie },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json() as { icons: IconBody['icon'][]; total: number };
      expect(body.total).toBe(1);
      expect(body.icons[0]).toMatchObject({ id: a.id, unicode: 0xe001 });
    }

    const bySecond = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=${encodeURIComponent('U+E002')}`,
      headers: { cookie: adminCookie },
    });
    expect((bySecond.json() as { icons: IconBody['icon'][] }).icons.map((icon) => icon.id)).toEqual([
      b.id,
    ]);

    const none = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons?q=F8FF`,
      headers: { cookie: adminCookie },
    });
    expect((none.json() as { total: number }).total).toBe(0);

    for (const [q, expectedId] of [
      ['乙', b.id],
      ['首页', a.id],
      ['多色', c.id],
    ] as const) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/icons?q=${encodeURIComponent(q)}`,
        headers: { cookie: adminCookie },
      });
      const body = response.json() as { icons: IconBody['icon'][]; total: number };
      expect(body.total).toBe(1);
      expect(body.icons[0]?.id).toBe(expectedId);
    }
  });
});
