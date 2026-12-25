import type { SiteBackupCounts } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@src/web/api/client';
import {
  DEFAULT_SITE_RESTORE_NOTICE,
  SITE_BACKUP_COUNT_LABELS,
  SITE_RESTORE_NOTICE_STORAGE_KEY,
  clearSiteRestoreNotice,
  defaultSiteBackupFilename,
  formatSiteBackupTime,
  mapSiteBackupError,
  readSiteRestoreNotice,
  shortSha256,
  siteBackupCountItems,
  siteBackupProjectStatusLabel,
  siteBackupReasonLabel,
  writeSiteRestoreNotice,
  type SiteBackupStorageLike,
} from '@src/web/utils/site-backup';

function createMemoryStorage(): SiteBackupStorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

describe('site backup error mapping', () => {
  it('keeps backend Chinese messages for known codes', () => {
    expect(
      mapSiteBackupError(
        new ApiError(400, 'INVALID_BACKUP_FORMAT', '文件用途不符：请上传整站备份包'),
        '失败',
      ),
    ).toBe('文件用途不符：请上传整站备份包');
    expect(
      mapSiteBackupError(new ApiError(400, 'BACKUP_CORRUPTED', '备份数据库完整性校验失败'), '失败'),
    ).toBe('备份数据库完整性校验失败');
    expect(
      mapSiteBackupError(new ApiError(400, 'BACKUP_UNSUPPORTED_SCHEMA', '不支持的 schemaVersion'), '失败'),
    ).toBe('不支持的 schemaVersion');
    expect(
      mapSiteBackupError(new ApiError(413, 'BACKUP_TOO_LARGE', '备份文件不能超过 50 MB'), '失败'),
    ).toBe('备份文件不能超过 50 MB');
    expect(
      mapSiteBackupError(new ApiError(404, 'AUTO_BACKUP_NOT_FOUND', '自动备份文件不存在'), '失败'),
    ).toBe('自动备份文件不存在');
    expect(
      mapSiteBackupError(new ApiError(500, 'AUTO_BACKUP_FAILED', '恢复前自动备份失败，已中止恢复'), '失败'),
    ).toBe('恢复前自动备份失败，已中止恢复');
    expect(
      mapSiteBackupError(new ApiError(500, 'BACKUP_RESTORE_FAILED', '站点恢复失败，已回滚至恢复前状态'), '失败'),
    ).toBe('站点恢复失败，已回滚至恢复前状态');
  });

  it('falls back to code-specific Chinese guidance when message is empty', () => {
    expect(mapSiteBackupError(new ApiError(400, 'INVALID_BACKUP_FORMAT', ''), '失败')).toContain(
      '整站备份包',
    );
    expect(mapSiteBackupError(new ApiError(400, 'BACKUP_CORRUPTED', ''), '失败')).toContain(
      '备份文件损坏',
    );
    expect(mapSiteBackupError(new ApiError(400, 'BACKUP_UNSUPPORTED_SCHEMA', ''), '失败')).toContain(
      '版本不受支持',
    );
    expect(mapSiteBackupError(new ApiError(413, 'BACKUP_TOO_LARGE', ''), '失败')).toContain(
      '上传大小限制',
    );
    expect(mapSiteBackupError(new ApiError(404, 'AUTO_BACKUP_NOT_FOUND', ''), '失败')).toContain(
      '自动备份不存在',
    );
    expect(mapSiteBackupError(new ApiError(500, 'AUTO_BACKUP_FAILED', ''), '失败')).toContain(
      '自动备份失败',
    );
    expect(mapSiteBackupError(new ApiError(500, 'BACKUP_RESTORE_FAILED', ''), '失败')).toContain(
      '自动回滚',
    );
    expect(mapSiteBackupError(new ApiError(500, 'BACKUP_EXPORT_FAILED', ''), '失败')).toContain(
      '导出整站备份失败',
    );
    expect(mapSiteBackupError(new ApiError(503, 'SITE_RESTORING', ''), '失败')).toContain(
      '站点正在恢复备份',
    );
    expect(mapSiteBackupError(new ApiError(401, 'UNAUTHENTICATED', ''), '失败')).toContain(
      '管理员账号重新登录',
    );
    expect(mapSiteBackupError(new ApiError(400, 'VALIDATION_ERROR', ''), '失败')).toContain(
      '备份文件',
    );
    expect(mapSiteBackupError(new ApiError(403, 'FORBIDDEN', ''), '失败')).toBe(
      '当前账号无权执行该操作',
    );
  });

  it('maps unknown errors and non-ApiError values', () => {
    expect(mapSiteBackupError(new ApiError(500, 'UNKNOWN', ''), '默认失败')).toBe('默认失败');
    expect(mapSiteBackupError(new ApiError(500, 'UNKNOWN', '服务异常'), '默认失败')).toBe('服务异常');
    expect(mapSiteBackupError(new Error('网络中断'), '默认失败')).toBe('网络中断');
    expect(mapSiteBackupError('boom', '默认失败')).toBe('默认失败');
  });
});

