import { isIP } from 'node:net';
import {
  LOGIN_LOG_RETENTION_DAYS,
  LOGIN_LOG_RETENTION_MS,
  createUlid,
  parseLoginClientInfo,
  type LoginFailureReason,
  type LoginLogItem,
  type LoginLogStatus,
  type LoginLogsQueryInput,
  type LoginLogsResponse,
} from '@rinova/shared';
import { and, desc, eq, gt, gte, lt, lte, sql, type SQL } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { loginLogs } from '../../db/schema.js';

export const DEFAULT_LOGIN_LOGS_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type LoginLogRow = typeof loginLogs.$inferSelect;

export interface RecordLoginAttemptInput {
  userId: string | null;
  username: string;
  displayName: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  status: LoginLogStatus;
  failureReason: LoginFailureReason | null;
  createdAt?: number;
}

export interface LoginLogsService {
  recordAttempt(input: RecordLoginAttemptInput): LoginLogItem;
  purgeExpired(nowOverride?: number): number;
  listLogs(query: LoginLogsQueryInput, nowOverride?: number): LoginLogsResponse;
}

export interface LoginLogsServiceDeps {
  orm: OrmDatabase;
  now?: () => number;
}

export interface LoginLogsCleanupSchedulerOptions {
  loginLogsService: LoginLogsService;
  intervalMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
}

export interface LoginLogsCleanupScheduler {
  start(): void;
  stop(): void;
  runOnce(nowOverride?: number): number;
  isRunning(): boolean;
}

/**
 * 规范化基于平台代理信任配置解析出的客户端 IP。
 * 无法识别或缺失时返回 null（展示为「未知」），不自行推测来源。
 */
export function normalizeClientIp(raw?: string | null): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let candidate = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!candidate) {
    return null;
  }
  if (candidate.startsWith('[') && candidate.endsWith(']')) {
    candidate = candidate.slice(1, -1).trim();
  }
  const zoneIndex = candidate.indexOf('%');
  if (zoneIndex > 0) {
    candidate = candidate.slice(0, zoneIndex).trim();
  }
  if (/^::ffff:/i.test(candidate)) {
    const mappedV4 = candidate.slice(7);
    if (isIP(mappedV4) === 4) {
      return mappedV4;
    }
  }
  return isIP(candidate) !== 0 ? candidate : null;
}

function toLoginLogItem(row: LoginLogRow): LoginLogItem {
  return {
    id: row.id,
    userId: row.userId ?? null,
    username: row.username,
    displayName: row.displayName ?? null,
    ipAddress: row.ipAddress ?? null,
    deviceName: row.deviceName ?? null,
    osName: row.osName ?? null,
    browserName: row.browserName ?? null,
    status: row.status,
    failureReason: row.status === 'success' ? null : (row.failureReason ?? null),
    createdAt: row.createdAt,
  };
}

export function createLoginLogsService(deps: LoginLogsServiceDeps): LoginLogsService {
  const { orm } = deps;
  const nowProvider = deps.now ?? (() => Date.now());

  function purgeExpired(nowOverride?: number): number {
    const now = nowOverride ?? nowProvider();
    const cutoff = now - LOGIN_LOG_RETENTION_MS;
    const result = orm.delete(loginLogs).where(lte(loginLogs.createdAt, cutoff)).run();
    return result.changes;
  }

  return {
    recordAttempt(input: RecordLoginAttemptInput): LoginLogItem {
      const createdAt = input.createdAt ?? nowProvider();
      const id = createUlid(createdAt);
      const client = parseLoginClientInfo(input.userAgent);
      const ipAddress = normalizeClientIp(input.ipAddress);
      const failureReason = input.status === 'success' ? null : input.failureReason;

      const values: LoginLogRow = {
        id,
        userId: input.userId,
        username: input.username,
        displayName: input.displayName,
        ipAddress,
        deviceName: client.deviceName,
        osName: client.osName,
        browserName: client.browserName,
        status: input.status,
        failureReason,
        createdAt,
      };

      orm.insert(loginLogs).values(values).run();
      return toLoginLogItem(values);
    },

    purgeExpired,

    listLogs(query: LoginLogsQueryInput, nowOverride?: number): LoginLogsResponse {
      const now = nowOverride ?? nowProvider();
      const cutoff = now - LOGIN_LOG_RETENTION_MS;
      purgeExpired(now);

      const hasAnyRow = orm
        .select({ id: loginLogs.id })
        .from(loginLogs)
        .where(gt(loginLogs.createdAt, cutoff))
        .limit(1)
        .get();
      const hasAny = hasAnyRow !== undefined;

      const conditions: SQL[] = [gt(loginLogs.createdAt, cutoff)];
      if (query.username) {
        conditions.push(eq(loginLogs.username, query.username));
      }
      if (query.status !== 'all') {
        conditions.push(eq(loginLogs.status, query.status));
      }
      if (query.from !== undefined) {
        conditions.push(gte(loginLogs.createdAt, query.from));
      }
      if (query.to !== undefined) {
        conditions.push(lt(loginLogs.createdAt, query.to));
      }

      const whereClause = and(...conditions);

      const countRow = orm
        .select({ count: sql<number>`count(*)` })
        .from(loginLogs)
        .where(whereClause)
        .get();
      const total = typeof countRow?.count === 'number' ? countRow.count : 0;

      const rows = orm
        .select()
        .from(loginLogs)
        .where(whereClause)
        .orderBy(desc(loginLogs.createdAt), sql`rowid DESC`, desc(loginLogs.id))
        .limit(query.limit)
        .offset(query.offset)
        .all();

      return {
        logs: rows.map(toLoginLogItem),
        total,
        hasAny,
        retentionDays: LOGIN_LOG_RETENTION_DAYS,
        limit: query.limit,
        offset: query.offset,
      };
    },
  };
}

export function createLoginLogsCleanupScheduler(
  options: LoginLogsCleanupSchedulerOptions,
): LoginLogsCleanupScheduler {
  const { loginLogsService } = options;
  const intervalMs = Math.max(
    1,
    Math.trunc(options.intervalMs ?? DEFAULT_LOGIN_LOGS_CLEANUP_INTERVAL_MS),
  );
  const nowProvider = options.now ?? (() => Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;

  function runOnce(nowOverride?: number): number {
    return loginLogsService.purgeExpired(nowOverride ?? nowProvider());
  }

  function safeRun(): void {
    try {
      runOnce();
    } catch (error) {
      options.onError?.(error);
    }
  }

  function start(): void {
    if (timer) {
      return;
    }
    safeRun();
    timer = setInterval(safeRun, intervalMs);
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
    runOnce,
    isRunning(): boolean {
      return timer !== null;
    },
  };
}
