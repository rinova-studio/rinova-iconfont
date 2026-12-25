import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

interface ProjectBody {
  project: {
    id: string;
    name: string;
    status: 'active' | 'archived';
    isPublishing: boolean;
    updatedAt: number;
    draftRevision: number;
  };
}

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let memberCookie: string;
let otherCookie: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function createMember(username: string, displayName: string): Promise<{ id: string; cookie: string }> {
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

async function createProject(cookie: string, name = '归档测试项目'): Promise<ProjectBody['project']> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie },
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as ProjectBody).project;
}

async function archiveProject(projectId: string, cookie = memberCookie) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/archive`,
    headers: { cookie },
  });
}

async function unarchiveProject(projectId: string, cookie = memberCookie) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/unarchive`,
    headers: { cookie },
  });
}

async function deleteProject(projectId: string, cookie = adminCookie, payload: unknown = {}) {
  return app.inject({
    method: 'DELETE',
    url: `/api/projects/${projectId}`,
    headers: { cookie },
    payload: payload as Record<string, unknown>,
  });
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-archive-'));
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
  memberCookie = (await createMember('linxi', '林溪')).cookie;
  otherCookie = (await createMember('chenmo', '陈默')).cookie;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('project archive and permanent delete', () => {
  it('allows creator or admin to archive/unarchive and enforces read-only state', async () => {
    const project = await createProject(memberCookie);
    const importResponse = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/imports/commit`,
      headers: { cookie: memberCookie },
      payload: { svg: '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/></svg>', slug: 'home' },
    });
    expect(importResponse.statusCode).toBe(201);

    const forbidden = await archiveProject(project.id, otherCookie);
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });

    const archived = await archiveProject(project.id, memberCookie);
    expect(archived.statusCode).toBe(200);
    const archivedProject = (archived.json() as ProjectBody).project;
    expect(archivedProject).toMatchObject({ status: 'archived', draftRevision: 1 });
    expect(archivedProject.updatedAt).toBeGreaterThanOrEqual(project.updatedAt);

    const idempotentArchive = await archiveProject(project.id, adminCookie);
    expect(idempotentArchive.statusCode).toBe(200);
    expect((idempotentArchive.json() as ProjectBody).project.updatedAt).toBe(archivedProject.updatedAt);

    const read = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: { cookie: otherCookie },
    });
    expect(read.statusCode).toBe(200);
    expect((read.json() as ProjectBody).project.status).toBe('archived');

    const rename = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: memberCookie },
      payload: { name: '归档后改名' },
    });
    expect(rename.statusCode).toBe(403);
    expect(rename.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const importArchived = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/imports/commit`,
      headers: { cookie: memberCookie },
      payload: { svg: '<svg viewBox="0 0 24 24"><path d="M4 4 L14 4 L14 14 L4 14 Z" fill="#00AA00"/></svg>', slug: 'box' },
    });
    expect(importArchived.statusCode).toBe(403);
    expect(importArchived.json()).toMatchObject({ error: { code: 'PROJECT_ARCHIVED' } });

    const fontConfig = await app.inject({
      method: 'PUT',
      url: `/api/projects/${project.id}/font-config`,
      headers: { cookie: memberCookie },
      payload: {
        fontName: 'iconfont',
        baseClass: 'iconfont',
        prefix: 'icon-',
        fontDir: 'fonts/',
        fileName: 'iconfont',
        formats: ['woff2'],
      },
    });
    expect(fontConfig.statusCode).toBe(403);

    const forbiddenUnarchive = await unarchiveProject(project.id, otherCookie);
    expect(forbiddenUnarchive.statusCode).toBe(403);

    const active = await unarchiveProject(project.id, memberCookie);
    expect(active.statusCode).toBe(200);
    expect((active.json() as ProjectBody).project.status).toBe('active');
    const idempotentUnarchive = await unarchiveProject(project.id, adminCookie);
    expect(idempotentUnarchive.statusCode).toBe(200);
    expect((idempotentUnarchive.json() as ProjectBody).project.status).toBe('active');

    const renameAgain = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: memberCookie },
      payload: { name: '恢复后改名' },
    });
    expect(renameAgain.statusCode).toBe(200);
  });

  it('blocks archive and unarchive while publishing', async () => {
    const project = await createProject(memberCookie);
    sqlite.prepare('UPDATE projects SET is_publishing = 1 WHERE id = ?').run(project.id);
    const archive = await archiveProject(project.id, memberCookie);
    expect(archive.statusCode).toBe(409);
    expect(archive.json()).toMatchObject({ error: { code: 'PROJECT_PUBLISHING' } });
    expect(
      sqlite.prepare('SELECT status FROM projects WHERE id = ?').get(project.id),
    ).toEqual({ status: 'active' });

    sqlite.prepare("UPDATE projects SET status = 'archived', is_publishing = 1 WHERE id = ?").run(project.id);
    const unarchive = await unarchiveProject(project.id, memberCookie);
    expect(unarchive.statusCode).toBe(409);
    expect(unarchive.json()).toMatchObject({ error: { code: 'PROJECT_PUBLISHING' } });
  });

  it('permanently deletes only archived projects with exact name by admin and cleans release files', async () => {
    const project = await createProject(memberCookie, '永久删除测试');
    const otherProject = await createProject(adminCookie, '保留项目');
    const releaseDir = path.join(dataDir, 'storage', 'releases', project.id);
    const otherReleaseDir = path.join(dataDir, 'storage', 'releases', otherProject.id);
    mkdirSync(releaseDir, { recursive: true });
    mkdirSync(otherReleaseDir, { recursive: true });
    writeFileSync(path.join(releaseDir, 'r1.zip'), 'zip');
    writeFileSync(path.join(otherReleaseDir, 'r1.zip'), 'zip');

    await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/imports/commit`,
      headers: { cookie: memberCookie },
      payload: { svg: '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/></svg>', slug: 'home' },
    });

    const nonAdmin = await deleteProject(project.id, memberCookie, { confirmName: '永久删除测试' });
    expect(nonAdmin.statusCode).toBe(403);
    expect(nonAdmin.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });

    const notArchived = await deleteProject(project.id, adminCookie, { confirmName: '永久删除测试' });
    expect(notArchived.statusCode).toBe(409);
    expect(notArchived.json()).toMatchObject({ error: { code: 'PROJECT_NOT_ARCHIVED' } });

    await archiveProject(project.id, adminCookie);

    const missingName = await deleteProject(project.id, adminCookie, {});
    expect(missingName.statusCode).toBe(400);
    expect(missingName.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const mismatch = await deleteProject(project.id, adminCookie, { confirmName: '错误名称' });
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json()).toMatchObject({ error: { code: 'PROJECT_NAME_MISMATCH' } });

    const removed = await deleteProject(project.id, adminCookie, { confirmName: '永久删除测试' });
    expect(removed.statusCode).toBe(204);
    expect(removed.body).toBe('');
    expect(existsSync(releaseDir)).toBe(false);
    expect(existsSync(otherReleaseDir)).toBe(true);

    const missing = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(
      sqlite.prepare('SELECT count(*) AS count FROM project_icons WHERE project_id = ?').get(project.id),
    ).toEqual({ count: 0 });
    expect(
      sqlite.prepare('SELECT count(*) AS count FROM project_unicodes WHERE project_id = ?').get(project.id),
    ).toEqual({ count: 0 });

    const deleteAgain = await deleteProject(project.id, adminCookie, { confirmName: '永久删除测试' });
    expect(deleteAgain.statusCode).toBe(404);
    expect(deleteAgain.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });

    const unauth = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${otherProject.id}`,
      payload: { confirmName: '保留项目' },
    });
    expect(unauth.statusCode).toBe(401);
  });
});
