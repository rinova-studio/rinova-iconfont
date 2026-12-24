import { sanitizeSvg, SvgEngineError, type SanitizeResult } from '@rinova/svg-engine';
import { and, asc, eq, isNotNull, lte, ne } from 'drizzle-orm';
import {
  APP_VERSION,
  sourceScheduleFrequencySchema,
  type IconSourceItem,
  type SourceScheduleFrequency,
  type SourceSyncStatus,
  type UpdateSourceScheduleInput,
} from '@rinova/shared';
import type { AppConfig } from '../../config.js';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { iconSources, sourceIcons } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { SourceAdapterError } from './adapter.js';
import {
  mapSourceRow,
  parseSourceConfig,
  resolveSourcePrefix,
  serializeSourceConfig,
} from './mapping.js';
import { getSourceById, getSourceRowById } from './repository.js';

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

export const SYNC_SCHEDULE_FREQUENCY_MS: Record<SourceScheduleFrequency, number> = {
  hourly: 3_600_000,
  daily: 86_400_000,
  weekly: 604_800_000,
};

export const SYNC_SCHEDULE_CRON: Record<SourceScheduleFrequency, string> = {
  hourly: '0 * * * *',
  daily: '0 0 * * *',
  weekly: '0 0 * * 0',
};

export const SYNC_DEFAULT_FREQUENCY: SourceScheduleFrequency = 'daily';
export const SYNC_DEFAULT_API_BASE_URL = 'https://api.iconify.design';
export const SYNC_DEFAULT_BATCH_SIZE = 200;
export const SYNC_DEFAULT_TIMEOUT_MS = 15_000;
export const SYNC_DEFAULT_MAX_RETRIES = 1;
export const SYNC_DEFAULT_RETRY_DELAY_MS = 200;
export const SYNC_DEFAULT_ICON_SIZE = 24;

export interface IconSourceSyncResult {
  source: IconSourceItem;
  success: boolean;
  error: string | null;
}

export interface UpdateSourceSyncScheduleInput {
  enabled: boolean;
  frequency?: SourceScheduleFrequency;
}

export type UpdateSourceSyncScheduleRequest = UpdateSourceScheduleInput;

