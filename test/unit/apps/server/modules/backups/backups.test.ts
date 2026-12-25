import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { APP_VERSION } from '@rinova/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { sha256Hex } from '@src/server/modules/backups/format.js';

interface ProjectBody {
  id: string;
  name: string;
  slug: string;
  description: string;
  creatorId: string | null;
  creatorName: string;
  status: 'active' | 'archived';
  isPublishing: boolean;
  draftRevision: number;
  iconCount: number;
  latestReleaseId: string | null;
  releaseCount: number;
  createdAt: number;
  updatedAt: number;
}

interface IconBody {
  id: string;
  slug: string;
  displayName: string;
  mode: string;
  unicode: number | null;
  version: number;
}

interface ReleaseBody {
  id: string;
  projectId: string;
  version: string;
  seqNo: number;
  publisherId: string | null;
  publisherName: string;
  publishedAt: number;
  iconCount: number;
  zipSha256: string;
  zipSize: number;
}

interface AnalysisBody {
  backupMeta: {
    exportedAt: number;
    sourceAppVersion: string;
    format: string;
    schemaVersion: number;
  };
  project: {
    id: string;
    name: string;
    slug: string;
    creatorName: string;
    iconCount: number;
    releaseCount: number;
    status: string;
  };
  counts: {
    icons: number;
    releases: number;
    groups: number;
    unicodes: number;
    slugHistory: number;
    draftDeletions: number;
  };
  conflicts: {
    sameName: Array<{
      id: string;
      name: string;
      slug: string;
      releaseCount: number;
      draftRevision: number;
      status: string;
    }>;
    sameSlug: Array<{
      id: string;
      name: string;
      slug: string;
      releaseCount: number;
      draftRevision: number;
      status: string;
    }>;
  };
}

interface ImportBody {
  mode: 'new' | 'overwrite';
  project: ProjectBody;
  backup: {
    exportedAt: number;
    sourceAppVersion: string;
    project: {
      id: string;
      name: string;
      slug: string;
      creatorName: string;
      iconCount: number;
      releaseCount: number;
    };
  };
  autoBackupId: string | null;
  restoredFromAutoBackupId: string | null;
}

interface AutoBackupEntryBody {
  id: string;
  kind: 'project' | 'site';
  projectId: string | null;
  projectName: string | null;
  projectSlug: string | null;
  fileRelPath: string;
  createdAt: number;
  size: number;
  sha256: string;
  reason: string;
  triggeredBy: string | null;
  triggeredByName: string | null;
  backupExportedAt: number | null;
  sourceAppVersion: string | null;
  lastRestoredAt: number | null;
  restoreCount: number;
}

interface BackupManifestJson {
  format: string;
  schemaVersion: number;
  exportedAt: number;
  sourceAppVersion: string;
  project: {
    id: string;
    name: string;
    slug: string;
    creatorName: string;
    iconCount: number;
    releaseCount: number;
  };
  files: Array<{ path: string; sha256: string; size: number }>;
}

interface BackupProjectJson {
  schemaVersion: number;
  project: {
    id: string;
    name: string;
    slug: string;
    description: string;
    creatorName: string;
    status: string;
    draftRevision: number;
    releaseCount: number;
  };
  groups: Array<{ id: string; name: string }>;
  icons: Array<{
    id: string;
    slug: string;
    displayName: string;
    keywords: string[];
    unicode: number | null;
    originalSvg: string;
    transform: { scale: number };
    sourceMeta: { kind: string };
  }>;
  unicodes: Array<{ codepoint: number; iconId: string | null; firstSlug: string }>;
  slugHistory: Array<{ slug: string; fate: string; renamedToSlug: string | null }>;
  releases: Array<{ id: string; version: string; publisherName: string }>;
  releaseIcons: Array<{ id: string; releaseId: string; draftIconId: string; slug: string }>;
}

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let adminId: string;
let linxiCookie: string;
let linxiId: string;
let chenmoCookie: string;
let chenmoId: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function createMember(
  username: string,
  displayName: string,
): Promise<{ id: string; cookie: string }> {
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: { username, displayName, role: 'member' },
  });
  expect(created.statusCode).toBe(201);
  const body = created.json() as { user: { id: string }; temporaryPassword: string };
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: body.temporaryPassword },
  });
  expect(login.statusCode).toBe(200);
  return { id: body.user.id, cookie: getSessionCookie(login) };
}

function makeSvg(seed: number): string {
  const offset = (seed % 20) + 1;
  return `<svg viewBox="0 0 24 24"><path d="M${offset} ${offset} L${offset + 8} ${offset} L${offset + 8} ${offset + 8} L${offset} ${offset + 8} Z" fill="#FF0000"/></svg>`;
}

async function createProject(
  cookie: string,
  payload: Record<string, unknown>,
): Promise<ProjectBody> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie },
    payload,
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { project: ProjectBody }).project;
}

async function getProject(cookie: string, projectId: string): Promise<ProjectBody> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return (response.json() as { project: ProjectBody }).project;
}

async function importIcon(
  cookie: string,
  projectId: string,
  slug: string,
  seed: number,
  extra: Record<string, unknown> = {},
): Promise<IconBody> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie },
    payload: { svg: makeSvg(seed), slug, ...extra },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { icon: IconBody }).icon;
}

async function createGroup(
  cookie: string,
  projectId: string,
  name: string,
): Promise<{ id: string; name: string }> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/groups`,
    headers: { cookie },
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { group: { id: string; name: string } }).group;
}

async function publishRelease(
  cookie: string,
  projectId: string,
  version: string,
): Promise<ReleaseBody> {
  const project = await getProject(cookie, projectId);
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/releases`,
    headers: { cookie },
    payload: { expectedDraftRevision: project.draftRevision, version },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { release: ReleaseBody }).release;
}

async function exportBackup(cookie: string, projectId: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/backup/export`,
    headers: { cookie },
  });
}

async function exportBackupBuffer(cookie: string, projectId: string): Promise<Buffer> {
  const response = await exportBackup(cookie, projectId);
  expect(response.statusCode).toBe(200);
  return Buffer.from(response.rawPayload);
}

function makeMultipartForm(
  fields: Record<string, string>,
  file: { field: string; filename: string; contentType: string; data: Buffer } | null,
): { payload: Buffer; headers: { 'content-type': string } } {
  const boundary = `----RinovaBackupBoundary${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }
  if (file) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf8',
      ),
    );
    chunks.push(file.data);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

async function analyzeBackup(
  cookie: string,
  buffer: Buffer,
): Promise<LightMyRequestResponse> {
  const form = makeMultipartForm({}, {
    field: 'backup',
    filename: 'backup.rinova-project.zip',
    contentType: 'application/zip',
    data: buffer,
  });
  return app.inject({
    method: 'POST',
    url: '/api/projects/backup/analyze',
    headers: { cookie, ...form.headers },
    payload: form.payload,
  });
}

async function importBackup(
  cookie: string,
  buffer: Buffer,
  fields: Record<string, string>,
): Promise<LightMyRequestResponse> {
  const form = makeMultipartForm(fields, {
    field: 'backup',
    filename: 'backup.rinova-project.zip',
    contentType: 'application/zip',
    data: buffer,
  });
  return app.inject({
    method: 'POST',
    url: '/api/projects/backup/import',
    headers: { cookie, ...form.headers },
    payload: form.payload,
  });
}

