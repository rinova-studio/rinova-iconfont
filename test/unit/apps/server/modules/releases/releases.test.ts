import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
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
const SVG_BADGE =
  '<svg viewBox="0 0 24 24"><path d="M1 1 L8 1 L8 8 L1 8 Z" fill="#FF0000"/><path d="M12 12 L20 12 L20 20 L12 20 Z" fill="#0000FF"/></svg>';
const SVG_OTHER =
  '<svg viewBox="0 0 24 24"><path d="M4 4 L14 4 L14 14 L4 14 Z" fill="#00AA00"/></svg>';
const SVG_REPLACEMENT =
  '<svg viewBox="0 0 24 24"><path d="M6 6 L18 6 L18 18 L6 18 Z" fill="#0000FF"/></svg>';

interface IconBody {
  icon: {
    id: string;
    slug: string;
    mode: 'font' | 'svg-only';
    unicode: number | null;
    version: number;
    originalSvg: string;
  };
}

interface ReleaseSummaryBody {
  id: string;
  projectId: string;
  version: string;
  seqNo: number;
  notes: string;
  publisherName: string;
  publishedAt: number;
  iconCount: number;
  fontIconCount: number;
  svgOnlyCount: number;
  zipFileName: string;
  zipSha256: string;
  zipSize: number;
  fontFormats: string[];
}

interface ReleaseDetailBody extends ReleaseSummaryBody {
  changes: Array<{
    category: string;
    slug: string;
    oldClassName: string | null;
    className: string | null;
    modifiedByName: string | null;
    modifiedAt: number | null;
  }>;
  configChanges: Array<{ category: string; field: string; modifiedByName: string | null }>;
  breakingChanges: Array<{ type: string; slug: string | null; reason: string }>;
}

interface ReleaseDetailResponseBody {
  release: ReleaseDetailBody;
  icons: Array<{
    id: string;
    releaseId: string;
    draftIconId: string;
    slug: string;
    mode: string;
    unicode: number | null;
    unicodeLabel: string | null;
    className: string | null;
    originalSvg: string;
    transform: Record<string, unknown>;
    sourceMeta: { kind: string; sourceName: string; license: string };
  }>;
  iconsTotal: number;
  iconsPage: number;
  iconsPageSize: number;
  iconsTotalPages: number;
}

interface PreviewBody {
  draftRevision: number;
  recommendedVersion: { version: string; source: string; conflict: boolean };
  latestRelease: ReleaseSummaryBody | null;
  diff: {
    isFirstRelease: boolean;
    hasChanges: boolean;
    hasBreakingChanges: boolean;
    changes: Array<{ category: string; slug: string }>;
    configChanges: Array<{ field: string }>;
    breakingChanges: Array<{ type: string; slug: string | null }>;
    counts: Record<string, number>;
    iconStats: { draftIconCount: number; draftFontCount: number; draftSvgOnlyCount: number };
  };
}

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let projectId: string;
let projectSlug: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function createProject(payload: Record<string, unknown> = {}): Promise<{ id: string; slug: string }> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name: '发布测试项目', slug: 'release-test', ...payload },
  });
  expect(response.statusCode).toBe(201);
  const project = response.json().project as { id: string; slug: string };
  return project;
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

async function preview(targetProjectId = projectId): Promise<PreviewBody> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${targetProjectId}/releases/preview`,
    headers: { cookie: adminCookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as PreviewBody;
}

async function publish(payload: Record<string, unknown>, targetProjectId = projectId) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${targetProjectId}/releases`,
    headers: { cookie: adminCookie },
    payload,
  });
}

