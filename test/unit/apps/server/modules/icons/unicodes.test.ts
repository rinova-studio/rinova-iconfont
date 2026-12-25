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
const SVG_D =
  '<svg viewBox="0 0 24 24"><path d="M6 6 L18 6 L18 18 L6 18 Z" fill="#0000FF"/></svg>';
const SVG_MULTI_1 =
  '<svg viewBox="0 0 24 24"><path d="M1 1 L8 1 L8 8 L1 8 Z" fill="#FF0000"/><path d="M12 12 L20 12 L20 20 L12 20 Z" fill="#0000FF"/></svg>';
const SVG_MULTI_2 =
  '<svg viewBox="0 0 24 24"><path d="M3 3 L9 9 L3 9 Z" fill="#00AA00"/><circle cx="16" cy="16" r="4" fill="#AA00AA"/></svg>';

interface IconBody {
  icon: {
    id: string;
    slug: string;
    displayName: string;
    mode: 'font' | 'svg-only';
    unicode: number | null;
    isMulticolor: boolean;
    originalSvg: string;
    version: number;
  };
}

interface PreviewBody {
  previewSvg: string;
  isMulticolor: boolean;
  monochromeStale: boolean;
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

async function commitBatch(items: Array<Record<string, unknown>>) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload: { items },
  });
}

async function previewMonochrome(iconId: string) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/${iconId}/monochrome-preview`,
    headers: { cookie: adminCookie },
  });
}

async function confirmMonochrome(iconId: string, expectedVersion: number) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/${iconId}/monochrome-confirm`,
    headers: { cookie: adminCookie },
    payload: { expectedVersion },
  });
}

