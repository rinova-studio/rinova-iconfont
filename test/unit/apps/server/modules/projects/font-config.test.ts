import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

const SVG_FONT =
  '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/></svg>';
const SVG_MULTI =
  '<svg viewBox="0 0 24 24"><path d="M1 1 L8 1 L8 8 L1 8 Z" fill="#FF0000"/><path d="M12 12 L20 12 L20 20 L12 20 Z" fill="#0000FF"/></svg>';

interface ProjectBody {
  project: {
    id: string;
    draftRevision: number;
    updatedAt: number;
    fontConfig: {
      fontName: string;
      baseClass: string;
      prefix: string;
      fontDir: string;
      fileName: string;
      formats: string[];
    };
  };
}

interface IconBody {
  icon: { id: string; mode: 'font' | 'svg-only' };
}

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let adminId: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function createProject(): Promise<ProjectBody['project']> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie: adminCookie },
    payload: { name: '字体配置测试项目' },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as ProjectBody).project;
}

async function putFontConfig(projectId: string, payload: unknown, cookie = adminCookie) {
  return app.inject({
    method: 'PUT',
    url: `/api/projects/${projectId}/font-config`,
    headers: { cookie },
    payload: payload as Record<string, unknown>,
  });
}

async function importIcon(projectId: string, svg: string, slug: string): Promise<IconBody['icon']> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie: adminCookie },
    payload: { svg, slug },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as IconBody).icon;
}

function projectConfigRow(projectId: string) {
  return sqlite
    .prepare(
      'SELECT font_config_json, font_config_updated_by, font_config_updated_by_name, font_config_updated_at, draft_revision FROM projects WHERE id = ?',
    )
    .get(projectId) as {
    font_config_json: string;
    font_config_updated_by: string | null;
    font_config_updated_by_name: string | null;
    font_config_updated_at: number | null;
    draft_revision: number;
  };
}

