import { z } from 'zod';
import type { IconLibrarySourceKind, IconSourceItem, SourceSyncStatus, UpdateSourceScheduleInput } from './sources.js';
import { updateSourceScheduleSchema } from './sources.js';

export const SYNC_ERROR_CODES = {
  SYNC_IN_PROGRESS: 'SYNC_IN_PROGRESS',
  SYNC_SCHEDULE_NOT_ALLOWED: 'SYNC_SCHEDULE_NOT_ALLOWED',
  SYNC_COUNT_MISMATCH: 'SYNC_COUNT_MISMATCH',
  SYNC_SVG_INVALID: 'SYNC_SVG_INVALID',
  SYNC_FAILED: 'SYNC_FAILED',
  SOURCE_NOT_FOUND: 'SOURCE_NOT_FOUND',
  SOURCE_NOT_SUPPORTED: 'SOURCE_NOT_SUPPORTED',
  SOURCE_INVALID_METADATA: 'SOURCE_INVALID_METADATA',
  SOURCE_INVALID_CONFIG: 'SOURCE_INVALID_CONFIG',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  SOURCE_TIMEOUT: 'SOURCE_TIMEOUT',
  SOURCE_INVALID_RESPONSE: 'SOURCE_INVALID_RESPONSE',
} as const;

export type SyncErrorCode = (typeof SYNC_ERROR_CODES)[keyof typeof SYNC_ERROR_CODES];

export const updateSourceSyncScheduleSchema = updateSourceScheduleSchema;
export type UpdateSourceSyncScheduleInput = UpdateSourceScheduleInput;

export const SYNC_SCHEDULE_FREQUENCY_MS = {
  hourly: 3_600_000,
  daily: 86_400_000,
  weekly: 604_800_000,
} as const;

export const SYNC_SCHEDULE_CRON_EXPR = {
  hourly: '0 * * * *',
  daily: '0 0 * * *',
  weekly: '0 0 * * 0',
} as const;

export interface IconSourceSyncResult {
  source: IconSourceItem;
  success: boolean;
  error: string | null;
}

export type TriggerSourceSyncResponse = IconSourceSyncResult;

export interface UpdateSourceSyncScheduleResponse {
  source: IconSourceItem;
}

export interface SourceSyncStatusResponse {
  sourceId: string;
  sourceCode: string;
  sourceName: string;
  sourceKind: IconLibrarySourceKind;
  enabled: boolean;
  localSynced: boolean;
  activeSnapshotVer: number;
  iconCount: number;
  lastSyncStatus: SourceSyncStatus;
  lastSyncAt: number | null;
  lastSyncError: string | null;
  syncScheduleEnabled: boolean;
  frequency: keyof typeof SYNC_SCHEDULE_FREQUENCY_MS | null;
  syncCronExpr: string | null;
  nextSyncAt: number | null;
  isSyncing: boolean;
  updatedAt: number;
}

export interface SyncRunSummary {
  sourceId: string;
  success: boolean;
  error: string | null;
  nextSyncAt: number | null;
  skipped: boolean;
}

export const offlineSyncSettingSchema = z.object({
  enabled: z.boolean(),
});

export type OfflineSyncSettingInput = z.infer<typeof offlineSyncSettingSchema>;

export interface OfflineSyncSettingResponse {
  enabled: boolean;
  offlineMode: boolean;
}