async function setIconMode(iconId: string, mode: 'font' | 'svg-only', expectedVersion: number) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/icons/${iconId}/mode`,
    headers: { cookie: adminCookie },
    payload: { mode, expectedVersion },
  });
}

async function getProjectRevision(): Promise<number> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { cookie: adminCookie },
  });
  return (response.json() as { project: { draftRevision: number } }).project.draftRevision;
}

function unicodeRows(): Array<{ codepoint: number; icon_id: string | null; first_slug: string }> {
  return sqlite
    .prepare(
      'SELECT codepoint, icon_id, first_slug FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
    )
    .all(projectId) as Array<{ codepoint: number; icon_id: string | null; first_slug: string }>;
}

function iconRow(iconId: string): {
  mode: string;
  unicode: number | null;
  monochrome_svg: string | null;
  monochrome_stale: number;
  version: number;
  original_svg: string;
} {
  return sqlite
    .prepare(
      'SELECT mode, unicode, monochrome_svg, monochrome_stale, version, original_svg FROM project_icons WHERE id = ?',
    )
    .get(iconId) as {
    mode: string;
    unicode: number | null;
    monochrome_svg: string | null;
    monochrome_stale: number;
    version: number;
    original_svg: string;
  };
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-unicodes-'));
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
    payload: { name: 'Unicode 测试项目' },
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

describe('Unicode allocation and monochrome conversion', () => {
  it('allocates codes on demand, previews without side effects, and preserves codes across mode switches', async () => {
    const aResponse = await commitSingle({ svg: SVG_A, slug: 'a', displayName: '甲' });
    expect(aResponse.statusCode).toBe(201);
    const iconA = (aResponse.json() as IconBody).icon;
    expect(iconA).toMatchObject({ mode: 'font', unicode: 0xe001, isMulticolor: false });

    const bResponse = await commitSingle({ svg: SVG_B, slug: 'b', displayName: '乙' });
    expect(bResponse.statusCode).toBe(201);
    const iconB = (bResponse.json() as IconBody).icon;
    expect(iconB).toMatchObject({ mode: 'font', unicode: 0xe002 });

    const cResponse = await commitSingle({ svg: SVG_MULTI_1, slug: 'c', displayName: '丙' });
    expect(cResponse.statusCode).toBe(201);
    const iconC = (cResponse.json() as IconBody).icon;
    expect(iconC).toMatchObject({ mode: 'svg-only', unicode: null, isMulticolor: true });

    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: iconA.id, first_slug: 'a' },
      { codepoint: 0xe002, icon_id: iconB.id, first_slug: 'b' },
    ]);

    const revisionBeforePreview = await getProjectRevision();
    const preview = await previewMonochrome(iconC.id);
    expect(preview.statusCode).toBe(200);
    const previewBody = preview.json() as PreviewBody;
    expect(previewBody).toMatchObject({ isMulticolor: true, monochromeStale: false });
    expect(previewBody.previewSvg).toContain('fill="currentColor"');
    expect(previewBody.previewSvg).not.toContain('#FF0000');
    expect(previewBody.previewSvg).not.toContain('#0000FF');
    expect(iconRow(iconC.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      monochrome_stale: 0,
      version: 1,
    });
    expect(unicodeRows()).toHaveLength(2);
    expect(await getProjectRevision()).toBe(revisionBeforePreview);

    const staleConfirm = await confirmMonochrome(iconC.id, 9);
    expect(staleConfirm.statusCode).toBe(409);
    expect(staleConfirm.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        message: '图标已被其他成员修改，请刷新后重试',
        details: { current: expect.objectContaining({ id: iconC.id, version: 1 }) },
      },
    });
    expect(iconRow(iconC.id)).toMatchObject({ version: 1, unicode: null, monochrome_svg: null });

    const confirmed = await confirmMonochrome(iconC.id, 1);
    expect(confirmed.statusCode).toBe(200);
    expect((confirmed.json() as IconBody).icon).toMatchObject({
      id: iconC.id,
      mode: 'font',
      unicode: 0xe003,
      isMulticolor: true,
      version: 2,
    });
    expect(iconRow(iconC.id).monochrome_svg).toContain('fill="currentColor"');
    expect(iconRow(iconC.id)).toMatchObject({ monochrome_stale: 0, mode: 'font' });
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: iconA.id, first_slug: 'a' },
      { codepoint: 0xe002, icon_id: iconB.id, first_slug: 'b' },
      { codepoint: 0xe003, icon_id: iconC.id, first_slug: 'c' },
    ]);

    const toSvgOnly = await setIconMode(iconC.id, 'svg-only', 2);
    expect(toSvgOnly.statusCode).toBe(200);
    expect((toSvgOnly.json() as IconBody).icon).toMatchObject({
      mode: 'svg-only',
      unicode: 0xe003,
      version: 3,
    });
    expect(iconRow(iconC.id).monochrome_svg).toContain('fill="currentColor"');

    const backToFont = await setIconMode(iconC.id, 'font', 3);
    expect(backToFont.statusCode).toBe(200);
    expect((backToFont.json() as IconBody).icon).toMatchObject({
      mode: 'font',
      unicode: 0xe003,
      version: 4,
    });
    expect(unicodeRows()).toHaveLength(3);

    const sameMode = await setIconMode(iconC.id, 'font', 4);
    expect(sameMode.statusCode).toBe(200);
    expect((sameMode.json() as IconBody).icon).toMatchObject({ mode: 'font', unicode: 0xe003, version: 4 });

    const dResponse = await commitSingle({ svg: SVG_D, slug: 'd', displayName: '丁' });
    expect(dResponse.statusCode).toBe(201);
    expect((dResponse.json() as IconBody).icon).toMatchObject({ unicode: 0xe004, mode: 'font' });
    expect(unicodeRows().map((row) => row.codepoint)).toEqual([0xe001, 0xe002, 0xe003, 0xe004]);
  });

  it('allocates codes for batch imports only for font icons in input order', async () => {
    const response = await commitBatch([
      { svg: SVG_A, slug: 'a' },
      { svg: SVG_MULTI_1, slug: 'multi' },
      { svg: SVG_B, slug: 'b' },
    ]);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { icons: IconBody['icon'][] };
    expect(body.icons.map((icon) => [icon.slug, icon.mode, icon.unicode])).toEqual([
      ['a', 'font', 0xe001],
      ['multi', 'svg-only', null],
      ['b', 'font', 0xe002],
    ]);
    expect(unicodeRows().map((row) => [row.codepoint, row.first_slug])).toEqual([
      [0xe001, 'a'],
      [0xe002, 'b'],
    ]);
  });

  it('rejects invalid monochrome operations and preserves state on conversion failure', async () => {
    const singleResponse = await commitSingle({ svg: SVG_A, slug: 'a' });
    const single = (singleResponse.json() as IconBody).icon;

    const previewSingle = await previewMonochrome(single.id);
    expect(previewSingle.statusCode).toBe(400);
    expect(previewSingle.json()).toEqual({
      error: { code: 'ICON_NOT_MULTICOLOR', message: '仅多色图标支持单色转换' },
    });
    const confirmSingle = await confirmMonochrome(single.id, 1);
    expect(confirmSingle.statusCode).toBe(400);
    expect(confirmSingle.json()).toMatchObject({ error: { code: 'ICON_NOT_MULTICOLOR' } });

    const multiResponse = await commitSingle({ svg: SVG_MULTI_1, slug: 'multi' });
    const multi = (multiResponse.json() as IconBody).icon;
    const modeWithoutConversion = await setIconMode(multi.id, 'font', 1);
    expect(modeWithoutConversion.statusCode).toBe(400);
    expect(modeWithoutConversion.json()).toEqual({
      error: {
        code: 'MONOCHROME_CONFIRMATION_REQUIRED',
        message: '多色图标需先确认单色转换后才能用于字体',
      },
    });
    expect(iconRow(multi.id)).toMatchObject({ mode: 'svg-only', version: 1, monochrome_svg: null });

    sqlite.prepare('UPDATE project_icons SET original_svg = ? WHERE id = ?').run('<svg>', multi.id);
    const previewFailed = await previewMonochrome(multi.id);
    expect(previewFailed.statusCode).toBe(422);
    expect(previewFailed.json()).toMatchObject({
      error: { code: 'MONOCHROME_CONVERSION_FAILED' },
    });
    const confirmFailed = await confirmMonochrome(multi.id, 1);
    expect(confirmFailed.statusCode).toBe(422);
    expect(confirmFailed.json()).toMatchObject({
      error: { code: 'MONOCHROME_CONVERSION_FAILED' },
    });
    expect(iconRow(multi.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      monochrome_stale: 0,
      version: 1,
    });
    expect(unicodeRows().map((row) => row.codepoint)).toEqual([0xe001]);

    const secondResponse = await commitSingle({ svg: SVG_MULTI_2, slug: 'second' });
    const second = (secondResponse.json() as IconBody).icon;
    const firstConfirm = await confirmMonochrome(second.id, 1);
    expect(firstConfirm.statusCode).toBe(200);
    const savedMono = iconRow(second.id).monochrome_svg;
    expect(savedMono).toContain('fill="currentColor"');

    sqlite.prepare('UPDATE project_icons SET original_svg = ? WHERE id = ?').run('<svg>', second.id);
    const retryFailed = await confirmMonochrome(second.id, 2);
    expect(retryFailed.statusCode).toBe(422);
    expect(iconRow(second.id)).toMatchObject({
      mode: 'font',
      unicode: 0xe002,
      monochrome_svg: savedMono,
      monochrome_stale: 0,
      version: 2,
    });

    const staleMode = await setIconMode(second.id, 'svg-only', 1);
    expect(staleMode.statusCode).toBe(409);
    expect(staleMode.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        details: { current: expect.objectContaining({ id: second.id, version: 2 }) },
      },
    });
  });

  it('marks monochrome stale after replacing a multicolor original and reuses the code on reconfirmation', async () => {
    const firstResponse = await commitSingle({ svg: SVG_MULTI_1, slug: 'badge', displayName: '徽章' });
    const badge = (firstResponse.json() as IconBody).icon;
    const firstConfirm = await confirmMonochrome(badge.id, 1);
    expect(firstConfirm.statusCode).toBe(200);
    expect((firstConfirm.json() as IconBody).icon).toMatchObject({
      mode: 'font',
      unicode: 0xe001,
      version: 2,
    });
    const oldMono = iconRow(badge.id).monochrome_svg;
    expect(oldMono).not.toBeNull();

    const replacedResponse = await commitSingle({
      svg: SVG_MULTI_2,
      slug: 'badge',
      displayName: '新徽章',
      replaceExisting: true,
    });
    expect(replacedResponse.statusCode).toBe(201);
    expect((replacedResponse.json() as IconBody).icon).toMatchObject({
      id: badge.id,
      slug: 'badge',
      displayName: '新徽章',
      mode: 'svg-only',
      unicode: 0xe001,
      isMulticolor: true,
      version: 3,
    });
    expect(iconRow(badge.id)).toMatchObject({
      monochrome_svg: oldMono,
      monochrome_stale: 1,
      mode: 'svg-only',
      unicode: 0xe001,
    });

    const preview = await previewMonochrome(badge.id);
    expect(preview.statusCode).toBe(200);
    const previewBody = preview.json() as PreviewBody;
    expect(previewBody).toMatchObject({ isMulticolor: true, monochromeStale: true });
    expect(previewBody.previewSvg).not.toBe(oldMono);
    expect(previewBody.previewSvg).not.toContain('#00AA00');

    const blocked = await setIconMode(badge.id, 'font', 3);
    expect(blocked.statusCode).toBe(400);
    expect(blocked.json()).toMatchObject({ error: { code: 'MONOCHROME_CONFIRMATION_REQUIRED' } });

    const reconfirm = await confirmMonochrome(badge.id, 3);
    expect(reconfirm.statusCode).toBe(200);
    expect((reconfirm.json() as IconBody).icon).toMatchObject({
      mode: 'font',
      unicode: 0xe001,
      version: 4,
    });
    expect(iconRow(badge.id)).toMatchObject({
      monochrome_svg: previewBody.previewSvg,
      monochrome_stale: 0,
      mode: 'font',
      unicode: 0xe001,
    });
    expect(unicodeRows()).toEqual([
      { codepoint: 0xe001, icon_id: badge.id, first_slug: 'badge' },
    ]);

    const singleResponse = await commitSingle({ svg: SVG_A, slug: 'single' });
    const single = (singleResponse.json() as IconBody).icon;
    expect(single.unicode).toBe(0xe002);
    const replaceSingle = await commitSingle({
      svg: SVG_MULTI_1,
      slug: 'single',
      replaceExisting: true,
    });
    expect(replaceSingle.statusCode).toBe(201);
    expect((replaceSingle.json() as IconBody).icon).toMatchObject({
      mode: 'svg-only',
      unicode: 0xe002,
      isMulticolor: true,
      version: 2,
    });
    expect(iconRow(single.id)).toMatchObject({
      monochrome_svg: null,
      monochrome_stale: 0,
      unicode: 0xe002,
    });
    const confirmSingleIcon = await confirmMonochrome(single.id, 2);
    expect(confirmSingleIcon.statusCode).toBe(200);
    expect((confirmSingleIcon.json() as IconBody).icon).toMatchObject({
      mode: 'font',
      unicode: 0xe002,
      version: 3,
    });
    expect(unicodeRows()).toHaveLength(2);
  });

  it('resolves concurrent mode switches with the version optimistic lock', async () => {
    const response = await commitSingle({ svg: SVG_A, slug: 'a' });
    const icon = (response.json() as IconBody).icon;
    const [first, second] = await Promise.all([
      setIconMode(icon.id, 'svg-only', 1),
      setIconMode(icon.id, 'svg-only', 1),
    ]);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 409]);
    const conflict = first.statusCode === 409 ? first : second;
    expect(conflict.json()).toMatchObject({
      error: {
        code: 'ICON_CONFLICT',
        details: { current: expect.objectContaining({ id: icon.id, version: 2, mode: 'svg-only' }) },
      },
    });
    expect(iconRow(icon.id)).toMatchObject({ version: 2, mode: 'svg-only', unicode: 0xe001 });
  });

  it('reports Unicode exhaustion and still permits SVG-only imports and reusing existing codes', async () => {
    const insert = sqlite.prepare(
      'INSERT INTO project_unicodes (project_id, codepoint, icon_id, first_slug, allocated_at) VALUES (?, ?, NULL, ?, ?)',
    );
    const seed = sqlite.transaction(() => {
      for (let code = 0xe001; code <= 0xf8fe; code += 1) {
        insert.run(projectId, code, 'seed', 1);
      }
    });
    seed();
    expect(unicodeRows()).toHaveLength(6398);

    const aResponse = await commitSingle({ svg: SVG_A, slug: 'a' });
    expect(aResponse.statusCode).toBe(201);
    const iconA = (aResponse.json() as IconBody).icon;
    expect(iconA).toMatchObject({ unicode: 0xf8ff, mode: 'font' });
    expect(unicodeRows()).toHaveLength(6399);

    const bResponse = await commitSingle({ svg: SVG_B, slug: 'b' });
    expect(bResponse.statusCode).toBe(409);
    expect(bResponse.json()).toEqual({
      error: {
        code: 'UNICODE_EXHAUSTED',
        message: '可用 Unicode 编码不足：需要 1 个，仅剩 0 个',
        details: { requested: 1, available: 0, missing: 1, range: 'E001–F8FF' },
      },
    });
    expect(await getProjectRevision()).toBe(1);
    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/icons`,
      headers: { cookie: adminCookie },
    });
    expect((list.json() as { total: number }).total).toBe(1);

    const multiResponse = await commitSingle({ svg: SVG_MULTI_1, slug: 'multi' });
    expect(multiResponse.statusCode).toBe(201);
    const multi = (multiResponse.json() as IconBody).icon;
    expect(multi).toMatchObject({ mode: 'svg-only', unicode: null });
    expect(unicodeRows()).toHaveLength(6399);

    const confirmFailed = await confirmMonochrome(multi.id, 1);
    expect(confirmFailed.statusCode).toBe(409);
    expect(confirmFailed.json()).toMatchObject({
      error: { code: 'UNICODE_EXHAUSTED' },
    });
    expect(iconRow(multi.id)).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      monochrome_svg: null,
      monochrome_stale: 0,
      version: 1,
    });

    const toSvgOnly = await setIconMode(iconA.id, 'svg-only', 1);
    expect(toSvgOnly.statusCode).toBe(200);
    expect((toSvgOnly.json() as IconBody).icon).toMatchObject({
      mode: 'svg-only',
      unicode: 0xf8ff,
      version: 2,
    });
    const backToFont = await setIconMode(iconA.id, 'font', 2);
    expect(backToFont.statusCode).toBe(200);
    expect((backToFont.json() as IconBody).icon).toMatchObject({
      mode: 'font',
      unicode: 0xf8ff,
      version: 3,
    });
    expect(unicodeRows()).toHaveLength(6399);
  });
});
