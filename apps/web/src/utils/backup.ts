import { ApiError } from '../api/client';
import type { AutoBackupEntry } from '../api/backups';

export function mapBackupError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) {
    return fallback;
  }
  switch (error.code) {
    case 'BACKUP_STALE_TARGET':
      return '目标项目在确认期间已发生变化，请重新分析并刷新后再覆盖';
    case 'PROJECT_PUBLISHING':
      return error.message || '目标项目正在发布中，暂不能覆盖恢复';
    case 'INVALID_BACKUP_FORMAT':
      return error.message || '文件用途不符：请上传 Rinova 单项目备份包（.rinova-project.zip）';
    case 'BACKUP_TOO_LARGE':
      return error.message || '备份文件超过大小限制';
    case 'AUTO_BACKUP_NOT_FOUND':
      return error.message || '自动备份不存在或文件已丢失';
    case 'AUTO_BACKUP_FAILED':
      return error.message || '自动备份失败，操作已中止，原项目保持不变';
    case 'FORBIDDEN':
      return error.message || '当前账号无权执行该操作';
    default:
      return error.message || fallback;
  }
}

export function isStaleBackupError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === 'BACKUP_STALE_TARGET' || error.code === 'PROJECT_PUBLISHING')
  );
}

export function autoBackupReasonLabel(reason: string): string {
  if (reason === 'overwrite') {
    return '覆盖前自动备份';
  }
  if (reason === 'restore') {
    return '恢复前自动备份';
  }
  return reason || '自动备份';
}

export interface AutoBackupProjectOption {
  id: string;
  name: string;
  slug: string;
}

export function collectAutoBackupProjects(
  entries: AutoBackupEntry[],
): AutoBackupProjectOption[] {
  const seen = new Set<string>();
  const options: AutoBackupProjectOption[] = [];
  for (const entry of entries) {
    if (!entry.projectId || seen.has(entry.projectId)) {
      continue;
    }
    seen.add(entry.projectId);
    options.push({
      id: entry.projectId,
      name: entry.projectName ?? entry.projectId,
      slug: entry.projectSlug ?? '',
    });
  }
  return options.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
}