describe('site backup labels and formatters', () => {
  it('labels auto backup reasons and project statuses', () => {
    expect(siteBackupReasonLabel('restore')).toBe('恢复前自动备份');
    expect(siteBackupReasonLabel('manual')).toBe('手动整站备份');
    expect(siteBackupReasonLabel('export')).toBe('导出前自动备份');
    expect(siteBackupReasonLabel('other')).toBe('other');
    expect(siteBackupReasonLabel('')).toBe('整站自动备份');
    expect(siteBackupProjectStatusLabel('active')).toBe('未归档');
    expect(siteBackupProjectStatusLabel('archived')).toBe('已归档（只读）');
  });

  it('formats timestamps and sha256 digests', () => {
    expect(formatSiteBackupTime(null)).toBe('—');
    expect(formatSiteBackupTime(0)).toBe('—');
    expect(formatSiteBackupTime(Number.NaN)).toBe('—');
    expect(formatSiteBackupTime(1797527000000)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(shortSha256(null)).toBe('—');
    expect(shortSha256('  ')).toBe('—');
    expect(shortSha256('abc')).toBe('abc');
    expect(shortSha256('0123456789abcdef0123', 12)).toBe('0123456789ab…');
    expect(shortSha256('0123456789abcdef0123')).toBe('0123456789ab…');
  });

  it('builds deterministic fallback filenames', () => {
    expect(defaultSiteBackupFilename(Date.UTC(2026, 11, 18, 1, 52, 0))).toBe(
      'rinova-site-backup-20261218T015200Z.tar.gz',
    );
  });

  it('lists site backup counts in stable labels', () => {
    const counts: SiteBackupCounts = {
      users: 3,
      projects: 2,
      releases: 4,
      icons: 12,
      groups: 3,
      unicodes: 8,
      sources: 2,
      sourceIcons: 50,
      storageFiles: 9,
    };
    expect(SITE_BACKUP_COUNT_LABELS.map((item) => item.key)).toEqual([
      'users',
      'projects',
      'releases',
      'icons',
      'groups',
      'unicodes',
      'sources',
      'sourceIcons',
      'storageFiles',
    ]);
    const items = siteBackupCountItems(counts);
    expect(items).toHaveLength(9);
    expect(items.find((item) => item.key === 'sourceIcons')).toEqual({
      key: 'sourceIcons',
      label: '同步图标副本',
      value: 50,
    });
    expect(items.find((item) => item.key === 'storageFiles')?.value).toBe(9);
  });
});

describe('site restore notice storage', () => {
  it('writes, reads and clears the session notice', () => {
    const storage = createMemoryStorage();
    expect(readSiteRestoreNotice(storage)).toBeNull();
    writeSiteRestoreNotice(undefined, storage);
    expect(storage.data.get(SITE_RESTORE_NOTICE_STORAGE_KEY)).toBe(
      DEFAULT_SITE_RESTORE_NOTICE,
    );
    expect(readSiteRestoreNotice(storage)).toBe(DEFAULT_SITE_RESTORE_NOTICE);
    writeSiteRestoreNotice('自定义提示', storage);
    expect(readSiteRestoreNotice(storage)).toBe('自定义提示');
    clearSiteRestoreNotice(storage);
    expect(readSiteRestoreNotice(storage)).toBeNull();
  });

  it('ignores blank stored notices and unavailable storage', () => {
    const storage = createMemoryStorage();
    storage.setItem(SITE_RESTORE_NOTICE_STORAGE_KEY, '   ');
    expect(readSiteRestoreNotice(storage)).toBeNull();
    expect(readSiteRestoreNotice(null)).toBeNull();
    expect(() => writeSiteRestoreNotice('x', null)).not.toThrow();
    expect(() => clearSiteRestoreNotice(null)).not.toThrow();
  });
});
