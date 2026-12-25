import { mkdtempSync, rmSync } from 'node:fs';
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
    draftStatus: string;
    fontConfig: {
      fontName: string;
      baseClass: string;
      prefix: string;
      fontDir: string;
      fileName: string;
      formats: string[];
    };
    createdAt: number;
    updatedAt: number;
  };
}

interface GroupBody {
  group: {
    id: string;
    projectId: string;
    name: string;
    sortOrder: number;
    iconCount: number;
    createdAt: number;
    updatedAt: number;
  };
}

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

function seedIcon(projectId: string, slug: string, groupId: string | null): string {
  const id = `icon-${projectId.slice(-4)}-${slug}`;
  const now = Date.now();
  sqlite
    .prepare(
      `INSERT INTO project_icons
        (id, project_id, group_id, slug, original_svg, graphic_hash, transform_json, source_meta_json, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, projectId, groupId, slug, '<svg/>', `hash-${slug}`, '{}', '{}', now, now);
  return id;
}

async function createProject(
  cookie: string,
  payload: Record<string, unknown>,
): Promise<ProjectBody['project']> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { cookie },
    payload,
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as ProjectBody).project;
}

async function createMemberCookie(username: string, displayName: string): Promise<string> {
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: { username, displayName },
  });
  const tempPassword = (created.json() as { temporaryPassword: string }).temporaryPassword;
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: tempPassword },
  });
  return getSessionCookie(login);
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-projects-'));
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

describe('projects', () => {
  it('requires authentication', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(list.statusCode).toBe(401);
    const create = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: '无权限' },
    });
    expect(create.statusCode).toBe(401);
  });

  it('creates a project with defaults and records the creator', async () => {
    const memberCookie = await createMemberCookie('linxi', '林溪');
    const project = await createProject(memberCookie, {
      name: '  管理后台  ',
      slug: 'Admin-Console',
    });

    expect(project.id).toMatch(/^[0-9A-Z]{26}$/);
    expect(project.name).toBe('管理后台');
    expect(project.slug).toBe('admin-console');
    expect(project.description).toBe('');
    expect(project.creatorName).toBe('林溪');
    expect(project.status).toBe('active');
    expect(project.isPublishing).toBe(false);
    expect(project.draftRevision).toBe(0);
    expect(project.iconCount).toBe(0);
    expect(project.latestReleaseId).toBeNull();
    expect(project.releaseCount).toBe(0);
    expect(project.draftStatus).toBe('empty');
    expect(project.fontConfig).toEqual({
      fontName: 'iconfont',
      baseClass: 'iconfont',
      prefix: 'icon-',
      fontDir: 'fonts/',
      fileName: 'iconfont',
      formats: ['woff2', 'woff', 'ttf'],
    });
  });

  it('derives a slug when omitted', async () => {
    const ascii = await createProject(adminCookie, { name: 'Ops Console!' });
    expect(ascii.slug).toBe('ops-console');

    const chinese = await createProject(adminCookie, { name: '运营中台' });
    expect(chinese.slug).toMatch(/^project-[0-9a-z]{6}$/);
  });

  it('rejects invalid project payloads', async () => {
    for (const payload of [
      { name: '' },
      { name: '项目', slug: '-bad' },
      { name: '项目', slug: 'a--b' },
      { name: 'a'.repeat(61) },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { cookie: adminCookie },
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    }
  });

  it('lists projects for all members, orders by update time and filters by search/status', async () => {
    const memberCookie = await createMemberCookie('linxi', '林溪');
    const first = await createProject(adminCookie, { name: '管理后台', slug: 'admin-console' });
    const second = await createProject(memberCookie, { name: '移动端商城', slug: 'mobile-shop' });
    sqlite.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(1000, first.id);
    sqlite.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(2000, second.id);

    const all = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: memberCookie },
    });
    expect(all.statusCode).toBe(200);
    const allIds = (all.json() as { projects: ProjectBody['project'][] }).projects.map((p) => p.id);
    expect(allIds).toEqual([second.id, first.id]);

    const byName = await app.inject({
      method: 'GET',
      url: `/api/projects?q=${encodeURIComponent('后台')}`,
      headers: { cookie: adminCookie },
    });
    expect((byName.json() as { projects: ProjectBody['project'][] }).projects.map((p) => p.id)).toEqual([
      first.id,
    ]);

    const bySlug = await app.inject({
      method: 'GET',
      url: '/api/projects?q=MOBILE',
      headers: { cookie: adminCookie },
    });
    expect((bySlug.json() as { projects: ProjectBody['project'][] }).projects.map((p) => p.id)).toEqual([
      second.id,
    ]);

    const literalPercent = await app.inject({
      method: 'GET',
      url: '/api/projects?q=%25',
      headers: { cookie: adminCookie },
    });
    expect((literalPercent.json() as { projects: ProjectBody['project'][] }).projects).toEqual([]);

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(first.id);
    const archived = await app.inject({
      method: 'GET',
      url: '/api/projects?status=archived',
      headers: { cookie: adminCookie },
    });
    expect((archived.json() as { projects: ProjectBody['project'][] }).projects.map((p) => p.id)).toEqual([
      first.id,
    ]);

    const active = await app.inject({
      method: 'GET',
      url: '/api/projects?status=active',
      headers: { cookie: adminCookie },
    });
    expect((active.json() as { projects: ProjectBody['project'][] }).projects.map((p) => p.id)).toEqual([
      second.id,
    ]);

    const invalidStatus = await app.inject({
      method: 'GET',
      url: '/api/projects?status=deleted',
      headers: { cookie: adminCookie },
    });
    expect(invalidStatus.statusCode).toBe(400);
  });

  it('returns project detail with icon count and draft status', async () => {
    const project = await createProject(adminCookie, { name: '管理后台' });
    seedIcon(project.id, 'home', null);
    seedIcon(project.id, 'search', null);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().project).toMatchObject({
      id: project.id,
      iconCount: 2,
      draftStatus: 'unreleased',
      draftRevision: 0,
    });

    const list = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: adminCookie },
    });
    expect((list.json() as { projects: ProjectBody['project'][] }).projects[0]).toMatchObject({
      iconCount: 2,
      draftStatus: 'unreleased',
    });

    const missing = await app.inject({
      method: 'GET',
      url: '/api/projects/01MA0000000000000000000000',
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      error: { code: 'PROJECT_NOT_FOUND', message: '项目不存在' },
    });
  });

  it('renames an active project and rejects archived or unknown projects', async () => {
    const project = await createProject(adminCookie, { name: '旧名称', slug: 'old-name' });
    sqlite.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(1000, project.id);

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
      payload: { name: '  新名称  ' },
    });
    expect(renamed.statusCode).toBe(200);
    const updated = (renamed.json() as ProjectBody).project;
    expect(updated.name).toBe('新名称');
    expect(updated.slug).toBe('old-name');
    expect(updated.draftRevision).toBe(0);
    expect(updated.updatedAt).toBeGreaterThan(1000);

    const invalid = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
      payload: { name: '   ' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(project.id);
    const archived = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
      payload: { name: '再改名' },
    });
    expect(archived.statusCode).toBe(403);
    expect(archived.json()).toEqual({
      error: { code: 'PROJECT_ARCHIVED', message: '项目已归档，只读' },
    });

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/projects/01MA0000000000000000000000',
      headers: { cookie: adminCookie },
      payload: { name: '不存在' },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
  });
});

describe('project groups', () => {
  it('creates, lists, renames and deletes groups with counts and draft revision bumps', async () => {
    const memberCookie = await createMemberCookie('linxi', '林溪');
    const project = await createProject(adminCookie, { name: '管理后台' });

    const emptyList = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
    });
    expect(emptyList.statusCode).toBe(200);
    expect(emptyList.json()).toEqual({ groups: [], ungroupedCount: 0 });

    const navResponse = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: memberCookie },
      payload: { name: ' 导航 ' },
    });
    expect(navResponse.statusCode).toBe(201);
    const nav = (navResponse.json() as GroupBody).group;
    expect(nav).toMatchObject({ projectId: project.id, name: '导航', sortOrder: 0, iconCount: 0 });

    const actionResponse = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '操作' },
    });
    const action = (actionResponse.json() as GroupBody).group;
    expect(action.sortOrder).toBe(1);

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '导航' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      error: { code: 'GROUP_NAME_TAKEN', message: '分组名称已存在' },
    });

    const invalidName = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '   ' },
    });
    expect(invalidName.statusCode).toBe(400);
    expect(invalidName.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    seedIcon(project.id, 'home', nav.id);
    seedIcon(project.id, 'search', nav.id);
    seedIcon(project.id, 'edit', action.id);
    seedIcon(project.id, 'crown', null);

    const listed = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
    });
    expect(listed.json()).toEqual({
      groups: [
        expect.objectContaining({ id: nav.id, name: '导航', sortOrder: 0, iconCount: 2 }),
        expect.objectContaining({ id: action.id, name: '操作', sortOrder: 1, iconCount: 1 }),
      ],
      ungroupedCount: 1,
    });

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/groups/${action.id}`,
      headers: { cookie: memberCookie },
      payload: { name: '动作' },
    });
    expect(renamed.statusCode).toBe(200);
    expect((renamed.json() as GroupBody).group).toMatchObject({
      id: action.id,
      name: '动作',
      iconCount: 1,
    });

    const renameConflict = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/groups/${action.id}`,
      headers: { cookie: adminCookie },
      payload: { name: '导航' },
    });
    expect(renameConflict.statusCode).toBe(409);
    expect(renameConflict.json()).toMatchObject({ error: { code: 'GROUP_NAME_TAKEN' } });

    const deleteNav = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/groups/${nav.id}`,
      headers: { cookie: memberCookie },
    });
    expect(deleteNav.statusCode).toBe(204);

    const afterDelete = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
    });
    expect(afterDelete.json()).toEqual({
      groups: [expect.objectContaining({ id: action.id, name: '动作', iconCount: 1 })],
      ungroupedCount: 3,
    });

    const homeGroup = sqlite
      .prepare("SELECT group_id FROM project_icons WHERE project_id = ? AND slug = 'home'")
      .get(project.id) as { group_id: string | null };
    expect(homeGroup.group_id).toBeNull();

    const detail = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
    });
    expect(detail.json().project).toMatchObject({ iconCount: 4, draftRevision: 4 });

    const deleteAgain = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/groups/${nav.id}`,
      headers: { cookie: adminCookie },
    });
    expect(deleteAgain.statusCode).toBe(404);
    expect(deleteAgain.json()).toEqual({
      error: { code: 'GROUP_NOT_FOUND', message: '分组不存在' },
    });
  });

  it('rejects group mutations on archived projects but keeps listing readable', async () => {
    const project = await createProject(adminCookie, { name: '旧项目' });
    const created = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '导航' },
    });
    const groupId = (created.json() as GroupBody).group.id;
    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(project.id);

    const create = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '新分组' },
    });
    expect(create.statusCode).toBe(403);
    expect(create.json()).toEqual({
      error: { code: 'PROJECT_ARCHIVED', message: '项目已归档，只读' },
    });

    const rename = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/groups/${groupId}`,
      headers: { cookie: adminCookie },
      payload: { name: '改名' },
    });
    expect(rename.statusCode).toBe(403);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/groups/${groupId}`,
      headers: { cookie: adminCookie },
    });
    expect(remove.statusCode).toBe(403);

    const list = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { groups: unknown[] }).groups).toHaveLength(1);
  });

  it('reports missing projects and groups', async () => {
    const project = await createProject(adminCookie, { name: '甲项目' });
    const otherProject = await createProject(adminCookie, { name: '乙项目' });
    const created = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/groups`,
      headers: { cookie: adminCookie },
      payload: { name: '导航' },
    });
    const groupId = (created.json() as GroupBody).group.id;

    const missingProject = await app.inject({
      method: 'GET',
      url: '/api/projects/01MA0000000000000000000000/groups',
      headers: { cookie: adminCookie },
    });
    expect(missingProject.statusCode).toBe(404);
    expect(missingProject.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });

    const wrongProject = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${otherProject.id}/groups/${groupId}`,
      headers: { cookie: adminCookie },
      payload: { name: '错项目' },
    });
    expect(wrongProject.statusCode).toBe(404);
    expect(wrongProject.json()).toEqual({
      error: { code: 'GROUP_NOT_FOUND', message: '分组不存在' },
    });

    const missingGroup = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/groups/01MA0000000000000000000000`,
      headers: { cookie: adminCookie },
    });
    expect(missingGroup.statusCode).toBe(404);
    expect(missingGroup.json()).toMatchObject({ error: { code: 'GROUP_NOT_FOUND' } });
  });
});