export interface SourceSyncStatusResponse {
  sourceId: string;
  sourceCode: string;
  sourceName: string;
  sourceKind: IconSourceItem['kind'];
  enabled: boolean;
  localSynced: boolean;
  activeSnapshotVer: number;
  iconCount: number;
  lastSyncStatus: SourceSyncStatus;
  lastSyncAt: number | null;
  lastSyncError: string | null;
  syncScheduleEnabled: boolean;
  frequency: SourceScheduleFrequency | null;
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

export interface SyncServiceConfig {
  offlineMode: boolean;
}

export interface SyncServiceOptions {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  config: Pick<AppConfig, 'offlineMode'>;
  apiBaseUrl?: string;
  timeoutMs?: number;
  batchSize?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface SyncService {
  syncIconifySource(sourceId: string): Promise<IconSourceSyncResult>;
  getSyncStatus(sourceId: string): SourceSyncStatusResponse;
  updateSchedule(sourceId: string, input: UpdateSourceSyncScheduleInput, now?: number): IconSourceItem;
  listDueSources(now?: number): IconSourceItem[];
  isSyncing(sourceId: string): boolean;
}

interface IconifyIconPayload {
  body?: unknown;
  width?: unknown;
  height?: unknown;
}

interface IconifyBatchPayload {
  prefix?: unknown;
  width?: unknown;
  height?: unknown;
  icons?: unknown;
  aliases?: unknown;
}

interface PreparedSourceIcon {
  iconKey: string;
  displayName: string;
  tagsText: string;
  category: string | null;
  svgBody: string;
  width: number;
  height: number;
  viewBox: string;
}

interface CollectionManifest {
  names: string[];
  categoryByName: Map<string, string | null>;
  total: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function formatFailure(code: string, message: string): string {
  return `${message}（${code}）`;
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function computeNextSyncAt(frequency: SourceScheduleFrequency, from: number): number {
  return from + SYNC_SCHEDULE_FREQUENCY_MS[frequency];
}

export function resolveScheduleFrequency(
  source: Pick<IconSourceItem, 'config' | 'syncCronExpr'>,
): SourceScheduleFrequency | null {
  const fromConfig = source.config.syncFrequency;
  if (typeof fromConfig === 'string') {
    const parsed = sourceScheduleFrequencySchema.safeParse(fromConfig);
    if (parsed.success) {
      return parsed.data;
    }
  }
  if (source.syncCronExpr) {
    const trimmed = source.syncCronExpr.trim();
    for (const frequency of ['hourly', 'daily', 'weekly'] as const) {
      if (trimmed === frequency || trimmed === SYNC_SCHEDULE_CRON[frequency]) {
        return frequency;
      }
    }
  }
  return null;
}

export function listDueSyncSources(orm: OrmDatabase, now: number): IconSourceItem[] {
  return orm
    .select()
    .from(iconSources)
    .where(
      and(
        eq(iconSources.kind, 'iconify'),
        eq(iconSources.localSynced, true),
        eq(iconSources.syncScheduleEnabled, true),
        isNotNull(iconSources.nextSyncAt),
        lte(iconSources.nextSyncAt, now),
      ),
    )
    .orderBy(asc(iconSources.nextSyncAt), asc(iconSources.code), asc(iconSources.id))
    .all()
    .map(mapSourceRow);
}

export function buildSyncStatus(source: IconSourceItem, isSyncing: boolean): SourceSyncStatusResponse {
  return {
    sourceId: source.id,
    sourceCode: source.code,
    sourceName: source.name,
    sourceKind: source.kind,
    enabled: source.enabled,
    localSynced: source.localSynced,
    activeSnapshotVer: source.activeSnapshotVer,
    iconCount: source.iconCount,
    lastSyncStatus: source.lastSyncStatus,
    lastSyncAt: source.lastSyncAt,
    lastSyncError: source.lastSyncError,
    syncScheduleEnabled: source.syncScheduleEnabled,
    frequency: resolveScheduleFrequency(source),
    syncCronExpr: source.syncCronExpr,
    nextSyncAt: source.nextSyncAt,
    isSyncing,
    updatedAt: source.updatedAt,
  };
}

function validatePrefix(prefix: string, data: Record<string, unknown>, label: string): void {
  if (typeof data.prefix !== 'string' || data.prefix.trim().length === 0) {
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      `${label}响应缺少 prefix`,
    );
  }
  if (data.prefix !== prefix) {
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      `${label}响应前缀 ${data.prefix} 与请求前缀 ${prefix} 不一致`,
    );
  }
}

function parseCollectionManifest(prefix: string, data: unknown): CollectionManifest {
  if (!isRecord(data)) {
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      'Iconify 图标集清单返回格式不正确',
    );
  }
  validatePrefix(prefix, data, '图标集清单');
  let total: number | null = null;
  if (data.total !== undefined) {
    if (typeof data.total !== 'number' || !Number.isFinite(data.total) || data.total < 0) {
      throw new SourceAdapterError(
        SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 图标集清单的 total 字段不合法',
      );
    }
    total = Math.trunc(data.total);
  }
  const names: string[] = [];
  const categoryByName = new Map<string, string | null>();
  const addName = (raw: unknown, category: string | null): void => {
    if (typeof raw !== 'string') {
      return;
    }
    const name = raw.trim();
    if (name.length === 0) {
      return;
    }
    if (!categoryByName.has(name)) {
      names.push(name);
      categoryByName.set(name, category);
      return;
    }
    if (category && categoryByName.get(name) === null) {
      categoryByName.set(name, category);
    }
  };
  if (data.uncategorized !== undefined) {
    if (!Array.isArray(data.uncategorized)) {
      throw new SourceAdapterError(
        SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 图标集清单的 uncategorized 字段不合法',
      );
    }
    for (const item of data.uncategorized) {
      addName(item, null);
    }
  }
  if (data.categories !== undefined && data.categories !== null) {
    if (!isRecord(data.categories)) {
      throw new SourceAdapterError(
        SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 图标集清单的 categories 字段不合法',
      );
    }
    for (const [category, list] of Object.entries(data.categories)) {
      if (!Array.isArray(list)) {
        continue;
      }
      for (const item of list) {
        addName(item, category);
      }
    }
  }
  if (data.hidden !== undefined) {
    if (!Array.isArray(data.hidden)) {
      throw new SourceAdapterError(
        SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 图标集清单的 hidden 字段不合法',
      );
    }
    for (const item of data.hidden) {
      addName(item, null);
    }
  }
  if (names.length === 0) {
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      'Iconify 图标集清单为空',
    );
  }
  if (total !== null && total > names.length) {
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SYNC_COUNT_MISMATCH,
      `图标集清单不完整：接口声明 ${total} 枚，实际仅获取 ${names.length} 枚`,
    );
  }
  return { names, categoryByName, total };
}

