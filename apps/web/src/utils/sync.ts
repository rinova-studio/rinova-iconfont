import {
  SYNC_SCHEDULE_CRON_EXPR,
  type IconSourceItem,
  type SourceScheduleFrequency,
  type SourceSyncStatus,
  type SourceSyncStatusResponse,
} from '@rinova/shared';
import { ApiError } from '../api/client';
import { formatDateTime } from './format';
import { lastSyncStatusLabel } from './sources';

export const SYNC_FREQUENCY_OPTIONS: ReadonlyArray<{
  value: SourceScheduleFrequency;
  label: string;
}> = [
  { value: 'hourly', label: '每小时' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
];

export const DEFAULT_SYNC_FREQUENCY: SourceScheduleFrequency = 'daily';

export function syncFrequencyLabel(frequency: string | null | undefined): string {
  switch (frequency) {
    case 'hourly':
      return '每小时';
    case 'daily':
      return '每天';
    case 'weekly':
      return '每周';
    default:
      return frequency ? String(frequency) : '未设置';
  }
}

export function resolveDisplayFrequency(
  frequency: string | null | undefined,
): SourceScheduleFrequency {
  if (frequency === 'hourly' || frequency === 'daily' || frequency === 'weekly') {
    return frequency;
  }
  return DEFAULT_SYNC_FREQUENCY;
}

export function syncFrequencyCron(
  frequency: string | null | undefined,
  cronExpr?: string | null,
): string {
  if (cronExpr && cronExpr.trim()) {
    return cronExpr.trim();
  }
  if (frequency === 'hourly' || frequency === 'daily' || frequency === 'weekly') {
    return SYNC_SCHEDULE_CRON_EXPR[frequency];
  }
  return '—';
}

export function formatSyncTime(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return '—';
  }
  return formatDateTime(value);
}

export function syncStatusLabel(status: SourceSyncStatus | null | undefined): string {
  return lastSyncStatusLabel(status ?? 'idle');
}

export function syncStatusTagVariant(
  status: SourceSyncStatus | null | undefined,
): 'default' | 'blue' | 'mint' | 'warn' | 'danger' {
  switch (status) {
    case 'syncing':
      return 'blue';
    case 'success':
      return 'mint';
    case 'failed':
      return 'danger';
    default:
      return 'default';
  }
}

export function isSyncStatusPending(
  status: SourceSyncStatusResponse | null | undefined,
): boolean {
  return Boolean(status && (status.isSyncing || status.lastSyncStatus === 'syncing'));
}

export function isSourceSyncBusy(
  source: Pick<IconSourceItem, 'lastSyncStatus'>,
  status: SourceSyncStatusResponse | null | undefined,
  localBusy: boolean,
): boolean {
  return (
    localBusy ||
    isSyncStatusPending(status) ||
    source.lastSyncStatus === 'syncing'
  );
}

export type MappedSyncErrorKind =
  | 'offline'
  | 'maintenance'
  | 'forbidden'
  | 'not_allowed'
  | 'not_supported'
  | 'in_progress'
  | 'generic';

export interface MappedSyncError {
  kind: MappedSyncErrorKind;
  code: string;
  message: string;
  details?: unknown;
}

function offlineSyncMessage(raw: string, fallback: string): string {
  const message = raw.trim() || fallback;
  return message.includes('离线模式不可外网同步')
    ? message
    : `离线模式不可外网同步：${message}`;
}

export function mapSyncError(
  error: unknown,
  fallback = '同步操作失败，请稍后重试',
): MappedSyncError {
  if (!(error instanceof ApiError)) {
    const message = error instanceof Error && error.message.trim() ? error.message.trim() : fallback;
    return { kind: 'generic', code: 'UNKNOWN', message };
  }
  const details = error.details;
  switch (error.code) {
    case 'SOURCE_OFFLINE_UNAVAILABLE':
      return {
        kind: 'offline',
        code: error.code,
        message: offlineSyncMessage(error.message, '当前处于离线模式，无法访问外部图标源'),
        details,
      };
    case 'SITE_RESTORING':
      return {
        kind: 'maintenance',
        code: error.code,
        message: error.message || '站点正在恢复备份，请稍后刷新重试',
        details,
      };
    case 'SYNC_SCHEDULE_NOT_ALLOWED':
      return {
        kind: 'not_allowed',
        code: error.code,
        message: error.message || '请先完成首次同步后再开启定时同步',
        details,
      };
    case 'SOURCE_INVALID_CONFIG':
      return {
        kind: 'generic',
        code: error.code,
        message: error.message || '定时同步配置无效，请检查更新频率',
        details,
      };
    case 'SOURCE_NOT_SUPPORTED':
      return {
        kind: 'not_supported',
        code: error.code,
        message: error.message || '仅 Iconify 图标源支持本地同步与定时同步',
        details,
      };
    case 'SYNC_IN_PROGRESS':
      return {
        kind: 'in_progress',
        code: error.code,
        message: error.message || '该图标集正在同步中，请稍后再试',
        details,
      };
    case 'FORBIDDEN':
      return {
        kind: 'forbidden',
        code: error.code,
        message: error.message || '当前账号无权执行该操作',
        details,
      };
    default:
      if (error.status === 403) {
        return {
          kind: 'forbidden',
          code: error.code,
          message: error.message || '当前账号无权执行该操作',
          details,
        };
      }
      return {
        kind: 'generic',
        code: error.code,
        message: error.message || fallback,
        details,
      };
  }
}

export function describeSyncFailure(
  error: string | null | undefined,
  offlineMode = false,
): string {
  const raw = (error ?? '').trim();
  if (!raw) {
    return '同步失败，请稍后重试';
  }
  if (raw.includes('SOURCE_OFFLINE_UNAVAILABLE') || raw.includes('离线模式')) {
    return offlineSyncMessage(raw, raw);
  }
  if (offlineMode && raw.includes('SOURCE_UNAVAILABLE')) {
    return offlineSyncMessage(raw, raw);
  }
  return raw;
}

export function describeScheduleSummary(
  status: SourceSyncStatusResponse | null | undefined,
  source: Pick<
    IconSourceItem,
    'syncScheduleEnabled' | 'nextSyncAt' | 'syncCronExpr' | 'config'
  >,
): {
  enabled: boolean;
  frequency: SourceScheduleFrequency;
  cron: string;
  nextSyncAt: number | null;
  summary: string;
} {
  const enabled = status?.syncScheduleEnabled ?? source.syncScheduleEnabled;
  const rawFrequency =
    status?.frequency ??
    (typeof source.config.syncFrequency === 'string' ? source.config.syncFrequency : null);
  const frequency = resolveDisplayFrequency(rawFrequency);
  const cron = syncFrequencyCron(
    frequency,
    status?.syncCronExpr ?? source.syncCronExpr,
  );
  const nextSyncAt = enabled ? (status?.nextSyncAt ?? source.nextSyncAt ?? null) : null;
  const summary = enabled
    ? `定时同步已开启 · ${syncFrequencyLabel(frequency)}（${cron}） · 下次同步 ${formatSyncTime(nextSyncAt)}`
    : `定时同步已关闭 · 保留频率 ${syncFrequencyLabel(frequency)}（${cron}）`;
  return { enabled, frequency, cron, nextSyncAt, summary };
}
