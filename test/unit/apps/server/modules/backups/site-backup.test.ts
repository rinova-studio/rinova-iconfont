import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  APP_VERSION,
  SITE_BACKUP_DB_PATH,
  SITE_BACKUP_FORMAT,
  SITE_BACKUP_MANIFEST_FILENAME,
  SITE_BACKUP_SCHEMA_VERSION,
  type AutoBackupListResponse,
  type SiteBackupAnalysisResponse,
  type SiteBackupManifest,
  type SiteBackupRestoreResponse,
} from '@rinova/shared';
import { zipSync } from 'fflate';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { initDataDirs, type DataPaths } from '@src/server/storage/paths.js';
import { sha256Hex } from '@src/server/modules/backups/format.js';
import {
  buildSiteBackupArchive,
  packTar,
  parseSiteBackupArchive,
  unpackTar,
} from '@src/server/modules/backups/site-format.js';
import type { SiteBackupHooks } from '@src/server/modules/backups/site-backup.js';

interface TestEnv {
  dataDir: string;
  paths: DataPaths;
  sqlite: SqliteDatabase;
  app: FastifyInstance;
  close(): Promise<void>;
}

interface ProjectBody {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'archived';
  draftRevision: number;
  releaseCount: number;
}

interface IconBody {
  id: string;
  slug: string;
  unicode: number | null;
}

interface ReleaseBody {
  id: string;
  version: string;
  iconCount: number;
}

interface MemberResult {
  id: string;
  cookie: string;
  password: string;
}

const activeEnvs: TestEnv[] = [];

async function createEnv(options: { hooks?: SiteBackupHooks } = {}): Promise<TestEnv> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-site-backup-'));
  const paths = initDataDirs(dataDir);
  const sqlite = openSqliteDatabase(paths.dbFile);
  runMigrations(sqlite);
  const app = buildApp({
    config: loadConfig({ DATA_DIR: dataDir }),
    sqlite,
    logger: false,
    siteBackupHooks: options.hooks,
  });
  await app.ready();
  let closed = false;
  const env: TestEnv = {
    dataDir,
    paths,
    sqlite,
    app,
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      await app.close();
      try {
        app.databaseHolder.closeCurrent();
      } catch {
        void 0;
      }
      if (sqlite.open) {
        sqlite.close();
      }
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
  activeEnvs.push(env);
  return env;
}

afterEach(async () => {
  while (activeEnvs.length > 0) {
    const env = activeEnvs.pop()!;
    try {
      await env.close();
    } catch {
      void 0;
    }
  }
});

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function setupAdmin(
  env: TestEnv,
  username = 'admin',
  displayName = '管理员',
  password = 'secret123',
): Promise<{ id: string; cookie: string }> {
  const response = await env.app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username, displayName, password },
  });
  expect(response.statusCode).toBe(201);
  return {
    id: (response.json() as { user: { id: string } }).user.id,
    cookie: getSessionCookie(response),
  };
}

async function login(
  env: TestEnv,
  username: string,
  password: string,
): Promise<LightMyRequestResponse> {
  return env.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password },
  });
}

async function createMember(
  env: TestEnv,
  adminCookie: string,
  username: string,
  displayName: string,
): Promise<MemberResult> {
  const created = await env.app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: { username, displayName, role: 'member' },
  });
  expect(created.statusCode).toBe(201);
  const body = created.json() as { user: { id: string }; temporaryPassword: string };
  const loggedIn = await login(env, username, body.temporaryPassword);
  expect(loggedIn.statusCode).toBe(200);
  return {
    id: body.user.id,
    cookie: getSessionCookie(loggedIn),
    password: body.temporaryPassword,
  };
}

function makeSvg(seed: number): string {
  const offset = (seed % 20) + 1;
  return `<svg viewBox="0 0 24 24"><path d="M${offset} ${offset} L${offset + 8} ${offset} L${offset + 8} ${offset + 8} L${offset} ${offset + 8} Z" fill="#FF0000"/></svg>`;
}

async function createProject(
  env: TestEnv,
  cookie: string,
  name: string,
  slug: string,
): Promise<ProjectBody> {
  const response = await env.app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie },
    payload: { name, slug, description: '整站恢复测试项目' },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { project: ProjectBody }).project;
}

async function getProject(
  env: TestEnv,
  cookie: string,
  projectId: string,
): Promise<ProjectBody> {
  const response = await env.app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return (response.json() as { project: ProjectBody }).project;
}

async function importIcon(
  env: TestEnv,
  cookie: string,
  projectId: string,
  slug: string,
  seed: number,
  extra: Record<string, unknown> = {},
): Promise<IconBody> {
  const response = await env.app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/imports/commit`,
    headers: { cookie },
    payload: { svg: makeSvg(seed), slug, ...extra },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { icon: IconBody }).icon;
}

async function publishRelease(
  env: TestEnv,
  cookie: string,
  projectId: string,
  version: string,
): Promise<ReleaseBody> {
  const project = await getProject(env, cookie, projectId);
  const response = await env.app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/releases`,
    headers: { cookie },
    payload: { expectedDraftRevision: project.draftRevision, version },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { release: ReleaseBody }).release;
}