function resolveIconPayload(
  payload: Record<string, unknown>,
  name: string,
  seen: Set<string>,
): IconifyIconPayload | null {
  if (seen.has(name)) {
    return null;
  }
  seen.add(name);
  if (isRecord(payload.icons)) {
    const direct = payload.icons[name];
    if (isRecord(direct)) {
      return direct as IconifyIconPayload;
    }
  }
  if (isRecord(payload.aliases)) {
    const alias = payload.aliases[name];
    if (isRecord(alias) && typeof alias.parent === 'string') {
      return resolveIconPayload(payload, alias.parent, seen);
    }
  }
  return null;
}

function buildRawSvg(body: string, width: number, height: number): string {
  const trimmed = body.trim();
  if (/^<svg[\s>]/i.test(trimmed)) {
    return trimmed;
  }
  const xlinkAttr = /\bxlink:/i.test(body) ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;
}

function parseIconBatch(
  sourceId: string,
  prefix: string,
  manifest: CollectionManifest,
  batch: string[],
  data: unknown,
): PreparedSourceIcon[] {
  if (!isRecord(data)) {
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      'Iconify 图标数据返回格式不正确',
      { sourceId },
    );
  }
  validatePrefix(prefix, data, '图标数据');
  const payload = data as IconifyBatchPayload & Record<string, unknown>;
  const defaultWidth = toPositiveNumber(payload.width, SYNC_DEFAULT_ICON_SIZE);
  const defaultHeight = toPositiveNumber(payload.height, defaultWidth);
  const prepared: PreparedSourceIcon[] = [];
  const missing: string[] = [];
  for (const name of batch) {
    const icon = resolveIconPayload(payload as Record<string, unknown>, name, new Set<string>());
    const body = icon && typeof icon.body === 'string' ? icon.body.trim() : '';
    if (!icon || body.length === 0) {
      missing.push(name);
      continue;
    }
    const width = toPositiveNumber(icon.width, defaultWidth);
    const height = toPositiveNumber(icon.height, defaultHeight);
    let sanitized: SanitizeResult;
    try {
      sanitized = sanitizeSvg(buildRawSvg(body, width, height));
    } catch (error) {
      if (error instanceof SvgEngineError) {
        throw new SourceAdapterError(
          SYNC_ERROR_CODES.SYNC_SVG_INVALID,
          `图标 ${name} 的 SVG 未通过安全校验：${error.message}`,
          { sourceId, details: { iconKey: name, svgCode: error.code } },
        );
      }
      throw new SourceAdapterError(
        SYNC_ERROR_CODES.SYNC_SVG_INVALID,
        `图标 ${name} 的 SVG 处理失败`,
        { sourceId, cause: error },
      );
    }
    prepared.push({
      iconKey: name,
      displayName: name,
      tagsText: '',
      category: manifest.categoryByName.get(name) ?? null,
      svgBody: sanitized.sanitizedSvg,
      width,
      height,
      viewBox: sanitized.viewBox,
    });
  }
  if (missing.length > 0) {
    const preview = missing.slice(0, 5).join('、');
    throw new SourceAdapterError(
      SYNC_ERROR_CODES.SYNC_COUNT_MISMATCH,
      `图标数据缺失：${preview}${missing.length > 5 ? ` 等 ${missing.length} 枚` : ''}`,
      { sourceId, details: { missingIcons: missing } },
    );
  }
  return prepared;
}

