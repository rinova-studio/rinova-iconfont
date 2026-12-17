import type { AuthUser, ProjectSummary } from '@rinova/shared';
import { ApiError } from '../api/client';

export function canManageProjectArchive(
  project: ProjectSummary,
  user: AuthUser | null,
): boolean {
  if (!user) {
    return false;
  }
  return user.role === 'admin' || project.creatorId === user.id;
}

export function canExportProjectBackup(
  project: ProjectSummary,
  user: AuthUser | null,
): boolean {
  if (!user) {
    return false;
  }
  return user.role === 'admin' || project.creatorId === user.id;
}

export function canPermanentDeleteProject(
  project: ProjectSummary,
  user: AuthUser | null,
): boolean {
  return Boolean(user && user.role === 'admin' && project.status === 'archived');
}

export function archiveActionLabel(project: ProjectSummary): string {
  return project.status === 'archived' ? '解除归档' : '归档';
}

export function archiveActionBlockedReason(project: ProjectSummary): string {
  if (!project.isPublishing) {
    return '';
  }
  return project.status === 'archived'
    ? '项目正在发布中，暂不能解除归档，请等待发布完成'
    : '项目正在发布中，暂不能归档，请等待发布完成';
}

export function matchesDeleteConfirmName(input: string, projectName: string): boolean {
  return input.trim() === projectName;
}

export function validateNewProjectNameInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length > 60) {
    return '项目名称不能超过 60 个字符';
  }
  return '';
}

export interface OverwriteSelectionInput {
  projectId: string;
  expectedDraftRevision: number | null;
  expectedReleaseCount: number | null;
}

export function validateOverwriteSelection(input: OverwriteSelectionInput): string {
  if (!input.projectId) {
    return '请选择要覆盖的目标项目';
  }
  if (
    input.expectedDraftRevision === null ||
    !Number.isInteger(input.expectedDraftRevision) ||
    input.expectedDraftRevision < 0 ||
    input.expectedReleaseCount === null ||
    !Number.isInteger(input.expectedReleaseCount) ||
    input.expectedReleaseCount < 0
  ) {
    return '请重新选择目标项目以核对覆盖前状态';
  }
  return '';
}

export function mapProjectActionError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) {
    return fallback;
  }
  switch (error.code) {
    case 'PROJECT_NOT_ARCHIVED':
      return '仅已归档项目可永久删除，项目状态已变化，请刷新后重试';
    case 'PROJECT_NAME_MISMATCH':
      return '输入的项目名称与当前项目不一致，请核对后重试';
    case 'PROJECT_NOT_FOUND':
      return '项目不存在或已被删除，请刷新列表';
    case 'PROJECT_ARCHIVED':
      return '项目已归档（只读），解除归档后方可继续操作';
    case 'PROJECT_PUBLISHING':
      return error.message || '项目正在发布中，请等待发布完成后再试';
    case 'FORBIDDEN':
      return error.message || '当前账号无权执行该操作';
    default:
      return error.message || fallback;
  }
}