function makeMultipartForm(
  fields: Record<string, string>,
  file: { field: string; filename: string; contentType: string; data: Buffer } | null,
): { payload: Buffer; headers: { 'content-type': string } } {
  const boundary = `----RinovaSiteBackupBoundary${Math.random().toString(16).slice(2)}`;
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

async function exportSiteBackup(
  env: TestEnv,
  cookie: string,
): Promise<LightMyRequestResponse> {
  return env.app.inject({
    method: 'POST',
    url: '/api/admin/site-backup/export',
    headers: { cookie },
  });
}

async function exportSiteBackupBuffer(env: TestEnv, cookie: string): Promise<Buffer> {
  const response = await exportSiteBackup(env, cookie);
  expect(response.statusCode).toBe(200);
  return Buffer.from(response.rawPayload);
}

async function analyzeSiteBackup(
  env: TestEnv,
  cookie: string,
  buffer: Buffer,
): Promise<LightMyRequestResponse> {
  const form = makeMultipartForm({}, {
    field: 'backup',
    filename: 'site.rinova-site.tar.gz',
    contentType: 'application/gzip',
    data: buffer,
  });
  return env.app.inject({
    method: 'POST',
    url: '/api/admin/site-backup/analyze',
    headers: { cookie, ...form.headers },
    payload: form.payload,
  });
}

async function restoreSiteBackup(
  env: TestEnv,
  cookie: string,
  buffer: Buffer,
): Promise<LightMyRequestResponse> {
  const form = makeMultipartForm({}, {
    field: 'backup',
    filename: 'site.rinova-site.tar.gz',
    contentType: 'application/gzip',
    data: buffer,
  });
  return env.app.inject({
    method: 'POST',
    url: '/api/admin/site-backup/restore',
    headers: { cookie, ...form.headers },
    payload: form.payload,
  });
}

function tmpSiteRestoreDirs(paths: DataPaths): string[] {
  if (!existsSync(paths.tmpDir)) {
    return [];
  }
  return readdirSync(paths.tmpDir).filter(
    (name) => name.startsWith('site-restore-') || name.startsWith('site-bak-'),
  );
}

function readArchiveEntries(buffer: Buffer): Map<string, Buffer> {
  return unpackTar(gunzipSync(buffer));
}

function listProjectsInArchive(env: TestEnv, buffer: Buffer): string[] {
  const extracted = parseSiteBackupArchive(buffer, env.paths);
  const db = openSqliteDatabase(extracted.dbFile);
  try {
    const rows = db.prepare('SELECT name FROM projects ORDER BY name ASC').all() as Array<{
      name: string;
    }>;
    return rows.map((row) => row.name);
  } finally {
    db.close();
    rmSync(extracted.stagingDir, { recursive: true, force: true });
  }
}

function buildTestSiteArchive(input: {
  dbBytes: Buffer;
  extraFiles?: Record<string, Buffer>;
  manifestMutate?: (manifest: SiteBackupManifest) => Record<string, unknown>;
}): Buffer {
  const files = [
    { path: SITE_BACKUP_DB_PATH, data: input.dbBytes },
    ...Object.entries(input.extraFiles ?? {}).map(([entryPath, data]) => ({
      path: entryPath,
      data,
    })),
  ];
  let manifest: Record<string, unknown> = {
    format: SITE_BACKUP_FORMAT,
    schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
    exportedAt: Date.now(),
    sourceAppVersion: APP_VERSION,
    files: files.map((file) => ({
      path: file.path,
      sha256: sha256Hex(file.data),
      size: file.data.byteLength,
    })),
  };
  if (input.manifestMutate) {
    manifest = input.manifestMutate(manifest as unknown as SiteBackupManifest);
  }
  const tar = packTar([
    {
      path: SITE_BACKUP_MANIFEST_FILENAME,
      data: Buffer.from(JSON.stringify(manifest), 'utf8'),
    },
    ...files,
  ]);
  return gzipSync(tar, { level: 6 });
}

describe('site backup export', () => {
  it('exports a tar.gz archive with manifest hashes and excludes auto-backups/tmp, admin only', async () => {
    const env = await createEnv();
    const admin = await setupAdmin(env);
    const member = await createMember(env, admin.cookie, 'linxi', '林溪');
    const project = await createProject(env, admin.cookie, '导出项目', 'export-project');
    await importIcon(env, admin.cookie, project.id, 'home', 1, { displayName: '首页' });
    writeFileSync(path.join(env.paths.avatarsDir, 'avatar-test.png'), Buffer.from('avatar-bytes'));
    mkdirSync(path.join(env.paths.autoBackupSiteDir), { recursive: true });
    writeFileSync(path.join(env.paths.autoBackupSiteDir, 'ignored.tar.gz'), 'ignored');
    writeFileSync(path.join(env.paths.tmpDir, 'ignored.tmp'), 'ignored');

    const memberExport = await exportSiteBackup(env, member.cookie);
    expect(memberExport.statusCode).toBe(403);
    expect(memberExport.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    const anonymousExport = await env.app.inject({
      method: 'POST',
      url: '/api/admin/site-backup/export',
    });
    expect(anonymousExport.statusCode).toBe(401);

    const response = await exportSiteBackup(env, admin.cookie);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/gzip');
    const disposition = String(response.headers['content-disposition']);
    expect(disposition).toMatch(
      /^attachment; filename="rinova-site-backup-\d{8}T\d{6}Z\.tar\.gz"$/,
    );
    const buffer = Buffer.from(response.rawPayload);
    const expectedSha = sha256Hex(buffer);
    expect(response.headers['x-content-sha256']).toBe(expectedSha);
    expect(response.headers['x-backup-size']).toBe(String(buffer.byteLength));
    expect(tmpSiteRestoreDirs(env.paths)).toEqual([]);

    const entries = readArchiveEntries(buffer);
    const manifest = JSON.parse(
      entries.get(SITE_BACKUP_MANIFEST_FILENAME)!.toString('utf8'),
    ) as SiteBackupManifest;
    expect(manifest.format).toBe(SITE_BACKUP_FORMAT);
    expect(manifest.schemaVersion).toBe(SITE_BACKUP_SCHEMA_VERSION);
    expect(manifest.sourceAppVersion).toBe(APP_VERSION);
    expect(manifest.exportedAt).toBeGreaterThan(0);
    expect(manifest.files.some((file) => file.path === SITE_BACKUP_DB_PATH)).toBe(true);
    expect(manifest.files.some((file) => file.path === 'storage/avatars/avatar-test.png')).toBe(
      true,
    );
    expect([...entries.keys()].some((name) => name.startsWith('auto-backups'))).toBe(false);
    expect([...entries.keys()].some((name) => name.startsWith('tmp'))).toBe(false);
    for (const manifestFile of manifest.files) {
      const data = entries.get(manifestFile.path);
      expect(data).toBeDefined();
      expect(data!.byteLength).toBe(manifestFile.size);
      expect(sha256Hex(data!)).toBe(manifestFile.sha256);
    }

    const projectsResponse = await env.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: admin.cookie },
    });
    expect(projectsResponse.statusCode).toBe(200);
    expect((projectsResponse.json() as { projects: ProjectBody[] }).projects).toHaveLength(1);
  });
});