async function getProject(targetProjectId = projectId) {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${targetProjectId}`,
    headers: { cookie: adminCookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json().project as {
    id: string;
    slug: string;
    draftRevision: number;
    releaseCount: number;
    latestReleaseId: string | null;
    isPublishing: boolean;
    status: string;
    draftStatus: string;
  };
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-releases-'));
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
  mkdirSync(path.join(dataDir, 'storage', 'releases'), { recursive: true });
  mkdirSync(path.join(dataDir, 'tmp'), { recursive: true });
  const project = await createProject();
  projectId = project.id;
  projectSlug = project.slug;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('release publishing and history', () => {
  it('previews and publishes a first release with bundled ZIP and immutable detail', async () => {
    const home = await importIcon({ svg: SVG_HOME, slug: 'home', displayName: '首页', keywords: ['主页'] });
    await importIcon({ svg: SVG_BADGE, slug: 'badge', displayName: '徽标' });
    const transform = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${home.id}/transform`,
      headers: { cookie: adminCookie },
      payload: {
        transform: { scale: 120, offsetX: 0, offsetY: 0, rotate: 90, flipH: false, flipV: false },
        expectedVersion: 1,
      },
    });
    expect(transform.statusCode).toBe(200);

    const before = await preview();
    expect(before.recommendedVersion).toMatchObject({ version: 'v1', source: 'first_release', conflict: false });
    expect(before.latestRelease).toBeNull();
    expect(before.diff).toMatchObject({ isFirstRelease: true, hasChanges: true, hasBreakingChanges: false });
    expect(before.diff.iconStats).toMatchObject({ draftIconCount: 2, draftFontCount: 1, draftSvgOnlyCount: 1 });
    expect(before.diff.changes.map((change) => change.slug).sort()).toEqual(['badge', 'home']);
    expect(before.draftRevision).toBe(3);

    const empty = await publish({ expectedDraftRevision: before.draftRevision, version: 'v1' });
    expect(empty.statusCode).toBe(201);

    const projectAfter = await getProject();
    expect(projectAfter).toMatchObject({
      releaseCount: 1,
      latestReleaseId: empty.json().release.id,
      isPublishing: false,
      draftRevision: 3,
      draftStatus: 'synced',
    });

    const release = empty.json().release as ReleaseDetailBody;
    expect(release).toMatchObject({
      version: 'v1',
      seqNo: 1,
      notes: '',
      publisherName: '管理员',
      iconCount: 2,
      fontIconCount: 1,
      svgOnlyCount: 1,
      zipFileName: `${projectSlug}-v1.zip`,
      fontFormats: ['woff2', 'woff', 'ttf'],
    });
    expect(release.zipSize).toBeGreaterThan(0);
    expect(release.zipSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(release.changes.filter((item) => item.category === 'added')).toHaveLength(2);
    expect(release.breakingChanges).toEqual([]);

    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases`,
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { releases: ReleaseSummaryBody[] }).releases).toHaveLength(1);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${release.id}`,
      headers: { cookie: adminCookie },
    });
    expect(detail.statusCode).toBe(200);
    const detailBody = detail.json() as ReleaseDetailResponseBody;
    expect(detailBody).toMatchObject({ iconsTotal: 2, iconsPage: 1, iconsPageSize: 24, iconsTotalPages: 1 });
    expect(detailBody.icons.find((icon) => icon.slug === 'home')).toMatchObject({
      mode: 'font',
      unicode: 0xe001,
      unicodeLabel: 'U+E001',
      className: 'icon-home',
      transform: { scale: 120, rotate: 90 },
    });
    expect(detailBody.icons.find((icon) => icon.slug === 'badge')).toMatchObject({
      mode: 'svg-only',
      unicode: null,
      className: null,
    });

    const searchByText = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${release.id}?q=${encodeURIComponent('首页')}`,
      headers: { cookie: adminCookie },
    });
    expect((searchByText.json() as ReleaseDetailResponseBody).iconsTotal).toBe(1);
    expect((searchByText.json() as ReleaseDetailResponseBody).icons[0]?.slug).toBe('home');

    const searchByUnicode = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${release.id}?q=U%2BE001`,
      headers: { cookie: adminCookie },
    });
    expect((searchByUnicode.json() as ReleaseDetailResponseBody).iconsTotal).toBe(1);

    const paged = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${release.id}?page=2&pageSize=1`,
      headers: { cookie: adminCookie },
    });
    expect(paged.json()).toMatchObject({
      iconsTotal: 2,
      iconsPage: 2,
      iconsPageSize: 1,
      iconsTotalPages: 2,
      icons: [{ slug: 'home' }],
    });

    const download = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${release.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toContain('application/zip');
    expect(download.headers['content-disposition']).toBe(
      `attachment; filename="${projectSlug}-v1.zip"`,
    );
    expect(download.headers['x-content-sha256']).toBe(release.zipSha256);
    const zip = unzipSync(new Uint8Array(download.rawPayload));
    const keys = Object.keys(zip);
    expect(keys).toEqual(
      expect.arrayContaining([
        'manifest.json',
        'demo.html',
        'THIRD_PARTY_LICENSES.txt',
        'iconfont.css',
        'svg/home.svg',
        'svg/badge.svg',
      ]),
    );
    expect(keys.some((key) => key.endsWith('.woff2'))).toBe(true);
    expect(keys.some((key) => key.endsWith('.ttf'))).toBe(true);
    const manifest = JSON.parse(strFromU8(zip['manifest.json']!)) as {
      version: string;
      icons: Array<{ slug: string; className: string | null; unicode: number | null }>;
    };
    expect(manifest.version).toBe('v1');
    expect(manifest.icons.find((icon) => icon.slug === 'home')).toMatchObject({
      className: 'icon-home',
      unicode: 0xe001,
    });
    expect(manifest.icons.find((icon) => icon.slug === 'badge')).toMatchObject({
      className: null,
      unicode: null,
    });

    const unchanged = await preview();
    expect(unchanged.diff.hasChanges).toBe(false);
    const noChanges = await publish({ expectedDraftRevision: unchanged.draftRevision, version: 'v2' });
    expect(noChanges.statusCode).toBe(409);
    expect(noChanges.json()).toMatchObject({ error: { code: 'NO_RELEASE_CHANGES' } });

    const drift = await publish({ expectedDraftRevision: 1, version: 'v2' });
    expect(drift.statusCode).toBe(409);
    expect(drift.json()).toMatchObject({
      error: { code: 'DRAFT_CHANGED', details: { currentDraftRevision: 3 } },
    });

    const duplicate = await publish({ expectedDraftRevision: 3, version: 'v1' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: 'VERSION_ALREADY_EXISTS' } });

    const invalidVersion = await publish({ expectedDraftRevision: 3, version: '/bad' });
    expect(invalidVersion.statusCode).toBe(400);
    expect(invalidVersion.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('requires breaking confirmations, tracks deletions and increments version numbers', async () => {
    const home = await importIcon({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    const other = await importIcon({ svg: SVG_OTHER, slug: 'other', displayName: '其他' });
    const first = await publish({ expectedDraftRevision: (await preview()).draftRevision, version: 'v1' });
    expect(first.statusCode).toBe(201);
    expect((await getProject()).draftStatus).toBe('synced');

    const modeChange = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/icons/${home.id}`,
      headers: { cookie: adminCookie },
      payload: { displayName: '首页2', expectedVersion: 1 },
    });
    expect(modeChange.statusCode).toBe(200);
    const rename = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/icons/${home.id}`,
      headers: { cookie: adminCookie },
      payload: { slug: 'house', expectedVersion: 2 },
    });
    expect(rename.statusCode).toBe(200);
    const toSvgOnly = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${home.id}/mode`,
      headers: { cookie: adminCookie },
      payload: { mode: 'svg-only', expectedVersion: 3 },
    });
    expect(toSvgOnly.statusCode).toBe(200);
    const config = await app.inject({
      method: 'PUT',
      url: `/api/projects/${projectId}/font-config`,
      headers: { cookie: adminCookie },
      payload: {
        fontName: 'MyIcons',
        baseClass: 'my-icons',
        prefix: 'mi-',
        fontDir: 'fonts/',
        fileName: 'my-icons',
        formats: ['woff2'],
      },
    });
    expect(config.statusCode).toBe(200);

    expect((await getProject()).draftStatus).toBe('changed');
    const nextPreview = await preview();
    expect(nextPreview.recommendedVersion.version).toBe('v2');
    expect(nextPreview.diff.hasBreakingChanges).toBe(true);
    expect(nextPreview.diff.breakingChanges.map((item) => item.type).sort()).toEqual(
      ['font_changed_to_svg_only', 'font_config_changed'].sort(),
    );
    expect(nextPreview.diff.configChanges.length).toBeGreaterThan(0);
    expect(nextPreview.diff.changes.some((item) => item.category === 'metadata_updated')).toBe(true);
    expect(nextPreview.diff.changes.some((item) => item.category === 'renamed')).toBe(true);
    expect(nextPreview.diff.changes.some((item) => item.category === 'mode_changed')).toBe(true);

    const unconfirmed = await publish({
      expectedDraftRevision: nextPreview.draftRevision,
      version: 'v2',
    });
    expect(unconfirmed.statusCode).toBe(409);
    expect(unconfirmed.json()).toMatchObject({
      error: {
        code: 'BREAKING_REFERENCES_CONFIRMATION_REQUIRED',
        details: { breakingChanges: expect.any(Array) },
      },
    });
    expect((await getProject()).isPublishing).toBe(false);

    const second = await publish({
      expectedDraftRevision: nextPreview.draftRevision,
      version: 'v2',
      notes: '调整引用方式',
      confirmedBreaking: true,
    });
    expect(second.statusCode).toBe(201);
    const secondRelease = second.json().release as ReleaseDetailBody;
    expect(secondRelease).toMatchObject({ version: 'v2', seqNo: 2, notes: '调整引用方式' });
    expect(secondRelease.breakingChanges.length).toBeGreaterThan(0);
    expect(secondRelease.changes.some((item) => item.category === 'renamed' && item.modifiedByName === '管理员')).toBe(true);

    const firstDetail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${first.json().release.id}`,
      headers: { cookie: adminCookie },
    });
    const firstIcons = (firstDetail.json() as ReleaseDetailResponseBody).icons;
    expect(firstIcons.find((icon) => icon.slug === 'home')).toMatchObject({
      className: 'icon-home',
      unicodeLabel: 'U+E001',
    });

    const deleteOther = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/icons/${other.id}?expectedVersion=1`,
      headers: { cookie: adminCookie },
    });
    expect(deleteOther.statusCode).toBe(204);
    const deletionRows = sqlite
      .prepare('SELECT slug, deleted_by_name FROM project_draft_deletions WHERE project_id = ?')
      .all(projectId) as Array<{ slug: string; deleted_by_name: string }>;
    expect(deletionRows).toEqual([{ slug: 'other', deleted_by_name: '管理员' }]);

    const thirdPreview = await preview();
    expect(thirdPreview.diff.changes.filter((item) => item.category === 'deleted')).toEqual([
      expect.objectContaining({ slug: 'other' }),
    ]);
    const third = await publish({
      expectedDraftRevision: thirdPreview.draftRevision,
      version: '2.5.0',
      confirmedBreaking: true,
    });
    expect(third.statusCode).toBe(201);
    expect((third.json().release as ReleaseDetailBody).seqNo).toBe(3);
    expect(
      sqlite.prepare('SELECT count(*) AS count FROM project_draft_deletions WHERE project_id = ?').get(projectId),
    ).toEqual({ count: 0 });
  });

  it('reports per-icon compile failures, releases the publishing lock and cleans temporary files', async () => {
    const badge = await importIcon({ svg: SVG_BADGE, slug: 'badge', displayName: '徽标' });
    const initial = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${badge.id}/monochrome-confirm`,
      headers: { cookie: adminCookie },
      payload: { expectedVersion: 1 },
    });
    expect(initial.statusCode).toBe(200);
    sqlite
      .prepare('UPDATE project_icons SET monochrome_svg = NULL WHERE id = ?')
      .run(badge.id);

    const beforePreview = await preview();
    const failed = await publish({
      expectedDraftRevision: beforePreview.draftRevision,
      version: 'v1',
    });
    expect(failed.statusCode).toBe(422);
    expect(failed.json()).toMatchObject({
      error: {
        code: 'RELEASE_COMPILE_FAILED',
        details: {
          failures: [
            expect.objectContaining({
              iconId: badge.id,
              slug: 'badge',
            }),
          ],
        },
      },
    });
    expect((await getProject()).isPublishing).toBe(false);
    expect(
      sqlite.prepare('SELECT count(*) AS count FROM releases WHERE project_id = ?').get(projectId),
    ).toEqual({ count: 0 });
    expect(readdirSync(path.join(dataDir, 'storage', 'releases')).includes(projectId)).toBe(false);
    expect(readdirSync(path.join(dataDir, 'tmp')).filter((name) => name.startsWith('release-'))).toEqual([]);
  });

  it('exports historical release svgs by selection and keeps archived release downloads available', async () => {
    const home = await importIcon({ svg: SVG_HOME, slug: 'home', displayName: '首页' });
    await importIcon({ svg: SVG_BADGE, slug: 'badge', displayName: '徽标' });
    const transform = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${home.id}/transform`,
      headers: { cookie: adminCookie },
      payload: {
        transform: { scale: 110, offsetX: 5, offsetY: 0, rotate: 0, flipH: false, flipV: false },
        expectedVersion: 1,
      },
    });
    expect(transform.statusCode).toBe(200);
    const published = await publish({ expectedDraftRevision: (await preview()).draftRevision, version: 'v1' });
    expect(published.statusCode).toBe(201);
    const releaseId = published.json().release.id as string;

    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${releaseId}`,
      headers: { cookie: adminCookie },
    });
    const icons = (detail.json() as ReleaseDetailResponseBody).icons;
    const homeIcon = icons.find((icon) => icon.slug === 'home')!;
    const badgeIcon = icons.find((icon) => icon.slug === 'badge')!;

    const replaced = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/icons/${home.id}/replace`,
      headers: { cookie: adminCookie },
      payload: { svg: SVG_REPLACEMENT, expectedVersion: 2 },
    });
    expect(replaced.statusCode).toBe(200);

    const adjusted = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases/${releaseId}/svg-export`,
      headers: { cookie: adminCookie },
      payload: { selection: { mode: 'ids', ids: [homeIcon.id, badgeIcon.id] } },
    });
    expect(adjusted.statusCode).toBe(200);
    expect(adjusted.headers['content-type']).toContain('application/zip');
    expect(adjusted.headers['content-disposition']).toBe(
      `attachment; filename="${projectSlug}-v1-svgs.zip"`,
    );
    const adjustedZip = unzipSync(new Uint8Array(adjusted.rawPayload));
    expect(Object.keys(adjustedZip).sort()).toEqual(
      ['THIRD_PARTY_LICENSES.txt', 'svg/badge-v1.svg', 'svg/home-v1.svg'].sort(),
    );
    const homeSvg = strFromU8(adjustedZip['svg/home-v1.svg']!);
    expect(homeSvg).toContain('<g transform="matrix(');
    expect(homeSvg).toContain('#FF0000');
    expect(homeSvg).not.toContain('#0000FF');
    expect(strFromU8(adjustedZip['THIRD_PARTY_LICENSES.txt']!)).toContain('版本：v1');

    const original = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases/${releaseId}/svg-export`,
      headers: { cookie: adminCookie },
      payload: { selection: { mode: 'ids', ids: [homeIcon.id] }, variant: 'original' },
    });
    expect(original.statusCode).toBe(200);
    expect(original.headers['content-disposition']).toBe(
      `attachment; filename="${projectSlug}-v1-original-svgs.zip"`,
    );
    const originalZip = unzipSync(new Uint8Array(original.rawPayload));
    expect(Object.keys(originalZip).sort()).toEqual(
      ['THIRD_PARTY_LICENSES.txt', 'svg/home-v1-original.svg'].sort(),
    );
    const originalSvg = strFromU8(originalZip['svg/home-v1-original.svg']!);
    expect(originalSvg).toBe(homeIcon.originalSvg);
    expect(originalSvg).not.toContain('<g transform="matrix(');

    const byQuery = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases/${releaseId}/svg-export`,
      headers: { cookie: adminCookie },
      payload: {
        selection: { mode: 'complement', filter: { q: '徽标' } },
      },
    });
    expect(byQuery.statusCode).toBe(200);
    const queryZip = unzipSync(new Uint8Array(byQuery.rawPayload));
    expect(Object.keys(queryZip).sort()).toEqual(
      ['THIRD_PARTY_LICENSES.txt', 'svg/badge-v1.svg'].sort(),
    );

    const missing = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases/${releaseId}/svg-export`,
      headers: { cookie: adminCookie },
      payload: { selection: { mode: 'ids', ids: [homeIcon.id, 'missing'] } },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      error: { code: 'ICON_NOT_FOUND', details: { missingIds: ['missing'] } },
    });

    const empty = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases/${releaseId}/svg-export`,
      headers: { cookie: adminCookie },
      payload: { selection: { mode: 'complement', filter: { q: '不存在' } } },
    });
    expect(empty.statusCode).toBe(400);

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const archivedDetail = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${releaseId}`,
      headers: { cookie: adminCookie },
    });
    expect(archivedDetail.statusCode).toBe(200);
    const archivedDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${releaseId}/download`,
      headers: { cookie: adminCookie },
    });
    expect(archivedDownload.statusCode).toBe(200);
    const archivedPreview = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases/preview`,
      headers: { cookie: adminCookie },
    });
    expect(archivedPreview.statusCode).toBe(403);
    expect(archivedPreview.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
  });

  it('rejects publishing empty projects and starts publishing lock recovery on startup', async () => {
    const emptyPreview = await preview();
    expect(emptyPreview.recommendedVersion.version).toBe('v1');
    const emptyPublish = await publish({
      expectedDraftRevision: emptyPreview.draftRevision,
      version: 'v1',
    });
    expect(emptyPublish.statusCode).toBe(400);
    expect(emptyPublish.json()).toMatchObject({ error: { code: 'EMPTY_RELEASE' } });

    sqlite.prepare('UPDATE projects SET is_publishing = 1 WHERE id = ?').run(projectId);
    const restarted = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
    await restarted.ready();
    try {
      expect(
        sqlite.prepare('SELECT is_publishing FROM projects WHERE id = ?').get(projectId),
      ).toEqual({ is_publishing: 0 });
    } finally {
      await restarted.close();
    }
  });
});
