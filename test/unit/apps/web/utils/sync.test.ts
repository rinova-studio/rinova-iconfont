import type {
  IconSourceItem,
  SourceSyncStatusResponse,
} from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@src/web/api/client';
import {
  DEFAULT_SYNC_FREQUENCY,
  SYNC_FREQUENCY_OPTIONS,
  describeScheduleSummary,
  describeSyncFailure,
  formatSyncTime,
  isSourceSyncBusy,
  isSyncStatusPending,
  mapSyncError,
  resolveDisplayFrequency,
  syncFrequencyCron,
  syncFrequencyLabel,
  syncStatusLabel,
  syncStatusTagVariant,
} from '@src/web/utils/sync';

function makeSource(overrides: Partial<IconSourceItem> = {}): IconSourceItem {
  return {
    id: 's1',
    kind: 'iconify',
    code: 'iconify:lucide',
    name: 'Lucide',
    author: 'Lucide',
    license: 'ISC',
    licenseUrl: null,
    homepageUrl: null,
    enabled: true,
    isDefaultScope: false,
    config: { prefix: 'lucide' },
    localSynced: false,
    activeSnapshotVer: 0,
    iconCount: 0,
    syncScheduleEnabled: false,
    syncCronExpr: null,
    nextSyncAt: null,
    lastSyncStatus: 'idle',
    lastSyncAt: null,
    lastSyncError: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeStatus(
  overrides: Partial<SourceSyncStatusResponse> = {},
): SourceSyncStatusResponse {
  return {
    sourceId: 's1',
    sourceCode: 'iconify:lucide',
    sourceName: 'Lucide',
    sourceKind: 'iconify',
    enabled: true,
    localSynced: true,
    activeSnapshotVer: 1,
    iconCount: 2198,
    lastSyncStatus: 'success',
    lastSyncAt: 1797527000000,
    lastSyncError: null,
    syncScheduleEnabled: false,
    frequency: 'daily',
    syncCronExpr: '0 0 * * *',
    nextSyncAt: null,
    isSyncing: false,
    updatedAt: 1797527000000,
    ...overrides,
  };
}

describe('sync frequency helpers', () => {
  it('labels frequencies and resolves display fallback', () => {
    expect(SYNC_FREQUENCY_OPTIONS.map((item) => item.value)).toEqual([
      'hourly',
      'daily',
      'weekly',
    ]);
    expect(SYNC_FREQUENCY_OPTIONS.map((item) => item.label)).toEqual([
      '每小时',
      '每天',
      '每周',
    ]);
    expect(syncFrequencyLabel('hourly')).toBe('每小时');
    expect(syncFrequencyLabel('daily')).toBe('每天');
    expect(syncFrequencyLabel('weekly')).toBe('每周');
    expect(syncFrequencyLabel(null)).toBe('未设置');
    expect(syncFrequencyLabel('custom')).toBe('custom');
    expect(resolveDisplayFrequency('weekly')).toBe('weekly');
    expect(resolveDisplayFrequency(null)).toBe(DEFAULT_SYNC_FREQUENCY);
    expect(resolveDisplayFrequency('invalid')).toBe('daily');
  });

  it('formats cron expressions with shared fallbacks', () => {
    expect(syncFrequencyCron('daily', '0 0 * * *')).toBe('0 0 * * *');
    expect(syncFrequencyCron('daily', null)).toBe('0 0 * * *');
    expect(syncFrequencyCron('hourly')).toBe('0 * * * *');
    expect(syncFrequencyCron('weekly', '  ')).toBe('0 0 * * 0');
    expect(syncFrequencyCron(null, null)).toBe('—');
  });
});

describe('sync status helpers', () => {
  it('formats timestamps and status labels', () => {
    expect(formatSyncTime(null)).toBe('—');
    expect(formatSyncTime(0)).toBe('—');
    expect(formatSyncTime(Number.NaN)).toBe('—');
    expect(formatSyncTime(1797527000000)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(syncStatusLabel('idle')).toBe('未同步');
    expect(syncStatusLabel('syncing')).toBe('同步中');
    expect(syncStatusLabel('success')).toBe('同步成功');
    expect(syncStatusLabel('failed')).toBe('同步失败');
    expect(syncStatusLabel(null)).toBe('未同步');
    expect(syncStatusTagVariant('syncing')).toBe('blue');
    expect(syncStatusTagVariant('success')).toBe('mint');
    expect(syncStatusTagVariant('failed')).toBe('danger');
    expect(syncStatusTagVariant('idle')).toBe('default');
  });

  it('detects pending and busy states', () => {
    expect(isSyncStatusPending(null)).toBe(false);
    expect(isSyncStatusPending(makeStatus({ isSyncing: true }))).toBe(true);
    expect(isSyncStatusPending(makeStatus({ lastSyncStatus: 'syncing' }))).toBe(true);
    expect(isSyncStatusPending(makeStatus({ lastSyncStatus: 'failed' }))).toBe(false);
    expect(isSourceSyncBusy(makeSource(), null, false)).toBe(false);
    expect(isSourceSyncBusy(makeSource(), null, true)).toBe(true);
    expect(isSourceSyncBusy(makeSource(), makeStatus({ isSyncing: true }), false)).toBe(true);
    expect(
      isSourceSyncBusy(makeSource({ lastSyncStatus: 'syncing' }), null, false),
    ).toBe(true);
  });
});

describe('sync error mapping', () => {
  it('maps offline and schedule errors', () => {
    const offline = mapSyncError(
      new ApiError(503, 'SOURCE_OFFLINE_UNAVAILABLE', '当前处于离线模式，无法访问外部图标源'),
    );
    expect(offline.kind).toBe('offline');
    expect(offline.message).toBe(
      '离线模式不可外网同步：当前处于离线模式，无法访问外部图标源',
    );

    const notAllowed = mapSyncError(
      new ApiError(400, 'SYNC_SCHEDULE_NOT_ALLOWED', '请先完成首次同步后再开启定时同步'),
    );
    expect(notAllowed.kind).toBe('not_allowed');
    expect(notAllowed.message).toBe('请先完成首次同步后再开启定时同步');

    const invalidConfig = mapSyncError(
      new ApiError(400, 'SOURCE_INVALID_CONFIG', '不支持的定时同步频率'),
    );
    expect(invalidConfig.message).toBe('不支持的定时同步频率');

    const notSupported = mapSyncError(
      new ApiError(400, 'SOURCE_NOT_SUPPORTED', '仅 Iconify 图标源支持定时同步'),
    );
    expect(notSupported.kind).toBe('not_supported');
    expect(notSupported.message).toBe('仅 Iconify 图标源支持定时同步');

    const inProgress = mapSyncError(
      new ApiError(409, 'SYNC_IN_PROGRESS', '该图标集正在同步中，请稍后再试'),
    );
    expect(inProgress.kind).toBe('in_progress');

    const forbidden = mapSyncError(new ApiError(403, 'ANY', ''));
    expect(forbidden.kind).toBe('forbidden');
    expect(forbidden.message).toBe('当前账号无权执行该操作');

    const maintenance = mapSyncError(
      new ApiError(503, 'SITE_RESTORING', '站点正在恢复备份，请稍后刷新重试'),
    );
    expect(maintenance.kind).toBe('maintenance');
    expect(maintenance.message).toBe('站点正在恢复备份，请稍后刷新重试');
  });

  it('falls back for unknown and non-ApiError failures', () => {
    expect(mapSyncError(new ApiError(500, 'SYNC_FAILED', '')).message).toBe(
      '同步操作失败，请稍后重试',
    );
    expect(mapSyncError(new Error('网络中断'), '默认失败').message).toBe('网络中断');
    expect(mapSyncError('boom', '默认失败')).toMatchObject({
      kind: 'generic',
      code: 'UNKNOWN',
      message: '默认失败',
    });
  });

  it('describes sync failure with offline prefix', () => {
    expect(describeSyncFailure(null)).toBe('同步失败，请稍后重试');
    expect(describeSyncFailure('  ')).toBe('同步失败，请稍后重试');
    expect(describeSyncFailure('图标数据缺失（SYNC_COUNT_MISMATCH）')).toBe(
      '图标数据缺失（SYNC_COUNT_MISMATCH）',
    );
    expect(
      describeSyncFailure('离线模式下无法同步图标集（SOURCE_UNAVAILABLE）', true),
    ).toBe('离线模式不可外网同步：离线模式下无法同步图标集（SOURCE_UNAVAILABLE）');
    expect(
      describeSyncFailure('离线模式下无法同步图标集（SOURCE_UNAVAILABLE）', false),
    ).toBe('离线模式不可外网同步：离线模式下无法同步图标集（SOURCE_UNAVAILABLE）');
    expect(
      describeSyncFailure('Iconify 服务不可达（SOURCE_UNAVAILABLE）', false),
    ).toBe('Iconify 服务不可达（SOURCE_UNAVAILABLE）');
    expect(describeSyncFailure('当前处于离线模式（SOURCE_OFFLINE_UNAVAILABLE）', false)).toBe(
      '离线模式不可外网同步：当前处于离线模式（SOURCE_OFFLINE_UNAVAILABLE）',
    );
    expect(
      describeSyncFailure('离线模式不可外网同步：离线失败', true),
    ).toBe('离线模式不可外网同步：离线失败');
  });
});

describe('schedule summary', () => {
  it('summarizes enabled schedule with next sync time', () => {
    const status = makeStatus({
      syncScheduleEnabled: true,
      frequency: 'daily',
      syncCronExpr: '0 0 * * *',
      nextSyncAt: 1797613400000,
    });
    const summary = describeScheduleSummary(status, makeSource());
    expect(summary.enabled).toBe(true);
    expect(summary.frequency).toBe('daily');
    expect(summary.cron).toBe('0 0 * * *');
    expect(summary.nextSyncAt).toBe(1797613400000);
    expect(summary.summary).toContain('定时同步已开启');
    expect(summary.summary).toContain('每天');
    expect(summary.summary).toContain('0 0 * * *');
    expect(summary.summary).toContain('下次同步');
  });

  it('keeps frequency when schedule is disabled', () => {
    const summary = describeScheduleSummary(
      makeStatus({ syncScheduleEnabled: false, frequency: 'hourly', nextSyncAt: 1797613400000 }),
      makeSource({ syncScheduleEnabled: false }),
    );
    expect(summary.enabled).toBe(false);
    expect(summary.frequency).toBe('hourly');
    expect(summary.nextSyncAt).toBeNull();
    expect(summary.summary).toContain('定时同步已关闭');
    expect(summary.summary).toContain('保留频率');
    expect(summary.summary).toContain('每小时');
  });

  it('falls back to source config frequency when status is unavailable', () => {
    const summary = describeScheduleSummary(
      null,
      makeSource({
        syncScheduleEnabled: true,
        config: { prefix: 'lucide', syncFrequency: 'weekly' },
        syncCronExpr: '0 0 * * 0',
        nextSyncAt: 1797613400000,
      }),
    );
    expect(summary.enabled).toBe(true);
    expect(summary.frequency).toBe('weekly');
    expect(summary.cron).toBe('0 0 * * 0');
    expect(summary.summary).toContain('每周');
  });
});
