import { describe, expect, it } from 'vitest';
import type { AuthUser, ProjectSummary } from '@rinova/shared';
import { ApiError } from '@src/web/api/client';
import {
  archiveActionBlockedReason,
  archiveActionLabel,
  canExportProjectBackup,
  canManageProjectArchive,
  canPermanentDeleteProject,
  mapProjectActionError,
  matchesDeleteConfirmName,
  validateNewProjectNameInput,
  validateOverwriteSelection,
} from '@src/web/utils/project-admin';

const admin: AuthUser = {
  id: 'u-admin',
  username: 'admin',
  displayName: '管理员',
  role: 'admin',
  avatarPath: null,
};

const creator: AuthUser = {
  id: 'u-creator',
  username: 'creator',
  displayName: '创建者',
  role: 'member',
  avatarPath: null,
};

const otherMember: AuthUser = {
  id: 'u-other',
  username: 'other',
  displayName: '其他成员',
  role: 'member',
  avatarPath: null,
};

function makeProject(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'p1',
    name: '管理后台',
    slug: 'admin-console',
    description: '',
    creatorId: 'u-creator',
    creatorName: '创建者',
    status: 'active',
    isPublishing: false,
    draftRevision: 3,
    iconCount: 2,
    latestReleaseId: null,
    releaseCount: 0,
    draftStatus: 'unreleased',
    fontConfig: {
      fontName: 'iconfont',
      baseClass: 'iconfont',
      prefix: 'icon-',
      fontDir: 'fonts/',
      fileName: 'iconfont',
      formats: ['woff2', 'woff', 'ttf'],
    },
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

describe('project action permissions', () => {
  it('allows creator and admin to archive and export backup, not other members', () => {
    const project = makeProject();
    expect(canManageProjectArchive(project, creator)).toBe(true);
    expect(canManageProjectArchive(project, admin)).toBe(true);
    expect(canManageProjectArchive(project, otherMember)).toBe(false);
    expect(canManageProjectArchive(project, null)).toBe(false);

    expect(canExportProjectBackup(project, creator)).toBe(true);
    expect(canExportProjectBackup(project, admin)).toBe(true);
    expect(canExportProjectBackup(project, otherMember)).toBe(false);
  });

  it('allows permanent delete only for admins on archived projects', () => {
    expect(canPermanentDeleteProject(makeProject({ status: 'archived' }), admin)).toBe(true);
    expect(canPermanentDeleteProject(makeProject({ status: 'active' }), admin)).toBe(false);
    expect(canPermanentDeleteProject(makeProject({ status: 'archived' }), creator)).toBe(false);
    expect(canPermanentDeleteProject(makeProject({ status: 'archived' }), null)).toBe(false);
  });

  it('describes archive label and blocks while publishing', () => {
    expect(archiveActionLabel(makeProject())).toBe('归档');
    expect(archiveActionLabel(makeProject({ status: 'archived' }))).toBe('解除归档');
    expect(archiveActionBlockedReason(makeProject())).toBe('');
    expect(archiveActionBlockedReason(makeProject({ isPublishing: true }))).toContain('发布中');
    expect(
      archiveActionBlockedReason(makeProject({ status: 'archived', isPublishing: true })),
    ).toContain('解除归档');
  });
});

describe('delete confirm name matching', () => {
  it('matches trimmed input exactly against project name', () => {
    expect(matchesDeleteConfirmName('管理后台', '管理后台')).toBe(true);
    expect(matchesDeleteConfirmName('  管理后台  ', '管理后台')).toBe(true);
    expect(matchesDeleteConfirmName('管理', '管理后台')).toBe(false);
    expect(matchesDeleteConfirmName('管理后台2', '管理后台')).toBe(false);
    expect(matchesDeleteConfirmName('', '管理后台')).toBe(false);
  });
});

describe('backup import form validation', () => {
  it('validates optional new project name length', () => {
    expect(validateNewProjectNameInput('')).toBe('');
    expect(validateNewProjectNameInput('  新项目  ')).toBe('');
    expect(validateNewProjectNameInput('a'.repeat(60))).toBe('');
    expect(validateNewProjectNameInput('a'.repeat(61))).toContain('60');
  });

  it('validates overwrite target selection baseline', () => {
    expect(
      validateOverwriteSelection({
        projectId: '',
        expectedDraftRevision: 1,
        expectedReleaseCount: 0,
      }),
    ).toContain('目标项目');
    expect(
      validateOverwriteSelection({
        projectId: 'p1',
        expectedDraftRevision: null,
        expectedReleaseCount: 0,
      }),
    ).toContain('重新选择');
    expect(
      validateOverwriteSelection({
        projectId: 'p1',
        expectedDraftRevision: 2,
        expectedReleaseCount: -1,
      }),
    ).not.toBe('');
    expect(
      validateOverwriteSelection({
        projectId: 'p1',
        expectedDraftRevision: 2,
        expectedReleaseCount: 0,
      }),
    ).toBe('');
  });
});

describe('project action error mapping', () => {
  it('maps backend archive and delete errors to Chinese messages', () => {
    expect(
      mapProjectActionError(
        new ApiError(400, 'PROJECT_NAME_MISMATCH', '输入的项目名称与当前项目不一致'),
        '失败',
      ),
    ).toContain('不一致');
    expect(
      mapProjectActionError(
        new ApiError(409, 'PROJECT_NOT_ARCHIVED', '仅已归档项目可永久删除'),
        '失败',
      ),
    ).toContain('仅已归档项目');
    expect(
      mapProjectActionError(
        new ApiError(409, 'PROJECT_PUBLISHING', '项目正在发布中，暂不能归档'),
        '失败',
      ),
    ).toBe('项目正在发布中，暂不能归档');
    expect(
      mapProjectActionError(
        new ApiError(403, 'FORBIDDEN', '仅管理员可永久删除项目'),
        '失败',
      ),
    ).toBe('仅管理员可永久删除项目');
    expect(
      mapProjectActionError(new ApiError(404, 'PROJECT_NOT_FOUND', '项目不存在'), '失败'),
    ).toContain('不存在');
    expect(mapProjectActionError(new Error('boom'), '默认错误')).toBe('默认错误');
  });
});
