import {
  computeNextSyncAt,
  resolveScheduleFrequency,
  SYNC_DEFAULT_FREQUENCY,
  SYNC_ERROR_CODES,
  type SyncRunSummary,
  type SyncService,
} from '../modules/sources/sync-service.js';
import type { SourceScheduleFrequency } from '@rinova/shared';
import { and, eq } from 'drizzle-orm';
import type { OrmDatabase } from '../db/client.js';
import { iconSources } from '../db/schema.js';
import { AppError } from '../errors.js';
import { parseSourceConfig } from '../modules/sources/mapping.js';
import { getOfflineSyncEnabled } from '../modules/sources/settings.js';

export const DEFAULT_SYNC_SCHEDULER_INTERVAL_MS = 60_000;

export interface SyncSchedulerOptions {
  orm: OrmDatabase;
  syncService: SyncService;
  intervalMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
}

export interface SyncScheduler {
  start(): void;
  stop(): void;
  runDue(now?: number): Promise<SyncRunSummary[]>;
  isRunning(): boolean;
}

export function createSyncScheduler(options: SyncSchedulerOptions): SyncScheduler {
  const { orm, syncService } = options;
  const intervalMs = Math.max(1, Math.trunc(options.intervalMs ?? DEFAULT_SYNC_SCHEDULER_INTERVAL_MS));
  const nowProvider = options.now ?? (() => Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;
  let ticking = false;

  function advanceNextSync(
    sourceId: string,
    baseNow: number,
    frequency: SourceScheduleFrequency | null,
  ): number | null {
    const row = orm.select().from(iconSources).where(eq(iconSources.id, sourceId)).get();
    if (!row) {
      return null;
    }
    if (!row.syncScheduleEnabled || row.kind !== 'iconify') {
      return row.nextSyncAt;
    }
    const resolved =
      frequency ??
      resolveScheduleFrequency({
        config: parseSourceConfig(row.configJson),
        syncCronExpr: row.syncCronExpr,
      }) ??
      SYNC_DEFAULT_FREQUENCY;
    const nextSyncAt = computeNextSyncAt(resolved, baseNow);
    orm
      .update(iconSources)
      .set({ nextSyncAt })
      .where(and(eq(iconSources.id, sourceId), eq(iconSources.syncScheduleEnabled, true)))
      .run();
    return nextSyncAt;
  }

  async function runDue(nowOverride?: number): Promise<SyncRunSummary[]> {
    if (!getOfflineSyncEnabled(orm)) {
      return [];
    }
    const baseNow = nowOverride ?? nowProvider();
    const due = syncService.listDueSources(baseNow);
    const summaries: SyncRunSummary[] = [];
    for (const source of due) {
      if (syncService.isSyncing(source.id)) {
        summaries.push({
          sourceId: source.id,
          success: false,
          error: '该图标集正在同步中，已跳过本次定时更新',
          nextSyncAt: source.nextSyncAt,
          skipped: true,
        });
        continue;
      }
      try {
        const result = await syncService.syncIconifySource(source.id);
        const frequency = resolveScheduleFrequency(result.source);
        const nextSyncAt = advanceNextSync(source.id, baseNow, frequency);
        summaries.push({
          sourceId: source.id,
          success: result.success,
          error: result.error,
          nextSyncAt,
          skipped: false,
        });
      } catch (error) {
        if (
          error instanceof AppError &&
          error.statusCode === 409 &&
          error.code === SYNC_ERROR_CODES.SYNC_IN_PROGRESS
        ) {
          summaries.push({
            sourceId: source.id,
            success: false,
            error: error.message,
            nextSyncAt: source.nextSyncAt,
            skipped: true,
          });
          continue;
        }
        const message =
          error instanceof Error ? error.message : '定时同步执行失败';
        try {
          const row = orm.select().from(iconSources).where(eq(iconSources.id, source.id)).get();
          if (row && row.kind === 'iconify') {
            orm
              .update(iconSources)
              .set({
                lastSyncStatus: 'failed',
                lastSyncError: message,
                updatedAt: baseNow,
              })
              .where(eq(iconSources.id, source.id))
              .run();
          }
        } catch {
          void 0;
        }
        const frequency = resolveScheduleFrequency(source);
        const nextSyncAt = advanceNextSync(source.id, baseNow, frequency);
        summaries.push({
          sourceId: source.id,
          success: false,
          error: message,
          nextSyncAt,
          skipped: false,
        });
      }
    }
    return summaries;
  }

  async function tick(): Promise<void> {
    if (ticking) {
      return;
    }
    ticking = true;
    try {
      await runDue();
    } catch (error) {
      options.onError?.(error);
    } finally {
      ticking = false;
    }
  }

  function start(): void {
    if (timer) {
      return;
    }
    timer = setInterval(() => {
      void tick();
    }, intervalMs);
    timer.unref();
  }

  function stop(): void {
    if (!timer) {
      return;
    }
    clearInterval(timer);
    timer = null;
  }

  return {
    start,
    stop,
    runDue,
    isRunning(): boolean {
      return timer !== null;
    },
  };
}
