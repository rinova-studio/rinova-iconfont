import { describe, expect, it } from 'vitest';
import type { AutoBackupEntry } from '@src/web/api/backups';
import { ApiError } from '@src/web/api/client';
import {
  autoBackupReasonLabel,
  collectAutoBackupProjects,
  isStaleBackupError,
  mapBackupError,
} from '@src/web/utils/backup';

function makeEntry(overrides: Partial<AutoBackupEntry> = {}): AutoBackupEntry {
  return {
    id: 'ab1',
    kind: 'project',
    projectId: 'p1',
    projectName: '管理后台',
    projectSlug: 'admin-console',
    fileRelPath: 'project/ab1.zip',
    createdAt: 1000,
    size: 2048,
    sha256: 'abc',
    reason: 'overwrite',
    triggeredBy: 'u1',
    triggeredByName: '管理员',
    backupExportedAt: 900,
    sourceAppVersion: '1.0.0',
    schemaVersion: 1,
    note: null,
    lastRestoredAt: null,
    restoreCount: 0,
    dbSha256: null,
    dbSize: null,
    ...overrides,
  };
}

describe('backup error mapping', () => {
  it('maps stale target and publishing errors', () => {
    const stale = new ApiError(
      409,
      'BACKUP_STALE_TARGET',
      '目标项目在确认期间已发生变化，请重新核对后再覆盖',
    );
    expect(mapBackupError(stale, '失败')).toContain('重新分析并刷新');
    expect(isStaleBackupError(stale)).toBe(true);
    expect(isStaleBackupError(new ApiError(409, 'PROJECT_PUBLISHING', '发布中'))).toBe(true);
    expect(isStaleBackupError(new ApiError(400, 'VALIDATION_ERROR', '参数错误'))).toBe(false);
    expect(
      mapBackupError(new ApiError(400, 'INVALID_BACKUP_FORMAT', '文件用途不符'), '失败'),
    ).toBe('文件用途不符');
    expect(
      mapBackupError(new ApiError(500, 'AUTO_BACKUP_FAILED', '自动备份失败，已中止操作'), '失败'),
    ).toContain('自动备份失败');
    expect(mapBackupError(new Error('boom'), '默认失败')).toBe('默认失败');
  });
});

describe('auto backup labels and project options', () => {
  it('labels overwrite and restore reasons', () => {
    expect(autoBackupReasonLabel('overwrite')).toBe('覆盖前自动备份');
    expect(autoBackupReasonLabel('restore')).toBe('恢复前自动备份');
    expect(autoBackupReasonLabel('manual')).toBe('manual');
    expect(autoBackupReasonLabel('')).toBe('自动备份');
  });

  it('collects unique project options sorted by name', () => {
    const entries = [
      makeEntry({ id: 'a', projectId: 'p2', projectName: '乙项目', projectSlug: 'b' }),
      makeEntry({ id: 'b', projectId: 'p1', projectName: '甲项目', projectSlug: 'a' }),
      makeEntry({ id: 'c', projectId: 'p2', projectName: '乙项目', projectSlug: 'b' }),
      makeEntry({ id: 'd', projectId: null, projectName: null, projectSlug: null }),
    ];
    const options = collectAutoBackupProjects(entries);
    expect(options).toHaveLength(2);
    expect(options.map((item) => item.id)).toEqual(['p1', 'p2']);
    expect(options[0]).toEqual({ id: 'p1', name: '甲项目', slug: 'a' });
  });
});