const VALID_CONFIG = {
  fontName: 'MyIcons',
  baseClass: 'my-icons',
  prefix: 'mi-',
  fontDir: 'assets/fonts',
  fileName: 'my-icons-v2',
  formats: ['ttf', 'woff2'],
};

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-font-config-'));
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
  adminId = (sqlite.prepare('SELECT id FROM users WHERE username = ?').get('admin') as { id: string }).id;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('font config', () => {
  it('requires authentication', async () => {
    const project = await createProject();
    const response = await putFontConfig(project.id, VALID_CONFIG, '');
    expect(response.statusCode).toBe(401);
    expect(projectConfigRow(project.id).font_config_json).toContain('iconfont');
  });

  it('updates all fields, normalizes values and records editor metadata', async () => {
    const project = await createProject();
    expect(project.draftRevision).toBe(0);

    const updated = await putFontConfig(project.id, VALID_CONFIG);
    expect(updated.statusCode).toBe(200);
    const body = (updated.json() as ProjectBody).project;
    expect(body).toMatchObject({
      id: project.id,
      draftRevision: 1,
      fontConfig: {
        fontName: 'MyIcons',
        baseClass: 'my-icons',
        prefix: 'mi-',
        fontDir: 'assets/fonts/',
        fileName: 'my-icons-v2',
        formats: ['woff2', 'ttf'],
      },
    });
    const row = projectConfigRow(project.id);
    expect(row).toMatchObject({
      font_config_updated_by: adminId,
      font_config_updated_by_name: '管理员',
      font_config_updated_at: body.updatedAt,
      draft_revision: 1,
    });
    expect(JSON.parse(row.font_config_json)).toEqual(body.fontConfig);

    const second = await putFontConfig(project.id, {
      ...VALID_CONFIG,
      fontName: 'IconLib',
      baseClass: 'iconlib',
      prefix: 'il-',
      fontDir: '',
      fileName: 'iconlib',
      formats: ['woff'],
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as ProjectBody).project).toMatchObject({
      draftRevision: 2,
      fontConfig: {
        fontName: 'IconLib',
        baseClass: 'iconlib',
        prefix: 'il-',
        fontDir: '',
        fileName: 'iconlib',
        formats: ['woff'],
      },
    });

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
    });
    expect((fetched.json() as ProjectBody).project.fontConfig).toMatchObject({
      fontName: 'IconLib',
      fontDir: '',
      formats: ['woff'],
    });
  });

  it('rejects invalid paths, file names, formats and malformed bodies without mutation', async () => {
    const project = await createProject();
    const baseline = await putFontConfig(project.id, VALID_CONFIG);
    expect(baseline.statusCode).toBe(200);
    const baselineRow = projectConfigRow(project.id);

    const invalidPayloads: unknown[] = [
      [],
      { ...VALID_CONFIG, fontName: '' },
      { ...VALID_CONFIG, fontName: '   ' },
      { ...VALID_CONFIG, fontName: 'bad"name' },
      { ...VALID_CONFIG, baseClass: '1class' },
      { ...VALID_CONFIG, baseClass: 'bad class' },
      { ...VALID_CONFIG, prefix: 'bad prefix' },
      { ...VALID_CONFIG, prefix: '1prefix' },
      { ...VALID_CONFIG, fontDir: '/fonts/' },
      { ...VALID_CONFIG, fontDir: '../fonts/' },
      { ...VALID_CONFIG, fontDir: 'assets/../fonts/' },
      { ...VALID_CONFIG, fontDir: 'http://cdn.example.com/fonts/' },
      { ...VALID_CONFIG, fontDir: '//cdn.example.com/fonts/' },
      { ...VALID_CONFIG, fontDir: 'fonts\\icons' },
      { ...VALID_CONFIG, fontDir: 'fonts//icons/' },
      { ...VALID_CONFIG, fileName: '' },
      { ...VALID_CONFIG, fileName: '_hidden' },
      { ...VALID_CONFIG, fileName: 'a/b' },
      { ...VALID_CONFIG, fileName: 'a\\b' },
      { ...VALID_CONFIG, fileName: 'has space' },
      { ...VALID_CONFIG, formats: ['eot'] },
      { ...VALID_CONFIG, formats: 'woff2' },
      { fontName: 'OnlyName' },
    ];

    for (const payload of invalidPayloads) {
      const response = await putFontConfig(project.id, payload);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    }

    expect(projectConfigRow(project.id)).toEqual(baselineRow);
  });

  it('requires at least one format when font icons exist and allows none for svg-only icons', async () => {
    const project = await createProject();
    const emptyFormats = { ...VALID_CONFIG, formats: [] };
    const allowedEmpty = await putFontConfig(project.id, emptyFormats);
    expect(allowedEmpty.statusCode).toBe(200);
    expect((allowedEmpty.json() as ProjectBody).project.fontConfig.formats).toEqual([]);

    const fontIcon = await importIcon(project.id, SVG_FONT, 'font-icon');
    expect(fontIcon.mode).toBe('font');
    const rejected = await putFontConfig(project.id, emptyFormats);
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: [expect.objectContaining({ path: 'formats' })],
      },
    });
    expect(projectConfigRow(project.id)).toMatchObject({
      draft_revision: 2,
    });
    expect(JSON.parse(projectConfigRow(project.id).font_config_json).formats).toEqual([]);

    const withFormat = await putFontConfig(project.id, { ...emptyFormats, formats: ['ttf'] });
    expect(withFormat.statusCode).toBe(200);
    expect((withFormat.json() as ProjectBody).project).toMatchObject({
      draftRevision: 3,
      fontConfig: { formats: ['ttf'] },
    });

    const svgProject = await createProject();
    const multiIcon = await importIcon(svgProject.id, SVG_MULTI, 'multi-icon');
    expect(multiIcon.mode).toBe('svg-only');
    const svgOnlyAllowed = await putFontConfig(svgProject.id, emptyFormats);
    expect(svgOnlyAllowed.statusCode).toBe(200);
    expect((svgOnlyAllowed.json() as ProjectBody).project).toMatchObject({
      draftRevision: 2,
      fontConfig: { formats: [] },
    });
  });

  it('blocks archived projects and unknown projects', async () => {
    const project = await createProject();
    const baseline = await putFontConfig(project.id, VALID_CONFIG);
    expect(baseline.statusCode).toBe(200);
    const baselineRow = projectConfigRow(project.id);

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(project.id);
    const archived = await putFontConfig(project.id, { ...VALID_CONFIG, fontName: 'Archived' });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });
    expect(projectConfigRow(project.id)).toEqual(baselineRow);

    const missing = await putFontConfig('missing-project', VALID_CONFIG);
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});