export function createSyncService(options: SyncServiceOptions): SyncService {
  const { sqlite, orm } = options;
  const offlineMode = options.config.offlineMode;
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const timeoutMs = Math.max(1, options.timeoutMs ?? SYNC_DEFAULT_TIMEOUT_MS);
  const batchSize = Math.max(1, Math.trunc(options.batchSize ?? SYNC_DEFAULT_BATCH_SIZE));
  const maxRetries = Math.max(0, Math.trunc(options.maxRetries ?? SYNC_DEFAULT_MAX_RETRIES));
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? SYNC_DEFAULT_RETRY_DELAY_MS);
  const nowProvider = options.now ?? (() => Date.now());
  const syncingSourceIds = new Set<string>();

  async function fetchJson(url: string, sourceId: string): Promise<unknown> {
    const maxAttempts = maxRetries + 1;
    let lastError: SourceAdapterError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      try {
        let response: Response;
        try {
          response = await fetchImpl(url, {
            method: 'GET',
            credentials: 'omit',
            headers: {
              Accept: 'application/json',
              'User-Agent': `Rinova-Iconfont/${APP_VERSION} (icon-source-sync)`,
            },
            signal: controller.signal,
          });
        } catch (error) {
          lastError = timedOut
            ? new SourceAdapterError(
                SYNC_ERROR_CODES.SOURCE_TIMEOUT,
                'Iconify 接口请求超时',
                { sourceId, cause: error },
              )
            : new SourceAdapterError(
                SYNC_ERROR_CODES.SOURCE_UNAVAILABLE,
                'Iconify 服务不可达，请检查网络后重试',
                { sourceId, cause: error },
              );
          if (attempt < maxAttempts) {
            await delay(retryDelayMs);
            continue;
          }
          throw lastError;
        }
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          lastError = new SourceAdapterError(
            SYNC_ERROR_CODES.SOURCE_UNAVAILABLE,
            `Iconify 接口返回错误状态 ${response.status}`,
            { sourceId, details: { status: response.status } },
          );
          if (retryable && attempt < maxAttempts) {
            await delay(retryDelayMs);
            continue;
          }
          throw lastError;
        }
        try {
          return (await response.json()) as unknown;
        } catch (error) {
          if (timedOut) {
            lastError = new SourceAdapterError(
              SYNC_ERROR_CODES.SOURCE_TIMEOUT,
              'Iconify 接口请求超时',
              { sourceId, cause: error },
            );
            if (attempt < maxAttempts) {
              await delay(retryDelayMs);
              continue;
            }
            throw lastError;
          }
          throw new SourceAdapterError(
            SYNC_ERROR_CODES.SOURCE_INVALID_RESPONSE,
            'Iconify 接口返回非 JSON 内容',
            { sourceId, cause: error },
          );
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw (
      lastError ??
      new SourceAdapterError(
        SYNC_ERROR_CODES.SOURCE_UNAVAILABLE,
        'Iconify 服务不可达，请稍后重试',
        { sourceId },
      )
    );
  }

  function cleanupResidualSnapshot(sourceId: string, snapshotVer: number): void {
    try {
      withImmediateTransaction(sqlite, () => {
        orm
          .delete(sourceIcons)
          .where(
            and(
              eq(sourceIcons.sourceId, sourceId),
              eq(sourceIcons.snapshotVer, snapshotVer),
            ),
          )
          .run();
      });
    } catch {
      return;
    }
  }

  function recordFailure(
    sourceId: string,
    snapshotVer: number,
    code: string,
    message: string,
  ): IconSourceItem | null {
    cleanupResidualSnapshot(sourceId, snapshotVer);
    const failedAt = nowProvider();
    const row = getSourceRowById(orm, sourceId);
    if (!row) {
      return null;
    }
    const formatted = formatFailure(code, message);
    const patch: Partial<typeof iconSources.$inferInsert> = {
      lastSyncStatus: 'failed',
      lastSyncError: formatted,
      updatedAt: failedAt,
    };
    if (row.syncScheduleEnabled && (row.nextSyncAt === null || row.nextSyncAt <= failedAt)) {
      const mapped = mapSourceRow(row);
      const frequency = resolveScheduleFrequency(mapped) ?? SYNC_DEFAULT_FREQUENCY;
      patch.nextSyncAt = computeNextSyncAt(frequency, failedAt);
    }
    orm.update(iconSources).set(patch).where(eq(iconSources.id, sourceId)).run();
    return getSourceById(orm, sourceId);
  }

  function recordFailureResult(
    sourceId: string,
    snapshotVer: number,
    code: string,
    message: string,
  ): IconSourceSyncResult {
    const latest = recordFailure(sourceId, snapshotVer, code, message);
    if (!latest) {
      throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
    }
    return { source: latest, success: false, error: formatFailure(code, message) };
  }

  function writeSnapshot(
    sourceId: string,
    nextVer: number,
    prepared: PreparedSourceIcon[],
  ): void {
    const insertStmt = sqlite.prepare(
      `INSERT INTO source_icons (id, source_id, snapshot_ver, icon_key, display_name, tags_text, category, svg_body, width, height, view_box, license_override)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    );
    const chunkSize = Math.max(1, batchSize);
    for (let start = 0; start < prepared.length; start += chunkSize) {
      const chunk = prepared.slice(start, start + chunkSize);
      withImmediateTransaction(sqlite, () => {
        if (start === 0) {
          orm
            .delete(sourceIcons)
            .where(
              and(
                eq(sourceIcons.sourceId, sourceId),
                eq(sourceIcons.snapshotVer, nextVer),
              ),
            )
            .run();
        }
        for (const icon of chunk) {
          insertStmt.run(
            `${sourceId}:${nextVer}:${icon.iconKey}`,
            sourceId,
            nextVer,
            icon.iconKey,
            icon.displayName,
            icon.tagsText,
            icon.category,
            icon.svgBody,
            icon.width,
            icon.height,
            icon.viewBox,
          );
        }
      });
    }
  }

  function activateSnapshot(sourceId: string, nextVer: number, expectedCount: number): void {
    withImmediateTransaction(sqlite, () => {
      const countRow = sqlite
        .prepare('SELECT COUNT(*) AS count FROM source_icons WHERE source_id = ? AND snapshot_ver = ?')
        .get(sourceId, nextVer) as { count: number } | undefined;
      const dbCount = Number(countRow?.count ?? 0);
      if (dbCount !== expectedCount) {
        throw new SourceAdapterError(
          SYNC_ERROR_CODES.SYNC_COUNT_MISMATCH,
          `写入条数校验失败：期望 ${expectedCount} 枚，实际 ${dbCount} 枚`,
          { sourceId, details: { expected: expectedCount, actual: dbCount } },
        );
      }
      const latestRow = getSourceRowById(orm, sourceId);
      if (!latestRow) {
        throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
      }
      const completedAt = nowProvider();
      const mapped = mapSourceRow(latestRow);
      const frequency = resolveScheduleFrequency(mapped) ?? SYNC_DEFAULT_FREQUENCY;
      let nextSyncAt = latestRow.nextSyncAt;
      if (
        latestRow.syncScheduleEnabled &&
        (nextSyncAt === null || nextSyncAt <= completedAt)
      ) {
        nextSyncAt = computeNextSyncAt(frequency, completedAt);
      }
      orm
        .update(iconSources)
        .set({
          localSynced: true,
          activeSnapshotVer: nextVer,
          iconCount: expectedCount,
          lastSyncStatus: 'success',
          lastSyncAt: completedAt,
          lastSyncError: null,
          nextSyncAt,
          updatedAt: completedAt,
        })
        .where(eq(iconSources.id, sourceId))
        .run();
      orm
        .delete(sourceIcons)
        .where(
          and(
            eq(sourceIcons.sourceId, sourceId),
            ne(sourceIcons.snapshotVer, nextVer),
          ),
        )
        .run();
    });
  }

  async function syncIconifySource(sourceId: string): Promise<IconSourceSyncResult> {
    const initialRow = getSourceRowById(orm, sourceId);
    if (!initialRow) {
      throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
    }
    if (initialRow.kind !== 'iconify') {
      throw new AppError(
        400,
        SYNC_ERROR_CODES.SOURCE_NOT_SUPPORTED,
        '仅 Iconify 图标源支持本地同步',
      );
    }
    if (syncingSourceIds.has(sourceId)) {
      throw new AppError(
        409,
        SYNC_ERROR_CODES.SYNC_IN_PROGRESS,
        '该图标集正在同步中，请稍后再试',
      );
    }
    syncingSourceIds.add(sourceId);
    const nextVer = initialRow.activeSnapshotVer + 1;
    try {
      const startedAt = nowProvider();
      orm
        .update(iconSources)
        .set({
          lastSyncStatus: 'syncing',
          lastSyncError: null,
          updatedAt: startedAt,
        })
        .where(eq(iconSources.id, sourceId))
        .run();

      if (offlineMode) {
        return recordFailureResult(
          sourceId,
          nextVer,
          SYNC_ERROR_CODES.SOURCE_UNAVAILABLE,
          '离线模式下无法同步图标集',
        );
      }

      const source = mapSourceRow(initialRow);
      const missingFields: string[] = [];
      if (source.name.trim().length === 0) {
        missingFields.push('name');
      }
      if (source.author.trim().length === 0) {
        missingFields.push('author');
      }
      if (source.license.trim().length === 0) {
        missingFields.push('license');
      }
      if (missingFields.length > 0) {
        const message = `图标源缺少必要元信息：${missingFields.join('、')}`;
        return recordFailureResult(
          sourceId,
          nextVer,
          SYNC_ERROR_CODES.SOURCE_INVALID_METADATA,
          message,
        );
      }
      const prefix = resolveSourcePrefix(source);
      if (!prefix) {
        const message = `图标源 ${source.name} 缺少 Iconify 集合前缀`;
        return recordFailureResult(
          sourceId,
          nextVer,
          SYNC_ERROR_CODES.SOURCE_INVALID_CONFIG,
          message,
        );
      }

      const apiBaseUrl = (
        options.apiBaseUrl ??
        (typeof source.config.apiBaseUrl === 'string' && source.config.apiBaseUrl.trim().length > 0
          ? source.config.apiBaseUrl.trim()
          : undefined) ??
        SYNC_DEFAULT_API_BASE_URL
      ).replace(/\/+$/, '');

      const collectionUrl = new URL(`${apiBaseUrl}/collection`);
      collectionUrl.searchParams.set('prefix', prefix);
      const collectionData = await fetchJson(collectionUrl.href, sourceId);
      const manifest = parseCollectionManifest(prefix, collectionData);

      const prepared: PreparedSourceIcon[] = [];
      const seen = new Set<string>();
      for (let start = 0; start < manifest.names.length; start += batchSize) {
        const batch = manifest.names.slice(start, start + batchSize);
        const iconsUrl = new URL(`${apiBaseUrl}/${encodeURIComponent(prefix)}.json`);
        iconsUrl.searchParams.set('icons', batch.join(','));
        const batchData = await fetchJson(iconsUrl.href, sourceId);
        const icons = parseIconBatch(sourceId, prefix, manifest, batch, batchData);
        for (const icon of icons) {
          if (!seen.has(icon.iconKey)) {
            seen.add(icon.iconKey);
            prepared.push(icon);
          }
        }
      }
      if (prepared.length !== manifest.names.length || seen.size !== manifest.names.length) {
        throw new SourceAdapterError(
          SYNC_ERROR_CODES.SYNC_COUNT_MISMATCH,
          `图标拉取条数不一致：清单 ${manifest.names.length} 枚，实际 ${prepared.length} 枚`,
          { sourceId },
        );
      }

      writeSnapshot(sourceId, nextVer, prepared);
      activateSnapshot(sourceId, nextVer, prepared.length);
      const latest = getSourceById(orm, sourceId);
      if (!latest) {
        throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
      }
      return { source: latest, success: true, error: null };
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        throw error;
      }
      const code =
        error instanceof SourceAdapterError
          ? error.code
          : error instanceof AppError
            ? error.code
            : SYNC_ERROR_CODES.SYNC_FAILED;
      const message =
        error instanceof SourceAdapterError || error instanceof AppError
          ? error.message
          : error instanceof Error
            ? `同步失败：${error.message}`
            : '同步过程发生异常';
      return recordFailureResult(sourceId, nextVer, code, message);
    } finally {
      syncingSourceIds.delete(sourceId);
    }
  }

  function getSyncStatus(sourceId: string): SourceSyncStatusResponse {
    const source = getSourceById(orm, sourceId);
    if (!source) {
      throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
    }
    return buildSyncStatus(source, syncingSourceIds.has(sourceId));
  }

  function updateSchedule(
    sourceId: string,
    input: UpdateSourceSyncScheduleInput,
    nowOverride?: number,
  ): IconSourceItem {
    const row = getSourceRowById(orm, sourceId);
    if (!row) {
      throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
    }
    if (row.kind !== 'iconify') {
      throw new AppError(
        400,
        SYNC_ERROR_CODES.SOURCE_NOT_SUPPORTED,
        '仅 Iconify 图标源支持定时同步',
      );
    }
    if (input.frequency !== undefined) {
      const parsed = sourceScheduleFrequencySchema.safeParse(input.frequency);
      if (!parsed.success) {
        throw new AppError(400, SYNC_ERROR_CODES.SOURCE_INVALID_CONFIG, '不支持的定时同步频率');
      }
    }
    const existingConfig = parseSourceConfig(row.configJson);
    const existingFrequency = resolveScheduleFrequency({
      config: existingConfig,
      syncCronExpr: row.syncCronExpr,
    });
    const frequency: SourceScheduleFrequency =
      input.frequency ?? existingFrequency ?? SYNC_DEFAULT_FREQUENCY;
    const at = nowOverride ?? nowProvider();
    if (input.enabled) {
      if (!row.localSynced || row.activeSnapshotVer <= 0) {
        throw new AppError(
          400,
          SYNC_ERROR_CODES.SYNC_SCHEDULE_NOT_ALLOWED,
          '请先完成首次同步后再开启定时同步',
          { reason: 'not_synced' },
        );
      }
      const config = { ...existingConfig, syncFrequency: frequency };
      orm
        .update(iconSources)
        .set({
          syncScheduleEnabled: true,
          syncCronExpr: SYNC_SCHEDULE_CRON[frequency],
          nextSyncAt: computeNextSyncAt(frequency, at),
          configJson: serializeSourceConfig(config),
          updatedAt: at,
        })
        .where(eq(iconSources.id, sourceId))
        .run();
    } else {
      const config = { ...existingConfig, syncFrequency: frequency };
      orm
        .update(iconSources)
        .set({
          syncScheduleEnabled: false,
          syncCronExpr: SYNC_SCHEDULE_CRON[frequency],
          nextSyncAt: null,
          configJson: serializeSourceConfig(config),
          updatedAt: at,
        })
        .where(eq(iconSources.id, sourceId))
        .run();
    }
    const latest = getSourceById(orm, sourceId);
    if (!latest) {
      throw new AppError(404, SYNC_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
    }
    return latest;
  }

  return {
    syncIconifySource,
    getSyncStatus,
    updateSchedule,
    listDueSources(now?: number): IconSourceItem[] {
      return listDueSyncSources(orm, now ?? nowProvider());
    },
    isSyncing(sourceId: string): boolean {
      return syncingSourceIds.has(sourceId);
    },
  };
}
