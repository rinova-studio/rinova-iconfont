import type { ProjectStatus, SiteBackupCounts } from '@rinova/shared';
import { ApiError } from '../api/client';
import { formatDateTime } from './format';

export const SITE_RESTORE_NOTICE_STORAGE_KEY = 'rinova.site-restore.notice.v1';

export interface SiteBackupStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DEFAULT_SITE_RESTORE_NOTICE =
  '整站恢复已完成，请使用备份中有效的管理员账号重新登录。';

function resolveSessionStorage(
  storage?: SiteBackupStorageLike | null,
): SiteBackupStorageLike | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function writeSiteRestoreNotice(
  message: string = DEFAULT_SITE_RESTORE_NOTICE,
  storage?: SiteBackupStorageLike | null,
): void {
  const target = resolveSessionStorage(storage);
  if (!target) {
    return;
  }
  try {
    target.setItem(SITE_RESTORE_NOTICE_STORAGE_KEY, message);
  } catch {
    void 0;
  }
}

export function readSiteRestoreNotice(
  storage?: SiteBackupStorageLike | null,
): string | null {
  const target = resolveSessionStorage(storage);
  if (!target) {
    return null;
  }
  try {
    const value = target.getItem(SITE_RESTORE_NOTICE_STORAGE_KEY);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function clearSiteRestoreNotice(storage?: SiteBackupStorageLike | null): void {
  const target = resolveSessionStorage(storage);
  if (!target) {
    return;
  }
  try {
    target.removeItem(SITE_RESTORE_NOTICE_STORAGE_KEY);
  } catch {
    void 0;
  }
}

export function mapSiteBackupError(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (!(error instanceof ApiError)) {
    if (error instanceof Error && error.message.trim()) {
      return error.message.trim();
    }
    return fallback;
  }
  const message = error.message && error.message.trim() ? error.message.trim() : '';
  switch (error.code) {
    case 'INVALID_BACKUP_FORMAT':
      return message || '文件不是有效的 Rinova 整站备份包（.tar.gz）';
    case 'BACKUP_CORRUPTED':
      return message || '备份文件损坏或校验失败，当前站点保持不变';
    case 'BACKUP_UNSUPPORTED_SCHEMA':
      return message || '备份文件版本不受支持，请使用当前平台导出的整站备份';
    case 'BACKUP_TOO_LARGE':
      return message || '备份文件超过上传大小限制';
    case 'AUTO_BACKUP_NOT_FOUND':
      return message || '整站自动备份不存在或文件已丢失';
    case 'AUTO_BACKUP_FAILED':
      return message || '恢复前自动备份失败，已中止恢复，当前站点保持不变';
    case 'BACKUP_RESTORE_FAILED':
      return message || '站点恢复失败，已自动回滚到恢复前状态';
    case 'BACKUP_EXPORT_FAILED':
      return message || '导出整站备份失败，请稍后重试';
    case 'SITE_RESTORING':
      return message || '站点正在恢复备份，请稍后刷新重试';
    case 'UNAUTHENTICATED':
      return message || '登录状态已失效，请使用备份中有效的管理员账号重新登录';
    case 'VALIDATION_ERROR':
      return message || '请选择有效的整站备份文件';
    case 'FORBIDDEN':
      return message || '当前账号无权执行该操作';
    default:
      return message || fallback;
  }
}

export function siteBackupReasonLabel(reason: string): string {
  switch (reason) {
    case 'restore':
      return '恢复前自动备份';
    case 'manual':
      return '手动整站备份';
    case 'export':
      return '导出前自动备份';
    default:
      return reason || '整站自动备份';
  }
}

export function siteBackupProjectStatusLabel(status: ProjectStatus): string {
  return status === 'archived' ? '已归档（只读）' : '未归档';
}

export function formatSiteBackupTime(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return '—';
  }
  return formatDateTime(value);
}

export function shortSha256(value: string | null | undefined, length = 12): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return '—';
  }
  if (trimmed.length <= length) {
    return trimmed;
  }
  return `${trimmed.slice(0, length)}…`;
}

export function defaultSiteBackupFilename(now: number = Date.now()): string {
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  return `rinova-site-backup-${stamp}.tar.gz`;
}

export const SITE_BACKUP_COUNT_LABELS: ReadonlyArray<{
  key: keyof SiteBackupCounts;
  label: string;
}> = [
  { key: 'users', label: '账号' },
  { key: 'projects', label: '项目' },
  { key: 'releases', label: '版本' },
  { key: 'icons', label: '图标' },
  { key: 'groups', label: '分组' },
  { key: 'unicodes', label: 'Unicode' },
  { key: 'sources', label: '图标源' },
  { key: 'sourceIcons', label: '同步图标副本' },
  { key: 'storageFiles', label: '资源文件' },
];

export interface SiteBackupCountItem {
  key: keyof SiteBackupCounts;
  label: string;
  value: number;
}

export function siteBackupCountItems(counts: SiteBackupCounts): SiteBackupCountItem[] {
  return SITE_BACKUP_COUNT_LABELS.map(({ key, label }) => ({
    key,
    label,
    value: counts[key],
  }));
}