describe('site backup analyze', () => {
  it('returns backup metadata, counts, projects and current summary', async () => {
    const env = await createEnv();
    const admin = await setupAdmin(env);
    await createMember(env, admin.cookie, 'linxi', '林溪');
    const project = await createProject(env, admin.cookie, '分析项目', 'analyze-project');
    await importIcon(env, admin.cookie, project.id, 'home', 1);
    const release = await publishRelease(env, admin.cookie, project.id, 'v1');
    const backup = await exportSiteBackupBuffer(env, admin.cookie);

    const response = await analyzeSiteBackup(env, admin.cookie, backup);
    expect(response.statusCode).toBe(200);
    const body = response.json() as SiteBackupAnalysisResponse;
    expect(body.backupMeta).toMatchObject({
      format: SITE_BACKUP_FORMAT,
      schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
      sourceAppVersion: APP_VERSION,
    });
    expect(body.backupMeta.exportedAt).toBeGreaterThan(0);
    expect(body.counts).toMatchObject({
      users: 2,
      projects: 1,
      releases: 1,
      icons: 1,
      storageFiles: expect.any(Number),
    });
    expect(body.projects).toEqual([
      {
        id: project.id,
        name: '分析项目',
        slug: 'analyze-project',
        status: 'active',
        iconCount: 1,
        releaseCount: 1,
      },
    ]);
    expect(release.version).toBe('v1');
    expect(body.currentInitialized).toBe(true);
    expect(body.currentSummary.initialized).toBe(true);
    expect(body.currentSummary.counts).toMatchObject({ users: 2, projects: 1, releases: 1 });
    expect(body.currentSummary.projects).toEqual([
      { id: project.id, name: '分析项目', slug: 'analyze-project', status: 'active' },
    ]);
    expect(tmpSiteRestoreDirs(env.paths)).toEqual([]);
  });

  it('rejects business ZIP, project backup, corrupted/tampered archives, unsupported schema and missing admin without touching the site', async () => {
    const env = await createEnv();
    const admin = await setupAdmin(env);
    const member = await createMember(env, admin.cookie, 'linxi', '林溪');
    const project = await createProject(env, admin.cookie, '保留项目', 'keep-project');
    await importIcon(env, admin.cookie, project.id, 'home', 1);
    const validBackup = await exportSiteBackupBuffer(env, admin.cookie);

    const memberAnalyze = await analyzeSiteBackup(env, member.cookie, validBackup);
    expect(memberAnalyze.statusCode).toBe(403);
    const memberRestore = await restoreSiteBackup(env, member.cookie, validBackup);
    expect(memberRestore.statusCode).toBe(403);
    const emptyForm = makeMultipartForm({}, null);
    const missingFile = await env.app.inject({
      method: 'POST',
      url: '/api/admin/site-backup/analyze',
      headers: { cookie: admin.cookie, ...emptyForm.headers },
      payload: emptyForm.payload,
    });
    expect(missingFile.statusCode).toBe(400);
    expect(missingFile.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const businessZip = Buffer.from(
      zipSync({ 'manifest.json': new Uint8Array(Buffer.from('{"name":"release"}')) }),
    );
    const businessResponse = await analyzeSiteBackup(env, admin.cookie, businessZip);
    expect(businessResponse.statusCode).toBe(400);
    expect(businessResponse.json()).toMatchObject({
      error: { code: 'INVALID_BACKUP_FORMAT' },
    });

    const projectBackupResponse = await env.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/backup/export`,
      headers: { cookie: admin.cookie },
    });
    expect(projectBackupResponse.statusCode).toBe(200);
    const projectBackup = Buffer.from(projectBackupResponse.rawPayload);
    const projectMisuse = await analyzeSiteBackup(env, admin.cookie, projectBackup);
    expect(projectMisuse.statusCode).toBe(400);
    expect(projectMisuse.json()).toMatchObject({
      error: { code: 'INVALID_BACKUP_FORMAT' },
    });

    const corrupted = validBackup.subarray(0, Math.min(32, validBackup.length));
    const corruptedResponse = await analyzeSiteBackup(env, admin.cookie, corrupted);
    expect(corruptedResponse.statusCode).toBe(400);
    expect(corruptedResponse.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });

    const entries = readArchiveEntries(validBackup);
    const manifest = JSON.parse(
      entries.get(SITE_BACKUP_MANIFEST_FILENAME)!.toString('utf8'),
    ) as SiteBackupManifest;
    const tamperedManifest: SiteBackupManifest = {
      ...manifest,
      files: manifest.files.map((file) =>
        file.path === SITE_BACKUP_DB_PATH ? { ...file, sha256: '0'.repeat(64) } : file,
      ),
    };
    const tamperedEntries: Array<{ path: string; data: Buffer }> = [
      {
        path: SITE_BACKUP_MANIFEST_FILENAME,
        data: Buffer.from(JSON.stringify(tamperedManifest), 'utf8'),
      },
    ];
    for (const [entryPath, data] of entries) {
      if (entryPath !== SITE_BACKUP_MANIFEST_FILENAME) {
        tamperedEntries.push({ path: entryPath, data });
      }
    }
    const tamperedResponse = await analyzeSiteBackup(
      env,
      admin.cookie,
      gzipSync(packTar(tamperedEntries)),
    );
    expect(tamperedResponse.statusCode).toBe(400);
    expect(tamperedResponse.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });

    const unsupported = buildTestSiteArchive({
      dbBytes: readArchiveEntries(validBackup).get(SITE_BACKUP_DB_PATH)!,
      manifestMutate: (current) => ({ ...current, schemaVersion: 2 }),
    });
    const unsupportedResponse = await analyzeSiteBackup(env, admin.cookie, unsupported);
    expect(unsupportedResponse.statusCode).toBe(400);
    expect(unsupportedResponse.json()).toMatchObject({
      error: { code: 'BACKUP_UNSUPPORTED_SCHEMA' },
    });

    const notDatabase = buildTestSiteArchive({ dbBytes: Buffer.from('not-a-sqlite-file') });
    const notDatabaseResponse = await analyzeSiteBackup(env, admin.cookie, notDatabase);
    expect(notDatabaseResponse.statusCode).toBe(400);
    expect(notDatabaseResponse.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });

    const memberOnlyRoot = mkdtempSync(path.join(tmpdir(), 'rinova-site-noadmin-'));
    const memberOnlyPaths = initDataDirs(memberOnlyRoot);
    const memberOnlySqlite = openSqliteDatabase(memberOnlyPaths.dbFile);
    try {
      runMigrations(memberOnlySqlite);
      memberOnlySqlite
        .prepare(
          `INSERT INTO users (id, username, password_hash, display_name, role, is_active, created_at, updated_at)
           VALUES ('member-1', 'member', 'hash', '成员', 'member', 1, 1, 1)`,
        )
        .run();
      const built = await buildSiteBackupArchive({
        paths: memberOnlyPaths,
        sqlite: memberOnlySqlite,
        now: Date.now(),
      });
      const noAdminResponse = await analyzeSiteBackup(env, admin.cookie, built.buffer);
      expect(noAdminResponse.statusCode).toBe(400);
      expect(noAdminResponse.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });
    } finally {
      if (memberOnlySqlite.open) {
        memberOnlySqlite.close();
      }
      rmSync(memberOnlyRoot, { recursive: true, force: true });
    }

    const projectsResponse = await env.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: admin.cookie },
    });
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects.map((item) => item.id)).toEqual([project.id]);
    expect(tmpSiteRestoreDirs(env.paths)).toEqual([]);
  });
});

describe('site backup restore', () => {
  it('restores to a fresh deployment with maintenance lock, scheduler stop/start and backup admin login', async () => {
    const source = await createEnv();
    const sourceAdmin = await setupAdmin(source);
    const linxi = await createMember(source, sourceAdmin.cookie, 'linxi', '林溪');
    const chenmo = await createMember(source, sourceAdmin.cookie, 'chenmo', '陈默');
    const disabledResponse = await source.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${chenmo.id}/status`,
      headers: { cookie: sourceAdmin.cookie },
      payload: { isActive: false },
    });
    expect(disabledResponse.statusCode).toBe(200);
    const project = await createProject(source, sourceAdmin.cookie, '源项目', 'source-project');
    await importIcon(source, sourceAdmin.cookie, project.id, 'home', 1, {
      displayName: '首页',
      keywords: ['主页'],
    });
    const release = await publishRelease(source, sourceAdmin.cookie, project.id, 'v1');
    const archiveResponse = await source.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/archive`,
      headers: { cookie: sourceAdmin.cookie },
    });
    expect(archiveResponse.statusCode).toBe(200);
    writeFileSync(
      path.join(source.paths.avatarsDir, 'avatar-source.png'),
      Buffer.from('source-avatar'),
    );
    const releaseDownload = await source.app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/releases/${release.id}/download`,
      headers: { cookie: sourceAdmin.cookie },
    });
    expect(releaseDownload.statusCode).toBe(200);
    const releaseBytes = Buffer.from(releaseDownload.rawPayload);
    const backup = await exportSiteBackupBuffer(source, sourceAdmin.cookie);

    const events: string[] = [];
    let target: TestEnv;
    let targetAdminCookie = '';
    const hooks: SiteBackupHooks = {
      afterMaintenanceEnabled: async () => {
        events.push('maintenance:on');
        const health = await target.app.inject({ method: 'GET', url: '/api/health' });
        events.push(`health:${health.statusCode}`);
        const blocked = await target.app.inject({
          method: 'GET',
          url: '/api/projects',
          headers: { cookie: targetAdminCookie },
        });
        events.push(
          `projects:${blocked.statusCode}:${(blocked.json() as { error?: { code?: string } }).error?.code ?? ''}`,
        );
        const statusBlocked = await target.app.inject({
          method: 'GET',
          url: '/api/auth/status',
        });
        events.push(
          `status:${statusBlocked.statusCode}:${(statusBlocked.json() as { error?: { code?: string } }).error?.code ?? ''}`,
        );
        const page = await target.app.inject({ method: 'POST', url: '/not-api' });
        events.push(`page:${page.statusCode}`);
      },
      onSchedulerStopped: () => events.push('scheduler:stop'),
      onSchedulerStarted: () => events.push('scheduler:start'),
    };
    target = await createEnv({ hooks });
    const targetAdmin = await setupAdmin(target, 'root', '目标管理员', 'target12345');
    targetAdminCookie = targetAdmin.cookie;
    await createProject(target, targetAdmin.cookie, '目标旧项目', 'target-old');
    writeFileSync(
      path.join(target.paths.avatarsDir, 'target-only.png'),
      Buffer.from('target-avatar'),
    );

    const restoreResponse = await restoreSiteBackup(target, targetAdmin.cookie, backup);
    expect(restoreResponse.statusCode).toBe(200);
    const restoreBody = restoreResponse.json() as SiteBackupRestoreResponse;
    expect(restoreBody.restored).toBe(true);
    expect(restoreBody.autoBackupId).toEqual(expect.any(String));
    expect(restoreBody.restoredFromAutoBackupId).toBeNull();
    expect(restoreBody.backupMeta.format).toBe(SITE_BACKUP_FORMAT);
    expect(restoreBody.backupMeta.schemaVersion).toBe(SITE_BACKUP_SCHEMA_VERSION);
    expect(restoreBody.projectCount).toBe(1);
    expect(restoreBody.counts).toMatchObject({
      users: 3,
      projects: 1,
      releases: 1,
      icons: 1,
      storageFiles: expect.any(Number),
    });

    expect(events).toContain('scheduler:stop');
    expect(events).toContain('maintenance:on');
    expect(events).toContain('health:200');
    expect(events).toContain('projects:503:SITE_RESTORING');
    expect(events).toContain('status:503:SITE_RESTORING');
    expect(events).toContain('page:404');
    expect(events[events.length - 1]).toBe('scheduler:start');

    const healthAfter = await target.app.inject({ method: 'GET', url: '/api/health' });
    expect(healthAfter.statusCode).toBe(200);
    const oldCookieAfter = await target.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: targetAdmin.cookie },
    });
    expect(oldCookieAfter.statusCode).toBe(401);
    const oldAdminLogin = await login(target, 'root', 'target12345');
    expect(oldAdminLogin.statusCode).toBe(401);

    const restoredLogin = await login(target, 'admin', 'secret123');
    expect(restoredLogin.statusCode).toBe(200);
    const restoredCookie = getSessionCookie(restoredLogin);
    const linxiLogin = await login(target, 'linxi', linxi.password);
    expect(linxiLogin.statusCode).toBe(200);
    const disabledLogin = await login(target, 'chenmo', chenmo.password);
    expect(disabledLogin.statusCode).toBe(403);
    expect(disabledLogin.json()).toMatchObject({ error: { code: 'ACCOUNT_DISABLED' } });

    const projectsResponse = await target.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: restoredCookie },
    });
    expect(projectsResponse.statusCode).toBe(200);
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      id: project.id,
      name: '源项目',
      slug: 'source-project',
      status: 'archived',
    });
    const renameArchived = await target.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: restoredCookie },
      payload: { name: '改名失败' },
    });
    expect(renameArchived.statusCode).toBe(403);
    expect(renameArchived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const restoredDownload = await target.app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/releases/${release.id}/download`,
      headers: { cookie: restoredCookie },
    });
    expect(restoredDownload.statusCode).toBe(200);
    expect(Buffer.from(restoredDownload.rawPayload).equals(releaseBytes)).toBe(true);

    expect(
      readFileSync(path.join(target.paths.avatarsDir, 'avatar-source.png'), 'utf8'),
    ).toBe('source-avatar');
    expect(existsSync(path.join(target.paths.avatarsDir, 'target-only.png'))).toBe(false);
    expect(
      existsSync(path.join(target.paths.releasesDir, project.id, `${release.id}.zip`)),
    ).toBe(true);

    const autoBackupList = await target.app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups?kind=site',
      headers: { cookie: restoredCookie },
    });
    expect(autoBackupList.statusCode).toBe(200);
    const autoBackups = (autoBackupList.json() as AutoBackupListResponse).autoBackups;
    expect(autoBackups).toHaveLength(1);
    const autoEntry = autoBackups[0]!;
    expect(autoEntry).toMatchObject({
      id: restoreBody.autoBackupId,
      kind: 'site',
      projectId: null,
      projectName: null,
      projectSlug: null,
      reason: 'restore',
      triggeredBy: targetAdmin.id,
      triggeredByName: '目标管理员',
      sourceAppVersion: APP_VERSION,
      schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
    });
    expect(autoEntry.fileRelPath.startsWith('site/')).toBe(true);
    expect(autoEntry.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(autoEntry.dbSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(autoEntry.dbSize).toBeGreaterThan(0);
    const autoFilePath = path.join(target.paths.autoBackupsDir, autoEntry.fileRelPath);
    expect(existsSync(autoFilePath)).toBe(true);
    const autoBuffer = readFileSync(autoFilePath);
    expect(sha256Hex(autoBuffer)).toBe(autoEntry.sha256);
    expect(listProjectsInArchive(target, autoBuffer)).toEqual(['目标旧项目']);
    expect(tmpSiteRestoreDirs(target.paths)).toEqual([]);
  });

  it('restores to an existing deployment with forced auto backup and preserves unicode union per project id', async () => {
    const env = await createEnv();
    const admin = await setupAdmin(env);
    const project = await createProject(env, admin.cookie, '项目P', 'project-p');
    const alpha = await importIcon(env, admin.cookie, project.id, 'alpha', 1);
    expect(alpha.unicode).toBe(0xe001);
    writeFileSync(path.join(env.paths.avatarsDir, 'before.png'), Buffer.from('before-avatar'));
    const oldBackup = await exportSiteBackupBuffer(env, admin.cookie);

    const beta = await importIcon(env, admin.cookie, project.id, 'beta', 2);
    const gamma = await importIcon(env, admin.cookie, project.id, 'gamma', 3);
    expect(beta.unicode).toBe(0xe002);
    expect(gamma.unicode).toBe(0xe003);
    const beforeRestoreUnicodes = env.sqlite
      .prepare(
        'SELECT codepoint, first_slug, allocated_at FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(project.id) as Array<{ codepoint: number; first_slug: string; allocated_at: number }>;
    expect(beforeRestoreUnicodes.map((row) => row.codepoint)).toEqual([0xe001, 0xe002, 0xe003]);
    await createProject(env, admin.cookie, '项目Q', 'project-q');
    writeFileSync(path.join(env.paths.avatarsDir, 'after.png'), Buffer.from('after-avatar'));

    const restoreResponse = await restoreSiteBackup(env, admin.cookie, oldBackup);
    expect(restoreResponse.statusCode).toBe(200);
    const restoreBody = restoreResponse.json() as SiteBackupRestoreResponse;
    expect(restoreBody.restored).toBe(true);
    expect(restoreBody.autoBackupId).toEqual(expect.any(String));
    expect(restoreBody.projectCount).toBe(1);
    expect(restoreBody.counts.projects).toBe(1);
    expect(restoreBody.counts.icons).toBe(1);

    const restoredLogin = await login(env, 'admin', 'secret123');
    expect(restoredLogin.statusCode).toBe(200);
    const cookie = getSessionCookie(restoredLogin);
    const projectsResponse = await env.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie },
    });
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects.map((item) => item.name)).toEqual(['项目P']);

    const currentSqlite = env.app.databaseHolder.getCurrent().sqlite;
    const restoredUnicodes = currentSqlite
      .prepare(
        'SELECT codepoint, icon_id, first_slug, allocated_at FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(project.id) as Array<{
      codepoint: number;
      icon_id: string | null;
      first_slug: string;
      allocated_at: number;
    }>;
    expect(restoredUnicodes.map((row) => row.codepoint)).toEqual([0xe001, 0xe002, 0xe003]);
    expect(restoredUnicodes[0]!.icon_id).not.toBeNull();
    expect(restoredUnicodes[1]).toMatchObject({
      icon_id: null,
      first_slug: beforeRestoreUnicodes[1]!.first_slug,
      allocated_at: beforeRestoreUnicodes[1]!.allocated_at,
    });
    expect(restoredUnicodes[2]).toMatchObject({
      icon_id: null,
      first_slug: beforeRestoreUnicodes[2]!.first_slug,
      allocated_at: beforeRestoreUnicodes[2]!.allocated_at,
    });

    const nextIcon = await importIcon(env, cookie, project.id, 'delta', 4);
    expect(nextIcon.unicode).toBe(0xe004);

    expect(readFileSync(path.join(env.paths.avatarsDir, 'before.png'), 'utf8')).toBe(
      'before-avatar',
    );
    expect(existsSync(path.join(env.paths.avatarsDir, 'after.png'))).toBe(false);

    const autoList = await env.app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups?kind=site',
      headers: { cookie },
    });
    expect(autoList.statusCode).toBe(200);
    const entries = (autoList.json() as AutoBackupListResponse).autoBackups;
    expect(entries).toHaveLength(1);
    const autoEntry = entries[0]!;
    expect(autoEntry.kind).toBe('site');
    expect(autoEntry.id).toBe(restoreBody.autoBackupId);
    expect(autoEntry.reason).toBe('restore');
    expect(autoEntry.triggeredBy).toBe(admin.id);
    const autoPath = path.join(env.paths.autoBackupsDir, autoEntry.fileRelPath);
    expect(existsSync(autoPath)).toBe(true);
    expect(listProjectsInArchive(env, readFileSync(autoPath))).toEqual(['项目P', '项目Q']);
    expect(tmpSiteRestoreDirs(env.paths)).toEqual([]);
  });

  it('restores original site from a site auto backup with another forced backup and unicode union', async () => {
    const env = await createEnv();
    const admin = await setupAdmin(env);
    const project = await createProject(env, admin.cookie, '项目P', 'project-p');
    const alpha = await importIcon(env, admin.cookie, project.id, 'alpha', 1);
    expect(alpha.unicode).toBe(0xe001);
    writeFileSync(path.join(env.paths.avatarsDir, 'before.png'), Buffer.from('before-avatar'));
    const originalBackup = await exportSiteBackupBuffer(env, admin.cookie);

    const beta = await importIcon(env, admin.cookie, project.id, 'beta', 2);
    const gamma = await importIcon(env, admin.cookie, project.id, 'gamma', 3);
    expect(beta.unicode).toBe(0xe002);
    expect(gamma.unicode).toBe(0xe003);
    await createProject(env, admin.cookie, '项目Q', 'project-q');
    writeFileSync(path.join(env.paths.avatarsDir, 'after.png'), Buffer.from('after-avatar'));

    const firstRestore = await restoreSiteBackup(env, admin.cookie, originalBackup);
    expect(firstRestore.statusCode).toBe(200);
    const firstBody = firstRestore.json() as SiteBackupRestoreResponse;
    const firstAutoId = firstBody.autoBackupId!;
    expect(firstAutoId).toEqual(expect.any(String));

    const loginAfterFirst = await login(env, 'admin', 'secret123');
    const cookieAfterFirst = getSessionCookie(loginAfterFirst);
    const delta = await importIcon(env, cookieAfterFirst, project.id, 'delta', 4);
    expect(delta.unicode).toBe(0xe004);
    writeFileSync(path.join(env.paths.avatarsDir, 'new-after-restore.png'), Buffer.from('new'));

    const restoreAuto = await env.app.inject({
      method: 'POST',
      url: `/api/admin/auto-backups/${firstAutoId}/restore`,
      headers: { cookie: cookieAfterFirst },
    });
    expect(restoreAuto.statusCode).toBe(200);
    const secondBody = restoreAuto.json() as SiteBackupRestoreResponse;
    expect(secondBody.restored).toBe(true);
    expect(secondBody.restoredFromAutoBackupId).toBe(firstAutoId);
    expect(secondBody.autoBackupId).toEqual(expect.any(String));
    expect(secondBody.autoBackupId).not.toBe(firstAutoId);
    expect(secondBody.projectCount).toBe(2);

    const loginAfterSecond = await login(env, 'admin', 'secret123');
    expect(loginAfterSecond.statusCode).toBe(200);
    const cookieAfterSecond = getSessionCookie(loginAfterSecond);
    const projectsResponse = await env.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: cookieAfterSecond },
    });
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects.map((item) => item.name).sort()).toEqual(['项目P', '项目Q']);
    expect(
      readFileSync(path.join(env.paths.avatarsDir, 'after.png'), 'utf8'),
    ).toBe('after-avatar');
    expect(existsSync(path.join(env.paths.avatarsDir, 'new-after-restore.png'))).toBe(false);

    const currentSqlite = env.app.databaseHolder.getCurrent().sqlite;
    const unicodeRows = currentSqlite
      .prepare(
        'SELECT codepoint, icon_id FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(project.id) as Array<{ codepoint: number; icon_id: string | null }>;
    expect(unicodeRows.map((row) => row.codepoint)).toEqual([
      0xe001, 0xe002, 0xe003, 0xe004,
    ]);
    expect(unicodeRows[3]!.icon_id).toBeNull();

    const epsilon = await importIcon(env, cookieAfterSecond, project.id, 'epsilon', 5);
    expect(epsilon.unicode).toBe(0xe005);

    const autoList = await env.app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups?kind=site',
      headers: { cookie: cookieAfterSecond },
    });
    const entries = (autoList.json() as AutoBackupListResponse).autoBackups;
    expect(entries).toHaveLength(2);
    const restoredSource = entries.find((entry) => entry.id === firstAutoId)!;
    expect(restoredSource.restoreCount).toBe(1);
    expect(restoredSource.lastRestoredAt).toEqual(expect.any(Number));
    const secondForced = entries.find((entry) => entry.id === secondBody.autoBackupId)!;
    expect(secondForced.kind).toBe('site');
    expect(secondForced.projectId).toBeNull();
    expect(existsSync(path.join(env.paths.autoBackupsDir, secondForced.fileRelPath))).toBe(true);

    const tamperedPath = path.join(env.paths.autoBackupsDir, restoredSource.fileRelPath);
    writeFileSync(tamperedPath, 'tampered-auto-backup');
    const tamperedRestore = await env.app.inject({
      method: 'POST',
      url: `/api/admin/auto-backups/${firstAutoId}/restore`,
      headers: { cookie: cookieAfterSecond },
    });
    expect(tamperedRestore.statusCode).toBe(400);
    expect(tamperedRestore.json()).toMatchObject({ error: { code: 'BACKUP_CORRUPTED' } });
  });
});

describe('site backup restore failures and rollback', () => {
  async function createSourceBackup(name: string): Promise<{ env: TestEnv; buffer: Buffer }> {
    const source = await createEnv();
    const admin = await setupAdmin(source);
    const project = await createProject(source, admin.cookie, name, 'source-backup-project');
    await importIcon(source, admin.cookie, project.id, 'home', 1);
    const buffer = await exportSiteBackupBuffer(source, admin.cookie);
    return { env: source, buffer };
  }

  it('aborts restore and keeps the original site usable when pre-restore auto backup fails', async () => {
    const source = await createSourceBackup('备份来源项目');
    const events: string[] = [];
    const hooks: SiteBackupHooks = {
      beforeAutoBackup: () => {
        throw new Error('磁盘已满');
      },
      onSchedulerStopped: () => events.push('scheduler:stop'),
      onSchedulerStarted: () => events.push('scheduler:start'),
    };
    const target = await createEnv({ hooks });
    const admin = await setupAdmin(target);
    const project = await createProject(target, admin.cookie, '原站项目', 'original-project');
    writeFileSync(path.join(target.paths.avatarsDir, 'keep.png'), Buffer.from('keep-avatar'));

    const response = await restoreSiteBackup(target, admin.cookie, source.buffer);
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'AUTO_BACKUP_FAILED' } });
    expect(events).toContain('scheduler:stop');
    expect(events[events.length - 1]).toBe('scheduler:start');

    const health = await target.app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    const projectsResponse = await target.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: admin.cookie },
    });
    expect(projectsResponse.statusCode).toBe(200);
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects.map((item) => item.id)).toEqual([project.id]);
    expect(readFileSync(path.join(target.paths.avatarsDir, 'keep.png'), 'utf8')).toBe(
      'keep-avatar',
    );
    const autoList = await target.app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups?kind=site',
      headers: { cookie: admin.cookie },
    });
    expect((autoList.json() as AutoBackupListResponse).autoBackups).toEqual([]);
    expect(tmpSiteRestoreDirs(target.paths)).toEqual([]);
    await source.env.close();
  });

  it('rolls back db and storage directories when a swap rename fails', async () => {
    const source = await createSourceBackup('恢复来源项目');
    let target: TestEnv;
    let renameCalls = 0;
    const hooks: SiteBackupHooks = {
      rename: (from, to) => {
        renameCalls += 1;
        if (to === target.paths.dbDir) {
          throw new Error('injected rename failure');
        }
        renameSync(from, to);
      },
    };
    target = await createEnv({ hooks });
    const admin = await setupAdmin(target);
    const project = await createProject(target, admin.cookie, '原站项目', 'original-project');
    writeFileSync(path.join(target.paths.avatarsDir, 'keep.png'), Buffer.from('keep-avatar'));

    const response = await restoreSiteBackup(target, admin.cookie, source.buffer);
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'BACKUP_RESTORE_FAILED' } });
    expect(renameCalls).toBeGreaterThanOrEqual(3);

    const projectsResponse = await target.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: admin.cookie },
    });
    expect(projectsResponse.statusCode).toBe(200);
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects.map((item) => item.id)).toEqual([project.id]);
    expect(readFileSync(path.join(target.paths.avatarsDir, 'keep.png'), 'utf8')).toBe(
      'keep-avatar',
    );
    expect(existsSync(path.join(target.paths.root, 'db.prev'))).toBe(false);
    expect(existsSync(path.join(target.paths.root, 'storage.prev'))).toBe(false);
    expect(existsSync(path.join(target.paths.root, '.restore-state.json'))).toBe(false);
    expect(tmpSiteRestoreDirs(target.paths)).toEqual([]);
    const autoList = await target.app.inject({
      method: 'GET',
      url: '/api/admin/auto-backups?kind=site',
      headers: { cookie: admin.cookie },
    });
    expect((autoList.json() as AutoBackupListResponse).autoBackups).toHaveLength(1);
    await source.env.close();
  });

  it('rolls back directories when opening the restored database fails', async () => {
    const source = await createSourceBackup('恢复来源项目');
    const hooks: SiteBackupHooks = {
      openDatabase: () => {
        throw new Error('injected database open failure');
      },
    };
    const target = await createEnv({ hooks });
    const admin = await setupAdmin(target);
    const project = await createProject(target, admin.cookie, '原站项目', 'original-project');
    writeFileSync(path.join(target.paths.avatarsDir, 'keep.png'), Buffer.from('keep-avatar'));

    const response = await restoreSiteBackup(target, admin.cookie, source.buffer);
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'BACKUP_RESTORE_FAILED' } });

    const health = await target.app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    const projectsResponse = await target.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: admin.cookie },
    });
    expect(projectsResponse.statusCode).toBe(200);
    const projects = (projectsResponse.json() as { projects: ProjectBody[] }).projects;
    expect(projects.map((item) => item.id)).toEqual([project.id]);
    expect(readFileSync(path.join(target.paths.avatarsDir, 'keep.png'), 'utf8')).toBe(
      'keep-avatar',
    );
    expect(existsSync(path.join(target.paths.root, 'db.prev'))).toBe(false);
    expect(existsSync(path.join(target.paths.root, 'storage.prev'))).toBe(false);
    expect(existsSync(path.join(target.paths.root, '.restore-state.json'))).toBe(false);
    expect(tmpSiteRestoreDirs(target.paths)).toEqual([]);
    await source.env.close();
  });
});