function parseBackup(buffer: Buffer): {
  files: Record<string, Uint8Array>;
  manifest: BackupManifestJson;
  projectData: BackupProjectJson;
} {
  const files = unzipSync(new Uint8Array(buffer));
  const manifest = JSON.parse(
    strFromU8(files['backup-manifest.json']!),
  ) as BackupManifestJson;
  const projectData = JSON.parse(strFromU8(files['project.json']!)) as BackupProjectJson;
  return { files, manifest, projectData };
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-backups-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
  await app.ready();
  const setup = await app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
  });
  expect(setup.statusCode).toBe(201);
  adminCookie = getSessionCookie(setup);
  adminId = (setup.json() as { user: { id: string } }).user.id;
  const linxi = await createMember('linxi', '林溪');
  linxiCookie = linxi.cookie;
  linxiId = linxi.id;
  const chenmo = await createMember('chenmo', '陈默');
  chenmoCookie = chenmo.cookie;
  chenmoId = chenmo.id;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('project backup export', () => {
  it('exports a complete archived project backup for creator/admin only with valid manifest hashes', async () => {
    const project = await createProject(linxiCookie, {
      name: '备份项目',
      slug: 'backup-demo',
      description: '演示描述',
    });
    const group = await createGroup(linxiCookie, project.id, '导航');
    const home = await importIcon(linxiCookie, project.id, 'home', 1, {
      displayName: '首页',
      keywords: ['主页'],
      groupId: group.id,
    });
    const badge = await importIcon(linxiCookie, project.id, 'badge', 2, {
      displayName: '徽标',
    });
    expect(home.unicode).toBe(0xe001);
    expect(badge.unicode).toBe(0xe002);
    const transform = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/icons/${home.id}/transform`,
      headers: { cookie: linxiCookie },
      payload: {
        transform: { scale: 120, offsetX: 0, offsetY: 0, rotate: 90, flipH: false, flipV: false },
        expectedVersion: 1,
      },
    });
    expect(transform.statusCode).toBe(200);
    const release = await publishRelease(chenmoCookie, project.id, 'v1');
    expect(release.publisherName).toBe('陈默');

    const archive = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/archive`,
      headers: { cookie: linxiCookie },
    });
    expect(archive.statusCode).toBe(200);

    const creatorExport = await exportBackup(linxiCookie, project.id);
    expect(creatorExport.statusCode).toBe(200);
    expect(creatorExport.headers['content-type']).toContain('application/zip');
    expect(creatorExport.headers['content-disposition']).toBe(
      'attachment; filename="backup-demo-backup.rinova-project.zip"',
    );
    const buffer = Buffer.from(creatorExport.rawPayload);
    const { files, manifest, projectData } = parseBackup(buffer);
    expect(Object.keys(files).sort()).toEqual([
      'backup-manifest.json',
      'project.json',
      `releases/${release.id}.zip`,
    ]);
    expect(manifest).toMatchObject({
      format: 'rinova-project-backup',
      schemaVersion: 1,
      sourceAppVersion: APP_VERSION,
      project: {
        id: project.id,
        name: '备份项目',
        slug: 'backup-demo',
        creatorName: '林溪',
        iconCount: 2,
        releaseCount: 1,
      },
    });
    expect(typeof manifest.exportedAt).toBe('number');
    expect(manifest.files.map((file) => file.path)).toEqual([
      'project.json',
      `releases/${release.id}.zip`,
    ]);
    for (const file of manifest.files) {
      const bytes = files[file.path]!;
      expect(bytes.byteLength).toBe(file.size);
      expect(sha256Hex(bytes)).toBe(file.sha256);
    }
    expect(projectData.schemaVersion).toBe(1);
    expect(projectData.project).toMatchObject({
      id: project.id,
      name: '备份项目',
      slug: 'backup-demo',
      description: '演示描述',
      creatorName: '林溪',
      status: 'archived',
      releaseCount: 1,
    });
    expect(projectData.groups.map((item) => item.name)).toEqual(['导航']);
    const homeJson = projectData.icons.find((item) => item.slug === 'home')!;
    expect(homeJson).toMatchObject({
      displayName: '首页',
      keywords: ['主页'],
      unicode: 0xe001,
      transform: { scale: 120 },
      sourceMeta: { kind: 'paste' },
    });
    expect(homeJson.originalSvg).toContain('<svg');
    expect(projectData.unicodes.map((item) => item.codepoint)).toEqual([0xe001, 0xe002]);
    expect(projectData.releases).toHaveLength(1);
    expect(projectData.releases[0]).toMatchObject({
      id: release.id,
      version: 'v1',
      publisherName: '陈默',
    });
    expect(projectData.releaseIcons.map((item) => item.slug).sort()).toEqual(['badge', 'home']);
    const projectJsonText = strFromU8(files['project.json']!);
    expect(projectJsonText).not.toContain('passwordHash');
    expect(projectJsonText).not.toContain('sessions');

    const adminExport = await exportBackup(adminCookie, project.id);
    expect(adminExport.statusCode).toBe(200);

    const publisherExport = await exportBackup(chenmoCookie, project.id);
    expect(publisherExport.statusCode).toBe(403);
    expect(publisherExport.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });

    const anonymous = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/backup/export`,
    });
    expect(anonymous.statusCode).toBe(401);

    const missing = await exportBackup(adminCookie, 'missing-project');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });

    rmSync(path.join(dataDir, 'storage', 'releases', project.id, `${release.id}.zip`), {
      force: true,
    });
    const brokenExport = await exportBackup(adminCookie, project.id);
    expect(brokenExport.statusCode).toBe(500);
    expect(brokenExport.json()).toMatchObject({ error: { code: 'BACKUP_EXPORT_FAILED' } });
  });
});

describe('backup analyze', () => {
  it('returns metadata, counts and name/slug conflicts and rejects release zips and tampered data', async () => {
    const source = await createProject(adminCookie, {
      name: '冲突项目',
      slug: 'conflict-project',
    });
    await importIcon(adminCookie, source.id, 'home', 1);
    const release = await publishRelease(adminCookie, source.id, 'v1');
    const backup = await exportBackupBuffer(adminCookie, source.id);
    const existing = await createProject(adminCookie, {
      name: '冲突项目',
      slug: 'conflict-project',
    });

    const analyzeResponse = await analyzeBackup(linxiCookie, backup);
    expect(analyzeResponse.statusCode).toBe(200);
    const analysis = analyzeResponse.json() as AnalysisBody;
    expect(analysis.backupMeta).toMatchObject({
      format: 'rinova-project-backup',
      schemaVersion: 1,
      sourceAppVersion: APP_VERSION,
    });
    expect(typeof analysis.backupMeta.exportedAt).toBe('number');
    expect(analysis.project).toMatchObject({
      id: source.id,
      name: '冲突项目',
      slug: 'conflict-project',
      creatorName: '管理员',
      iconCount: 1,
      releaseCount: 1,
      status: 'active',
    });
    expect(analysis.counts).toEqual({
      icons: 1,
      releases: 1,
      groups: 0,
      unicodes: 1,
      slugHistory: 0,
      draftDeletions: 0,
    });
    expect(analysis.conflicts.sameName.map((item) => item.id).sort()).toEqual(
      [source.id, existing.id].sort(),
    );
    expect(analysis.conflicts.sameSlug.map((item) => item.id).sort()).toEqual(
      [source.id, existing.id].sort(),
    );
    const conflictItem = analysis.conflicts.sameName.find((item) => item.id === existing.id)!;
    expect(conflictItem).toMatchObject({
      name: '冲突项目',
      slug: 'conflict-project',
      releaseCount: 0,
      draftRevision: 0,
      status: 'active',
    });

    const releaseDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${source.id}/releases/${release.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(releaseDownload.statusCode).toBe(200);
    const businessZip = Buffer.from(releaseDownload.rawPayload);
    const businessAnalyze = await analyzeBackup(linxiCookie, businessZip);
    expect(businessAnalyze.statusCode).toBe(400);
    expect(businessAnalyze.json()).toMatchObject({
      error: { code: 'INVALID_BACKUP_FORMAT' },
    });

    const projectsBefore = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: adminCookie },
    });
    const countBefore = (projectsBefore.json() as { projects: unknown[] }).projects.length;
    const businessImport = await importBackup(linxiCookie, businessZip, { mode: 'new' });
    expect(businessImport.statusCode).toBe(400);
    expect(businessImport.json()).toMatchObject({
      error: { code: 'INVALID_BACKUP_FORMAT' },
    });
    const projectsAfter = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: adminCookie },
    });
    expect((projectsAfter.json() as { projects: unknown[] }).projects.length).toBe(countBefore);

    const tamperedFiles = unzipSync(new Uint8Array(backup));
    tamperedFiles['project.json'] = new Uint8Array(
      Buffer.concat([Buffer.from(tamperedFiles['project.json']!), Buffer.from(' ')]),
    );
    const tamperedBackup = Buffer.from(zipSync(tamperedFiles));
    const tamperedAnalyze = await analyzeBackup(linxiCookie, tamperedBackup);
    expect(tamperedAnalyze.statusCode).toBe(400);
    expect(tamperedAnalyze.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });

    const notMultipart = await app.inject({
      method: 'POST',
      url: '/api/projects/backup/analyze',
      headers: { cookie: linxiCookie },
      payload: {},
    });
    expect(notMultipart.statusCode).toBe(400);
    expect(notMultipart.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const noFile = await app.inject({
      method: 'POST',
      url: '/api/projects/backup/analyze',
      headers: { cookie: linxiCookie },
    });
    expect(noFile.statusCode).toBe(400);
    expect(noFile.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const anonymous = await analyzeBackup('', backup);
    expect(anonymous.statusCode).toBe(401);
  });
});

describe('backup import as new project', () => {
  it('creates new ids, preserves archive state/history and supports admin creator assignment', async () => {
    const source = await createProject(linxiCookie, {
      name: '迁移项目',
      slug: 'migrate-src',
      description: '迁移描述',
    });
    const group = await createGroup(linxiCookie, source.id, '基础');
    const home = await importIcon(linxiCookie, source.id, 'home', 1, {
      displayName: '首页',
      keywords: ['主页'],
      groupId: group.id,
    });
    const widget = await importIcon(linxiCookie, source.id, 'widget', 2, {
      displayName: '组件',
    });
    const rename = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${source.id}/icons/${widget.id}`,
      headers: { cookie: linxiCookie },
      payload: { slug: 'gadget', expectedVersion: widget.version },
    });
    expect(rename.statusCode).toBe(200);
    const transform = await app.inject({
      method: 'POST',
      url: `/api/projects/${source.id}/icons/${home.id}/transform`,
      headers: { cookie: linxiCookie },
      payload: {
        transform: { scale: 120, offsetX: 0, offsetY: 0, rotate: 0, flipH: false, flipV: false },
        expectedVersion: 1,
      },
    });
    expect(transform.statusCode).toBe(200);
    const sourceRelease = await publishRelease(adminCookie, source.id, 'v1');
    expect(sourceRelease.publisherName).toBe('管理员');
    await importIcon(linxiCookie, source.id, 'badge', 3, { displayName: '徽标' });
    const archive = await app.inject({
      method: 'POST',
      url: `/api/projects/${source.id}/archive`,
      headers: { cookie: linxiCookie },
    });
    expect(archive.statusCode).toBe(200);
    const sourceBefore = await getProject(adminCookie, source.id);
    const backup = await exportBackupBuffer(linxiCookie, source.id);

    const importResponse = await importBackup(linxiCookie, backup, {
      mode: 'new',
      name: '迁移项目副本',
    });
    expect(importResponse.statusCode).toBe(201);
    const imported = importResponse.json() as ImportBody;
    expect(imported.mode).toBe('new');
    expect(imported.autoBackupId).toBeNull();
    expect(imported.restoredFromAutoBackupId).toBeNull();
    expect(imported.backup.project).toMatchObject({
      id: source.id,
      name: '迁移项目',
      slug: 'migrate-src',
      iconCount: 3,
      releaseCount: 1,
    });
    expect(imported.backup.sourceAppVersion).toBe(APP_VERSION);
    expect(typeof imported.backup.exportedAt).toBe('number');
    const newProject = imported.project;
    expect(newProject.id).not.toBe(source.id);
    expect(newProject).toMatchObject({
      name: '迁移项目副本',
      creatorId: linxiId,
      creatorName: '林溪',
      status: 'archived',
      draftRevision: sourceBefore.draftRevision,
      releaseCount: 1,
      iconCount: 3,
      isPublishing: false,
    });
    expect(newProject.slug).not.toBe('migrate-src');
    expect(newProject.slug).toMatch(/^migrate-src-\d+$/);

    const sourceRow = sqlite
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(source.id) as {
      description: string;
      font_config_json: string;
      created_at: number;
    };
    const newProjectRow = sqlite
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(newProject.id) as {
      status: string;
      creator_id: string | null;
      creator_name: string;
      description: string;
      font_config_json: string;
      created_at: number;
      updated_at: number;
      latest_release_id: string | null;
    };
    expect(newProjectRow.status).toBe('archived');
    expect(newProjectRow.creator_id).toBe(linxiId);
    expect(newProjectRow.creator_name).toBe('林溪');
    expect(newProjectRow.description).toBe(sourceRow.description);
    expect(newProjectRow.font_config_json).toBe(sourceRow.font_config_json);
    expect(newProjectRow.created_at).toBe(sourceRow.created_at);

    const oldGroups = sqlite
      .prepare('SELECT id, name FROM project_groups WHERE project_id = ?')
      .all(source.id) as Array<{ id: string; name: string }>;
    const newGroups = sqlite
      .prepare('SELECT id, name FROM project_groups WHERE project_id = ?')
      .all(newProject.id) as Array<{ id: string; name: string }>;
    expect(newGroups.map((item) => item.name)).toEqual(['基础']);
    expect(newGroups[0]!.id).not.toBe(oldGroups[0]!.id);

    const sourceIcons = sqlite
      .prepare('SELECT id, slug FROM project_icons WHERE project_id = ?')
      .all(source.id) as Array<{ id: string; slug: string }>;
    const newIcons = sqlite
      .prepare('SELECT * FROM project_icons WHERE project_id = ? ORDER BY slug')
      .all(newProject.id) as Array<{
      id: string;
      slug: string;
      group_id: string | null;
      keywords_json: string;
      transform_json: string;
      updated_by: string | null;
      updated_by_name: string | null;
      original_svg: string;
    }>;
    expect(newIcons.map((item) => item.slug)).toEqual(['badge', 'gadget', 'home']);
    const sourceIconIds = new Set(sourceIcons.map((item) => item.id));
    for (const icon of newIcons) {
      expect(sourceIconIds.has(icon.id)).toBe(false);
    }
    const newHome = newIcons.find((item) => item.slug === 'home')!;
    const newGadget = newIcons.find((item) => item.slug === 'gadget')!;
    const newBadge = newIcons.find((item) => item.slug === 'badge')!;
    expect(newHome.group_id).toBe(newGroups[0]!.id);
    expect(newHome.keywords_json).toBe(JSON.stringify(['主页']));
    expect(JSON.parse(newHome.transform_json)).toEqual({
      scale: 120,
      offsetX: 0,
      offsetY: 0,
      rotate: 0,
      flipH: false,
      flipV: false,
    });
    expect(newHome.updated_by).toBeNull();
    expect(newHome.updated_by_name).toBe('林溪');

    const newReleases = sqlite
      .prepare('SELECT * FROM releases WHERE project_id = ?')
      .all(newProject.id) as Array<{
      id: string;
      version: string;
      seq_no: number;
      publisher_id: string | null;
      publisher_name: string;
      published_at: number;
      zip_sha256: string;
      zip_size: number;
      zip_rel_path: string;
      changes_json: string;
      font_config_json: string;
    }>;
    expect(newReleases).toHaveLength(1);
    const newRelease = newReleases[0]!;
    const sourceReleaseRow = sqlite
      .prepare('SELECT * FROM releases WHERE id = ?')
      .get(sourceRelease.id) as {
      changes_json: string;
      font_config_json: string;
    };
    expect(newRelease.id).not.toBe(sourceRelease.id);
    expect(newRelease.version).toBe('v1');
    expect(newRelease.seq_no).toBe(1);
    expect(newRelease.publisher_id).toBeNull();
    expect(newRelease.publisher_name).toBe('管理员');
    expect(newRelease.published_at).toBe(sourceRelease.publishedAt);
    expect(newRelease.zip_sha256).toBe(sourceRelease.zipSha256);
    expect(newRelease.zip_size).toBe(sourceRelease.zipSize);
    expect(newRelease.zip_rel_path).toBe(
      `releases/${newProject.id}/${newRelease.id}.zip`,
    );
    expect(JSON.parse(newRelease.changes_json)).toEqual(
      JSON.parse(sourceReleaseRow.changes_json),
    );
    expect(newRelease.font_config_json).toBe(sourceReleaseRow.font_config_json);
    expect(newProjectRow.latest_release_id).toBe(newRelease.id);

    const newReleaseIcons = sqlite
      .prepare('SELECT * FROM release_icons WHERE project_id = ? ORDER BY slug')
      .all(newProject.id) as Array<{
      release_id: string;
      draft_icon_id: string;
      slug: string;
      last_modified_by_name: string | null;
    }>;
    expect(newReleaseIcons.map((item) => item.slug)).toEqual(['gadget', 'home']);
    const releaseHome = newReleaseIcons.find((item) => item.slug === 'home')!;
    expect(releaseHome.release_id).toBe(newRelease.id);
    expect(releaseHome.draft_icon_id).toBe(newHome.id);
    expect(releaseHome.last_modified_by_name).toBe('林溪');

    const slugHistory = sqlite
      .prepare('SELECT * FROM project_slug_history WHERE project_id = ?')
      .all(newProject.id) as Array<{
      slug: string;
      fate: string;
      renamed_to_slug: string | null;
      recorded_by_name: string;
    }>;
    expect(slugHistory).toHaveLength(1);
    expect(slugHistory[0]).toMatchObject({
      slug: 'widget',
      fate: 'renamed',
      renamed_to_slug: 'gadget',
      recorded_by_name: '林溪',
    });

    const newUnicodes = sqlite
      .prepare(
        'SELECT codepoint, icon_id, first_slug FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(newProject.id) as Array<{
      codepoint: number;
      icon_id: string | null;
      first_slug: string;
    }>;
    expect(newUnicodes.map((item) => item.codepoint)).toEqual([0xe001, 0xe002, 0xe003]);
    expect(newUnicodes.map((item) => item.first_slug)).toEqual(['home', 'widget', 'badge']);
    expect(newUnicodes[0]!.icon_id).toBe(newHome.id);
    expect(newUnicodes[1]!.icon_id).toBe(newGadget.id);
    expect(newUnicodes[2]!.icon_id).toBe(newBadge.id);

    const newZipFile = path.join(
      dataDir,
      'storage',
      'releases',
      newProject.id,
      `${newRelease.id}.zip`,
    );
    expect(existsSync(newZipFile)).toBe(true);
    const sourceDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${source.id}/releases/${sourceRelease.id}/download`,
      headers: { cookie: linxiCookie },
    });
    const newDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${newProject.id}/releases/${newRelease.id}/download`,
      headers: { cookie: linxiCookie },
    });
    expect(newDownload.statusCode).toBe(200);
    expect(Buffer.from(newDownload.rawPayload).equals(Buffer.from(sourceDownload.rawPayload))).toBe(
      true,
    );
    expect(newDownload.headers['x-content-sha256']).toBe(sourceRelease.zipSha256);

    const releaseList = await app.inject({
      method: 'GET',
      url: `/api/projects/${newProject.id}/releases`,
      headers: { cookie: linxiCookie },
    });
    expect(
      (releaseList.json() as { releases: Array<{ version: string }> }).releases.map(
        (item) => item.version,
      ),
    ).toEqual(['v1']);
    const archivedWrite = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${newProject.id}`,
      headers: { cookie: linxiCookie },
      payload: { name: '不应修改' },
    });
    expect(archivedWrite.statusCode).toBe(403);
    expect(archivedWrite.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const forbiddenCreator = await importBackup(linxiCookie, backup, {
      mode: 'new',
      creatorId: chenmoId,
    });
    expect(forbiddenCreator.statusCode).toBe(403);
    expect(forbiddenCreator.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });

    const invalidCreator = await importBackup(adminCookie, backup, {
      mode: 'new',
      creatorId: 'missing-user',
    });
    expect(invalidCreator.statusCode).toBe(400);
    expect(invalidCreator.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const adminImportResponse = await importBackup(adminCookie, backup, {
      mode: 'new',
      name: '管理员指定创建者',
      creatorId: chenmoId,
    });
    expect(adminImportResponse.statusCode).toBe(201);
    const adminImported = adminImportResponse.json() as ImportBody;
    expect(adminImported.project.creatorId).toBe(chenmoId);
    expect(adminImported.project.creatorName).toBe('陈默');
    expect(adminImported.project.name).toBe('管理员指定创建者');
    const adminReleaseRow = sqlite
      .prepare('SELECT publisher_id, publisher_name FROM releases WHERE project_id = ?')
      .get(adminImported.project.id) as {
      publisher_id: string | null;
      publisher_name: string;
    };
    expect(adminReleaseRow.publisher_id).toBeNull();
    expect(adminReleaseRow.publisher_name).toBe('管理员');

    const chenmoExport = await exportBackup(chenmoCookie, adminImported.project.id);
    expect(chenmoExport.statusCode).toBe(200);
    const linxiExportOther = await exportBackup(linxiCookie, adminImported.project.id);
    expect(linxiExportOther.statusCode).toBe(403);
    const unarchive = await app.inject({
      method: 'POST',
      url: `/api/projects/${adminImported.project.id}/unarchive`,
      headers: { cookie: chenmoCookie },
    });
    expect(unarchive.statusCode).toBe(200);
    const nextIcon = await importIcon(chenmoCookie, adminImported.project.id, 'plus', 9);
    expect(nextIcon.unicode).toBe(0xe004);

    const duplicateImportResponse = await importBackup(linxiCookie, backup, { mode: 'new' });
    expect(duplicateImportResponse.statusCode).toBe(201);
    const duplicateImport = duplicateImportResponse.json() as ImportBody;
    expect(duplicateImport.project.name).toBe('迁移项目');
    expect(duplicateImport.project.creatorId).toBe(linxiId);
    expect(duplicateImport.project.slug).not.toBe('migrate-src');
    expect(duplicateImport.project.slug).not.toBe(newProject.slug);
    expect(duplicateImport.project.slug).not.toBe(adminImported.project.slug);

    const invalidMode = await importBackup(linxiCookie, backup, { mode: 'unknown' });
    expect(invalidMode.statusCode).toBe(400);
    expect(invalidMode.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });
});

describe('project backup overwrite', () => {
  it('enforces admin permission, detects stale targets and aborts when auto backup fails', async () => {
    const source = await createProject(adminCookie, {
      name: '覆盖源',
      slug: 'overwrite-src',
    });
    await importIcon(adminCookie, source.id, 'home', 1);
    await publishRelease(adminCookie, source.id, 'v1');
    const backup = await exportBackupBuffer(adminCookie, source.id);

    const target = await createProject(linxiCookie, {
      name: '覆盖目标',
      slug: 'overwrite-tgt',
    });
    await importIcon(linxiCookie, target.id, 'alpha', 20);
    const targetRelease = await publishRelease(linxiCookie, target.id, 'v1');
    const targetBefore = await getProject(adminCookie, target.id);

    const memberOverwrite = await importBackup(linxiCookie, backup, {
      mode: 'overwrite',
      projectId: target.id,
      expectedDraftRevision: String(targetBefore.draftRevision),
      expectedReleaseCount: String(targetBefore.releaseCount),
    });
    expect(memberOverwrite.statusCode).toBe(403);
    expect(memberOverwrite.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });

    const missingFields = await importBackup(adminCookie, backup, {
      mode: 'overwrite',
      projectId: target.id,
    });
    expect(missingFields.statusCode).toBe(400);
    expect(missingFields.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const missingTarget = await importBackup(adminCookie, backup, {
      mode: 'overwrite',
      projectId: 'missing-project',
      expectedDraftRevision: '1',
      expectedReleaseCount: '0',
    });
    expect(missingTarget.statusCode).toBe(404);
    expect(missingTarget.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });

    const staleRevision = await importBackup(adminCookie, backup, {
      mode: 'overwrite',
      projectId: target.id,
      expectedDraftRevision: String(targetBefore.draftRevision + 1),
      expectedReleaseCount: String(targetBefore.releaseCount),
    });
    expect(staleRevision.statusCode).toBe(409);
    expect(staleRevision.json()).toMatchObject({
      error: { code: 'BACKUP_STALE_TARGET' },
    });

    const staleCount = await importBackup(adminCookie, backup, {
      mode: 'overwrite',
      projectId: target.id,
      expectedDraftRevision: String(targetBefore.draftRevision),
      expectedReleaseCount: String(targetBefore.releaseCount + 1),
    });
    expect(staleCount.statusCode).toBe(409);
    expect(staleCount.json()).toMatchObject({
      error: { code: 'BACKUP_STALE_TARGET' },
    });

    const unchangedAfterStale = await getProject(adminCookie, target.id);
    expect(unchangedAfterStale).toMatchObject({
      id: target.id,
      name: '覆盖目标',
      slug: 'overwrite-tgt',
      status: 'active',
      draftRevision: targetBefore.draftRevision,
      releaseCount: targetBefore.releaseCount,
      iconCount: 1,
    });
    const listBefore = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups',
      headers: { cookie: adminCookie },
    });
    expect(listBefore.json()).toEqual({ autoBackups: [] });

    mkdirSync(path.join(dataDir, 'auto-backups', 'projects'), { recursive: true });
    writeFileSync(path.join(dataDir, 'auto-backups', 'projects', target.id), 'block');

    const autoBackupFailed = await importBackup(adminCookie, backup, {
      mode: 'overwrite',
      projectId: target.id,
      expectedDraftRevision: String(targetBefore.draftRevision),
      expectedReleaseCount: String(targetBefore.releaseCount),
    });
    expect(autoBackupFailed.statusCode).toBe(500);
    expect(autoBackupFailed.json()).toMatchObject({
      error: { code: 'AUTO_BACKUP_FAILED' },
    });

    const unchangedAfterFailure = await getProject(adminCookie, target.id);
    expect(unchangedAfterFailure).toMatchObject({
      id: target.id,
      name: '覆盖目标',
      slug: 'overwrite-tgt',
      status: 'active',
      draftRevision: targetBefore.draftRevision,
      releaseCount: targetBefore.releaseCount,
      iconCount: 1,
    });
    const listAfterFailure = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups',
      headers: { cookie: adminCookie },
    });
    expect(listAfterFailure.json()).toEqual({ autoBackups: [] });
    const oldDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${target.id}/releases/${targetRelease.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(oldDownload.statusCode).toBe(200);
    const oldIcons = sqlite
      .prepare('SELECT slug FROM project_icons WHERE project_id = ?')
      .all(target.id) as Array<{ slug: string }>;
    expect(oldIcons.map((item) => item.slug)).toEqual(['alpha']);
  });

  it('replaces target content, merges unicodes and creates a forced pre-overwrite auto backup', async () => {
    const source = await createProject(adminCookie, {
      name: '覆盖源项目',
      slug: 'overwrite-source',
      description: '源描述',
    });
    const sourceGroup = await createGroup(adminCookie, source.id, '源分组');
    const sourceHome = await importIcon(adminCookie, source.id, 'home', 1, {
      displayName: '首页',
      keywords: ['主页'],
      groupId: sourceGroup.id,
    });
    await importIcon(adminCookie, source.id, 'badge', 2);
    await importIcon(adminCookie, source.id, 'box', 3);
    await importIcon(adminCookie, source.id, 'star', 4);
    const transform = await app.inject({
      method: 'POST',
      url: `/api/projects/${source.id}/icons/${sourceHome.id}/transform`,
      headers: { cookie: adminCookie },
      payload: {
        transform: { scale: 130, offsetX: 0, offsetY: 0, rotate: 0, flipH: false, flipV: false },
        expectedVersion: 1,
      },
    });
    expect(transform.statusCode).toBe(200);
    const sourceRelease = await publishRelease(adminCookie, source.id, 'v1');
    const sourceArchive = await app.inject({
      method: 'POST',
      url: `/api/projects/${source.id}/archive`,
      headers: { cookie: adminCookie },
    });
    expect(sourceArchive.statusCode).toBe(200);
    const sourceBefore = await getProject(adminCookie, source.id);
    const backup = await exportBackupBuffer(adminCookie, source.id);
    const sourceDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${source.id}/releases/${sourceRelease.id}/download`,
      headers: { cookie: adminCookie },
    });
    const sourceReleaseBytes = Buffer.from(sourceDownload.rawPayload);
    const sourceIconRows = sqlite
      .prepare('SELECT id FROM project_icons WHERE project_id = ?')
      .all(source.id) as Array<{ id: string }>;
    const sourceIconIds = new Set(sourceIconRows.map((item) => item.id));

    const target = await createProject(linxiCookie, {
      name: '目标项目',
      slug: 'target-project',
      description: '目标描述',
    });
    await createGroup(linxiCookie, target.id, '目标分组');
    await importIcon(linxiCookie, target.id, 'alpha', 21);
    await importIcon(linxiCookie, target.id, 'beta', 22);
    const targetRelease = await publishRelease(linxiCookie, target.id, 'v1');
    await importIcon(linxiCookie, target.id, 'gamma', 23);
    const targetBefore = await getProject(adminCookie, target.id);
    const targetUnicodes = sqlite
      .prepare(
        'SELECT codepoint, first_slug, allocated_at FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(target.id) as Array<{
      codepoint: number;
      first_slug: string;
      allocated_at: number;
    }>;
    expect(targetUnicodes.map((item) => item.codepoint)).toEqual([0xe001, 0xe002, 0xe003]);

    const overwriteResponse = await importBackup(adminCookie, backup, {
      mode: 'overwrite',
      projectId: target.id,
      expectedDraftRevision: String(targetBefore.draftRevision),
      expectedReleaseCount: String(targetBefore.releaseCount),
    });
    expect(overwriteResponse.statusCode).toBe(200);
    const overwritten = overwriteResponse.json() as ImportBody;
    expect(overwritten.mode).toBe('overwrite');
    expect(overwritten.restoredFromAutoBackupId).toBeNull();
    expect(overwritten.autoBackupId).toBeTruthy();
    expect(overwritten.project).toMatchObject({
      id: target.id,
      name: '覆盖源项目',
      slug: 'overwrite-source',
      status: 'archived',
      creatorId: adminId,
      creatorName: '管理员',
      draftRevision: sourceBefore.draftRevision,
      releaseCount: 1,
      iconCount: 4,
    });

    const targetRow = sqlite
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(target.id) as {
      name: string;
      slug: string;
      description: string;
      status: string;
      draft_revision: number;
      release_count: number;
      latest_release_id: string | null;
    };
    expect(targetRow).toMatchObject({
      name: '覆盖源项目',
      slug: 'overwrite-source',
      description: '源描述',
      status: 'archived',
      draft_revision: sourceBefore.draftRevision,
      release_count: 1,
    });

    const targetGroups = sqlite
      .prepare('SELECT name FROM project_groups WHERE project_id = ?')
      .all(target.id) as Array<{ name: string }>;
    expect(targetGroups.map((item) => item.name)).toEqual(['源分组']);

    const targetIcons = sqlite
      .prepare('SELECT * FROM project_icons WHERE project_id = ? ORDER BY slug')
      .all(target.id) as Array<{
      id: string;
      slug: string;
      transform_json: string;
      updated_by: string | null;
      original_svg: string;
    }>;
    expect(targetIcons.map((item) => item.slug)).toEqual(['badge', 'box', 'home', 'star']);
    for (const icon of targetIcons) {
      expect(sourceIconIds.has(icon.id)).toBe(false);
    }
    const targetHome = targetIcons.find((item) => item.slug === 'home')!;
    expect(JSON.parse(targetHome.transform_json)).toEqual({
      scale: 130,
      offsetX: 0,
      offsetY: 0,
      rotate: 0,
      flipH: false,
      flipV: false,
    });
    expect(targetHome.updated_by).toBe(adminId);

    const targetReleaseRows = sqlite
      .prepare('SELECT * FROM releases WHERE project_id = ?')
      .all(target.id) as Array<{
      id: string;
      version: string;
      zip_rel_path: string;
      zip_sha256: string;
      publisher_id: string | null;
      publisher_name: string;
    }>;
    expect(targetReleaseRows).toHaveLength(1);
    const newRelease = targetReleaseRows[0]!;
    expect(newRelease.version).toBe('v1');
    expect(newRelease.id).not.toBe(sourceRelease.id);
    expect(newRelease.zip_rel_path).toBe(`releases/${target.id}/${newRelease.id}.zip`);
    expect(newRelease.zip_sha256).toBe(sourceRelease.zipSha256);
    expect(newRelease.publisher_id).toBe(adminId);
    expect(newRelease.publisher_name).toBe('管理员');
    expect(targetRow.latest_release_id).toBe(newRelease.id);

    const targetReleaseIcons = sqlite
      .prepare('SELECT * FROM release_icons WHERE project_id = ? ORDER BY slug')
      .all(target.id) as Array<{
      release_id: string;
      draft_icon_id: string;
      slug: string;
    }>;
    expect(targetReleaseIcons.map((item) => item.slug)).toEqual([
      'badge',
      'box',
      'home',
      'star',
    ]);
    for (const releaseIcon of targetReleaseIcons) {
      const draftIcon = targetIcons.find((item) => item.slug === releaseIcon.slug)!;
      expect(releaseIcon.release_id).toBe(newRelease.id);
      expect(releaseIcon.draft_icon_id).toBe(draftIcon.id);
    }

    const mergedUnicodes = sqlite
      .prepare(
        'SELECT codepoint, icon_id, first_slug, allocated_at FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(target.id) as Array<{
      codepoint: number;
      icon_id: string | null;
      first_slug: string;
      allocated_at: number;
    }>;
    expect(mergedUnicodes.map((item) => item.codepoint)).toEqual([
      0xe001, 0xe002, 0xe003, 0xe004,
    ]);
    expect(mergedUnicodes.slice(0, 3).map((item) => item.first_slug)).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    expect(mergedUnicodes.slice(0, 3).map((item) => item.allocated_at)).toEqual(
      targetUnicodes.map((item) => item.allocated_at),
    );
    for (const item of mergedUnicodes.slice(0, 3)) {
      expect(item.icon_id).toBeNull();
    }
    const starIcon = targetIcons.find((item) => item.slug === 'star')!;
    expect(mergedUnicodes[3]).toMatchObject({
      first_slug: 'star',
      icon_id: starIcon.id,
    });

    const releaseDir = path.join(dataDir, 'storage', 'releases', target.id);
    expect(readdirSync(releaseDir)).toEqual([`${newRelease.id}.zip`]);
    expect(existsSync(path.join(releaseDir, `${targetRelease.id}.zip`))).toBe(false);
    const releasesRootEntries = readdirSync(path.join(dataDir, 'storage', 'releases'));
    expect(
      releasesRootEntries.some(
        (name) =>
          name.startsWith(`.staging-${target.id}-`) || name.startsWith(`.prev-${target.id}-`),
      ),
    ).toBe(false);

    const newDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${target.id}/releases/${newRelease.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(newDownload.statusCode).toBe(200);
    expect(Buffer.from(newDownload.rawPayload).equals(sourceReleaseBytes)).toBe(true);

    const autoList = await app.inject({
      method: 'GET',
      url: `/api/admin/auto-backups?kind=project&projectId=${target.id}`,
      headers: { cookie: adminCookie },
    });
    expect(autoList.statusCode).toBe(200);
    const autoBackups = (autoList.json() as { autoBackups: AutoBackupEntryBody[] }).autoBackups;
    expect(autoBackups).toHaveLength(1);
    const autoEntry = autoBackups[0]!;
    expect(autoEntry).toMatchObject({
      id: overwritten.autoBackupId,
      kind: 'project',
      projectId: target.id,
      projectName: '目标项目',
      projectSlug: 'target-project',
      reason: 'overwrite',
      triggeredBy: adminId,
      triggeredByName: '管理员',
      sourceAppVersion: APP_VERSION,
      lastRestoredAt: null,
      restoreCount: 0,
    });
    expect(autoEntry.fileRelPath).toMatch(
      new RegExp(`^projects/${target.id}/\\d+-${autoEntry.id}\\.rinova-project\\.zip$`),
    );
    const autoFilePath = path.join(dataDir, 'auto-backups', autoEntry.fileRelPath);
    expect(existsSync(autoFilePath)).toBe(true);
    const autoFileBytes = readFileSync(autoFilePath);
    expect(autoFileBytes.byteLength).toBe(autoEntry.size);
    expect(sha256Hex(autoFileBytes)).toBe(autoEntry.sha256);
    const autoParsed = parseBackup(autoFileBytes);
    expect(autoParsed.manifest.project.id).toBe(target.id);
    expect(autoParsed.projectData.project.name).toBe('目标项目');
    expect(autoParsed.projectData.icons.map((item) => item.slug).sort()).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    expect(autoParsed.projectData.releases).toHaveLength(1);
    expect(autoParsed.projectData.releases[0]).toMatchObject({
      id: targetRelease.id,
      version: 'v1',
    });

    const indexJson = JSON.parse(
      readFileSync(path.join(dataDir, 'auto-backups', 'index.json'), 'utf8'),
    ) as { version: number; entries: Array<{ id: string }> };
    expect(indexJson.version).toBe(1);
    expect(indexJson.entries.map((item) => item.id)).toEqual([autoEntry.id]);

    const unarchive = await app.inject({
      method: 'POST',
      url: `/api/projects/${target.id}/unarchive`,
      headers: { cookie: adminCookie },
    });
    expect(unarchive.statusCode).toBe(200);
    const extraIcon = await importIcon(linxiCookie, target.id, 'extra', 30);
    expect(extraIcon.unicode).toBe(0xe005);

    const sourceStillThere = await getProject(adminCookie, source.id);
    expect(sourceStillThere).toMatchObject({
      id: source.id,
      name: '覆盖源项目',
      releaseCount: 1,
      iconCount: 4,
    });
  });

  it('rolls back the overwrite and keeps original release files when the database write fails', async () => {
    const source = await createProject(adminCookie, {
      name: '回滚源',
      slug: 'rollback-src',
    });
    await importIcon(adminCookie, source.id, 'home', 1);
    await publishRelease(adminCookie, source.id, 'v1');
    const backup = await exportBackupBuffer(adminCookie, source.id);

    const target = await createProject(linxiCookie, {
      name: '回滚目标',
      slug: 'rollback-tgt',
    });
    await importIcon(linxiCookie, target.id, 'alpha', 20);
    const targetRelease = await publishRelease(linxiCookie, target.id, 'v1');
    const before = await getProject(adminCookie, target.id);
    const oldReleaseFile = path.join(
      dataDir,
      'storage',
      'releases',
      target.id,
      `${targetRelease.id}.zip`,
    );
    expect(existsSync(oldReleaseFile)).toBe(true);
    const iconsBefore = sqlite
      .prepare('SELECT id, slug FROM project_icons WHERE project_id = ? ORDER BY slug')
      .all(target.id);
    const unicodesBefore = sqlite
      .prepare(
        'SELECT codepoint, icon_id FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(target.id);

    sqlite
      .prepare(
        `CREATE TRIGGER fail_target_icons BEFORE INSERT ON project_icons WHEN NEW.project_id = '${target.id}' BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;`,
      )
      .run();
    try {
      const failed = await importBackup(adminCookie, backup, {
        mode: 'overwrite',
        projectId: target.id,
        expectedDraftRevision: String(before.draftRevision),
        expectedReleaseCount: String(before.releaseCount),
      });
      expect(failed.statusCode).toBe(500);
      expect(failed.json()).toMatchObject({ error: { code: 'BACKUP_IMPORT_FAILED' } });
    } finally {
      sqlite.prepare('DROP TRIGGER IF EXISTS fail_target_icons').run();
    }

    const after = await getProject(adminCookie, target.id);
    expect(after).toMatchObject({
      id: target.id,
      name: '回滚目标',
      slug: 'rollback-tgt',
      status: 'active',
      draftRevision: before.draftRevision,
      releaseCount: 1,
      iconCount: 1,
    });
    expect(
      sqlite
        .prepare('SELECT id, slug FROM project_icons WHERE project_id = ? ORDER BY slug')
        .all(target.id),
    ).toEqual(iconsBefore);
    expect(
      sqlite
        .prepare(
          'SELECT codepoint, icon_id FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
        )
        .all(target.id),
    ).toEqual(unicodesBefore);
    expect(existsSync(oldReleaseFile)).toBe(true);
    expect(readdirSync(path.join(dataDir, 'storage', 'releases', target.id))).toEqual([
      `${targetRelease.id}.zip`,
    ]);
    const releasesRootEntries = readdirSync(path.join(dataDir, 'storage', 'releases'));
    expect(
      releasesRootEntries.some(
        (name) =>
          name.startsWith(`.staging-${target.id}-`) || name.startsWith(`.prev-${target.id}-`),
      ),
    ).toBe(false);
    const download = await app.inject({
      method: 'GET',
      url: `/api/projects/${target.id}/releases/${targetRelease.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(download.statusCode).toBe(200);
  });
});

describe('auto backups and restore', () => {
  it('lists auto backups and restores a project with union unicode protection', async () => {
    const source = await createProject(adminCookie, {
      name: '恢复源',
      slug: 'restore-src',
    });
    await importIcon(adminCookie, source.id, 'home', 1);
    await publishRelease(adminCookie, source.id, 'v1');
    const sourceBackup = await exportBackupBuffer(adminCookie, source.id);

    const target = await createProject(linxiCookie, {
      name: '恢复目标',
      slug: 'restore-target',
    });
    await importIcon(linxiCookie, target.id, 'alpha', 1);
    await importIcon(linxiCookie, target.id, 'beta', 2);
    const targetV1 = await publishRelease(linxiCookie, target.id, 'v1');
    await importIcon(linxiCookie, target.id, 'gamma', 3);
    const preOverwrite = await getProject(adminCookie, target.id);
    const preOverwriteRelease = await app.inject({
      method: 'GET',
      url: `/api/projects/${target.id}/releases/${targetV1.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(preOverwriteRelease.statusCode).toBe(200);
    const preOverwriteReleaseBytes = Buffer.from(preOverwriteRelease.rawPayload);
    const preOverwriteIcons = sqlite
      .prepare(
        'SELECT id, slug, unicode, original_svg FROM project_icons WHERE project_id = ? ORDER BY slug',
      )
      .all(target.id);
    const preOverwriteUnicodes = sqlite
      .prepare(
        'SELECT codepoint, first_slug, allocated_at FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(target.id) as Array<{
      codepoint: number;
      first_slug: string;
      allocated_at: number;
    }>;

    const overwrite = await importBackup(adminCookie, sourceBackup, {
      mode: 'overwrite',
      projectId: target.id,
      expectedDraftRevision: String(preOverwrite.draftRevision),
      expectedReleaseCount: String(preOverwrite.releaseCount),
    });
    expect(overwrite.statusCode).toBe(200);
    const overwriteBody = overwrite.json() as ImportBody;
    const preOverwriteAutoBackupId = overwriteBody.autoBackupId!;
    expect(preOverwriteAutoBackupId).toBeTruthy();

    const delta = await importIcon(adminCookie, target.id, 'delta', 99);
    expect(delta.unicode).toBe(0xe004);
    const v2 = await publishRelease(adminCookie, target.id, 'v2');
    expect(v2.version).toBe('v2');

    const listAdmin = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups',
      headers: { cookie: adminCookie },
    });
    expect(listAdmin.statusCode).toBe(200);
    const allEntries = (listAdmin.json() as { autoBackups: AutoBackupEntryBody[] }).autoBackups;
    expect(allEntries.some((entry) => entry.id === preOverwriteAutoBackupId)).toBe(true);
    const filteredList = await app.inject({
      method: 'GET',
      url: `/api/admin/auto-backups?projectId=${target.id}&kind=project`,
      headers: { cookie: adminCookie },
    });
    expect(filteredList.statusCode).toBe(200);
    expect(
      (filteredList.json() as { autoBackups: AutoBackupEntryBody[] }).autoBackups.map(
        (entry) => entry.id,
      ),
    ).toContain(preOverwriteAutoBackupId);

    const memberList = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups',
      headers: { cookie: linxiCookie },
    });
    expect(memberList.statusCode).toBe(403);
    expect(memberList.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    const anonymousList = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups',
    });
    expect(anonymousList.statusCode).toBe(401);
    const invalidQuery = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups?kind=unknown',
      headers: { cookie: adminCookie },
    });
    expect(invalidQuery.statusCode).toBe(400);
    expect(invalidQuery.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const memberRestore = await app.inject({
      method: 'POST',
      url: `/api/admin/auto-backups/${preOverwriteAutoBackupId}/restore`,
      headers: { cookie: linxiCookie },
    });
    expect(memberRestore.statusCode).toBe(403);
    const unknownRestore = await app.inject({
      method: 'POST',
      url: '/api/admin/auto-backups/UNKNOWN-BACKUP/restore',
      headers: { cookie: adminCookie },
    });
    expect(unknownRestore.statusCode).toBe(404);
    expect(unknownRestore.json()).toMatchObject({ error: { code: 'AUTO_BACKUP_NOT_FOUND' } });

    const restoreResponse = await app.inject({
      method: 'POST',
      url: `/api/admin/auto-backups/${preOverwriteAutoBackupId}/restore`,
      headers: { cookie: adminCookie },
    });
    expect(restoreResponse.statusCode).toBe(200);
    const restored = restoreResponse.json() as ImportBody;
    expect(restored.mode).toBe('overwrite');
    expect(restored.restoredFromAutoBackupId).toBe(preOverwriteAutoBackupId);
    expect(restored.autoBackupId).toBeTruthy();
    expect(restored.autoBackupId).not.toBe(preOverwriteAutoBackupId);
    expect(restored.project).toMatchObject({
      id: target.id,
      name: '恢复目标',
      slug: 'restore-target',
      status: 'active',
      draftRevision: preOverwrite.draftRevision,
      releaseCount: 1,
      iconCount: 3,
      latestReleaseId: targetV1.id,
    });

    const restoredIcons = sqlite
      .prepare(
        'SELECT id, slug, unicode, original_svg FROM project_icons WHERE project_id = ? ORDER BY slug',
      )
      .all(target.id);
    expect(restoredIcons).toEqual(preOverwriteIcons);
    const restoredReleases = sqlite
      .prepare('SELECT * FROM releases WHERE project_id = ? ORDER BY seq_no')
      .all(target.id) as Array<{
      id: string;
      version: string;
      publisher_name: string;
      zip_rel_path: string;
    }>;
    expect(restoredReleases).toHaveLength(1);
    const restoredRelease = restoredReleases[0]!;
    expect(restoredRelease.id).toBe(targetV1.id);
    expect(restoredRelease.version).toBe('v1');
    expect(restoredRelease.publisher_name).toBe('林溪');
    expect(restoredRelease.zip_rel_path).toBe(`releases/${target.id}/${targetV1.id}.zip`);
    const restoredDownload = await app.inject({
      method: 'GET',
      url: `/api/projects/${target.id}/releases/${targetV1.id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(restoredDownload.statusCode).toBe(200);
    expect(
      Buffer.from(restoredDownload.rawPayload).equals(preOverwriteReleaseBytes),
    ).toBe(true);
    expect(readdirSync(path.join(dataDir, 'storage', 'releases', target.id))).toEqual([
      `${targetV1.id}.zip`,
    ]);

    const restoredUnicodes = sqlite
      .prepare(
        'SELECT codepoint, icon_id, first_slug, allocated_at FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(target.id) as Array<{
      codepoint: number;
      icon_id: string | null;
      first_slug: string;
      allocated_at: number;
    }>;
    expect(restoredUnicodes.map((item) => item.codepoint)).toEqual([
      0xe001, 0xe002, 0xe003, 0xe004,
    ]);
    expect(restoredUnicodes.slice(0, 3).map((item) => item.first_slug)).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    expect(restoredUnicodes.slice(0, 3).map((item) => item.allocated_at)).toEqual(
      preOverwriteUnicodes.map((item) => item.allocated_at),
    );
    expect(restoredUnicodes[3]).toMatchObject({
      first_slug: 'delta',
      icon_id: null,
    });

    const postRestoreIcon = await importIcon(adminCookie, target.id, 'post', 100);
    expect(postRestoreIcon.unicode).toBe(0xe005);

    const listAfter = await app.inject({
      method: 'GET',
      url: `/api/admin/auto-backups?projectId=${target.id}`,
      headers: { cookie: adminCookie },
    });
    const afterEntries = (listAfter.json() as { autoBackups: AutoBackupEntryBody[] }).autoBackups;
    expect(afterEntries).toHaveLength(2);
    const sourceEntry = afterEntries.find((entry) => entry.id === preOverwriteAutoBackupId)!;
    expect(sourceEntry.restoreCount).toBe(1);
    expect(sourceEntry.lastRestoredAt).toBeGreaterThan(0);
    const forcedEntry = afterEntries.find((entry) => entry.id === restored.autoBackupId)!;
    expect(forcedEntry).toMatchObject({
      kind: 'project',
      projectId: target.id,
      reason: 'restore',
      triggeredBy: adminId,
      triggeredByName: '管理员',
    });
    const forcedFilePath = path.join(dataDir, 'auto-backups', forcedEntry.fileRelPath);
    expect(existsSync(forcedFilePath)).toBe(true);
    const forcedParsed = parseBackup(readFileSync(forcedFilePath));
    expect(forcedParsed.projectData.icons.map((item) => item.slug).sort()).toEqual([
      'delta',
      'home',
    ]);
    expect(forcedParsed.projectData.releases.map((item) => item.version)).toEqual(['v1', 'v2']);

    writeFileSync(forcedFilePath, 'tampered');
    const tamperedRestore = await app.inject({
      method: 'POST',
      url: `/api/admin/auto-backups/${restored.autoBackupId}/restore`,
      headers: { cookie: adminCookie },
    });
    expect(tamperedRestore.statusCode).toBe(400);
    expect(tamperedRestore.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });
  });

  it('returns an empty list when auto backup index.json is corrupted', async () => {
    mkdirSync(path.join(dataDir, 'auto-backups'), { recursive: true });
    writeFileSync(path.join(dataDir, 'auto-backups', 'index.json'), '{broken');
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups',
      headers: { cookie: adminCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ autoBackups: [] });
  });
});

describe('backup upload limits', () => {
  it('rejects backup uploads larger than MAX_UPLOAD_MB with BACKUP_TOO_LARGE', async () => {
    const uploadDir = mkdtempSync(path.join(tmpdir(), 'rinova-backup-limit-'));
    const uploadSqlite = openSqliteDatabase(path.join(uploadDir, 'rinova.db'));
    runMigrations(uploadSqlite);
    const uploadApp = buildApp({
      config: loadConfig({ DATA_DIR: uploadDir, MAX_UPLOAD_MB: '1' }),
      sqlite: uploadSqlite,
      logger: false,
    });
    try {
      await uploadApp.ready();
      const setup = await uploadApp.inject({
        method: 'POST',
        url: '/api/auth/setup',
        payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
      });
      expect(setup.statusCode).toBe(201);
      const cookie = getSessionCookie(setup);
      const big = Buffer.alloc(1024 * 1024 + 64, 1);
      const form = makeMultipartForm({}, {
        field: 'backup',
        filename: 'big.rinova-project.zip',
        contentType: 'application/zip',
        data: big,
      });
      const response = await uploadApp.inject({
        method: 'POST',
        url: '/api/projects/backup/analyze',
        headers: { cookie, ...form.headers },
        payload: form.payload,
      });
      expect(response.statusCode).toBe(413);
      expect(response.json()).toMatchObject({ error: { code: 'BACKUP_TOO_LARGE' } });
    } finally {
      await uploadApp.close();
      if (uploadSqlite.open) {
        uploadSqlite.close();
      }
      rmSync(uploadDir, { recursive: true, force: true });
    }
  });
});
