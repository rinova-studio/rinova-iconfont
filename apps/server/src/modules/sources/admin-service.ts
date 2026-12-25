import {
  ERROR_CODES,
  type AuthUser,
  type IconSourceItem,
  type IconifyCatalogItem,
  type IconifyCatalogResponse,
  type UpdateIconSourceInput,
} from '@rinova/shared';
import type { AppConfig } from '../../config.js';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { AppError } from '../../errors.js';
import {
  createCustomUrlSource,
  createLocalJsonSource,
  createLocalZipSource,
  fetchExternalText,
  isAdminActor,
  SOURCE_ADMIN_ERROR_CODES,
  type CustomZipLimits,
} from './custom-source.js';
import {
  collectIconifyMetadataIssues,
  mapIconifyCatalogItem,
  type IconifyCollectionMetadataInput,
} from './iconify-metadata.js';
import { createIconifyPreview } from './iconify-preview.js';
import { resolveSourcePrefix } from './mapping.js';
import {
  deleteSourceById,
  getSourceByCode,
  getSourceById,
  listSources,
  updateSourceRecord,
  upsertIconifySource,
} from './repository.js';
import { SYNC_ERROR_CODES, type IconSourceSyncResult, type SyncService } from './sync-service.js';

const DEFAULT_ICONIFY_API_BASE = 'https://api.iconify.design';
const MAX_ICONIFY_CATALOG_BYTES = 5 * 1024 * 1024;
const ICONIFY_PREFIX_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;

export interface AdminSourcesResponse {
  sources: IconSourceItem[];
  teamDefaultSourceIds: string[];
}

export interface AdminSourceResponse {
  source: IconSourceItem;
}

export interface AdminIconifyCatalogItem extends IconifyCatalogItem {
  missingFields: string[];
  canEnable: boolean;
}

export interface AdminIconifyCatalogResponse extends IconifyCatalogResponse {
  items: AdminIconifyCatalogItem[];
}

export type AdminSourcesConfig = Pick<AppConfig, 'offlineMode' | 'maxUploadMb'>;

export interface AdminSourcesServiceDeps {
  orm: OrmDatabase;
  sqlite: SqliteDatabase;
  config: AdminSourcesConfig;
  apiBaseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  zipLimits?: Partial<CustomZipLimits>;
}

export interface AdminSourcesService extends ReturnType<typeof createIconifyPreview> {
  listAdminSources(): AdminSourcesResponse;
  getIconifyCatalog(query?: string): Promise<AdminIconifyCatalogResponse>;
  enableIconifySource(prefix: string): Promise<IconSourceItem>;
  syncIconifySourceByPrefix(
    prefix: string,
    syncService: SyncService,
  ): Promise<IconSourceSyncResult>;
  updateSource(id: string, input: UpdateIconSourceInput): IconSourceItem;
  addCustomUrlSource(baseUrl: string): Promise<IconSourceItem>;
  importLocalJsonSource(bytes: Uint8Array | Buffer): IconSourceItem;
  importLocalZipSource(bytes: Uint8Array | Buffer): IconSourceItem;
}

export function assertAdminActor(actor: Pick<AuthUser, 'role'> | null | undefined): void {
  if (!isAdminActor(actor)) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, '需要管理员权限');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createAdminSourcesService(
  deps: AdminSourcesServiceDeps,
): AdminSourcesService {
  const { orm, sqlite, config } = deps;
  const iconifyApiBase = (deps.apiBaseUrl ?? DEFAULT_ICONIFY_API_BASE).replace(/\/+$/, '');
  const syncingPrefixes = new Set<string>();

  async function fetchIconifyCollections(): Promise<Record<string, unknown>> {
    if (config.offlineMode) {
      throw new AppError(
        503,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_OFFLINE_UNAVAILABLE,
        '离线模式下无法访问 Iconify 目录，请关闭离线模式或改用本地自定义图标源',
        { stage: 'manifest' },
      );
    }
    const url = `${iconifyApiBase}/collections`;
    const text = await fetchExternalText(url, {
      accept: 'application/json',
      maxBytes: MAX_ICONIFY_CATALOG_BYTES,
      timeoutMs: deps.timeoutMs,
      fetchImpl: deps.fetchImpl,
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AppError(
        502,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 目录接口返回非 JSON 内容',
        { url },
      );
    }
    if (!isRecord(parsed)) {
      throw new AppError(
        502,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 目录返回格式不正确',
        { url },
      );
    }
    return parsed;
  }

  function buildIconifySourceMap(): Map<string, IconSourceItem> {
    const byPrefix = new Map<string, IconSourceItem>();
    for (const source of listSources(orm)) {
      if (source.kind !== 'iconify') {
        continue;
      }
      const prefix = resolveSourcePrefix(source);
      if (prefix) {
        byPrefix.set(prefix, source);
      }
    }
    return byPrefix;
  }

  return {
    ...createIconifyPreview(deps),
    listAdminSources(): AdminSourcesResponse {
      const sources = listSources(orm);
      return {
        sources,
        teamDefaultSourceIds: sources
          .filter((source) => source.enabled && source.isDefaultScope)
          .map((source) => source.id),
      };
    },

    async getIconifyCatalog(query?: string): Promise<AdminIconifyCatalogResponse> {
      const queryText = typeof query === 'string' ? query.trim() : '';
      const catalog = await fetchIconifyCollections();
      const sourceByPrefix = buildIconifySourceMap();
      const needle = queryText.toLowerCase();
      const items: AdminIconifyCatalogItem[] = [];
      for (const [rawPrefix, rawMetadata] of Object.entries(catalog)) {
        const prefix = rawPrefix.trim();
        if (!prefix) {
          continue;
        }
        const metadataRecord = isRecord(rawMetadata) ? rawMetadata : null;
        const source = sourceByPrefix.get(prefix);
        const mapped = mapIconifyCatalogItem(
          prefix,
          metadataRecord as IconifyCollectionMetadataInput | null,
          source
            ? {
                id: source.id,
                enabled: source.enabled,
                localSynced: source.localSynced,
                activeSnapshotVer: source.activeSnapshotVer,
              }
            : null,
        );
        if (
          needle &&
          !prefix.toLowerCase().includes(needle) &&
          !mapped.name.toLowerCase().includes(needle)
        ) {
          continue;
        }
        const missingFields = collectIconifyMetadataIssues(rawMetadata);
        items.push({
          ...mapped,
          missingFields,
          canEnable: missingFields.length === 0,
        });
      }
      items.sort((left, right) => left.prefix.localeCompare(right.prefix));
      return {
        query: queryText,
        total: items.length,
        items,
      };
    },

    async enableIconifySource(rawPrefix: string): Promise<IconSourceItem> {
      const prefix = typeof rawPrefix === 'string' ? rawPrefix.trim() : '';
      if (!prefix || !ICONIFY_PREFIX_PATTERN.test(prefix)) {
        throw new AppError(
          400,
          SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
          'Iconify 图标集前缀不合法',
          { missingFields: ['prefix'] },
        );
      }
      const catalog = await fetchIconifyCollections();
      const rawMetadata = catalog[prefix];
      if (rawMetadata === undefined) {
        throw new AppError(
          404,
          SOURCE_ADMIN_ERROR_CODES.SOURCE_NOT_FOUND,
          `Iconify 图标集 ${prefix} 不存在`,
          { prefix },
        );
      }
      const missingFields = collectIconifyMetadataIssues(rawMetadata);
      if (missingFields.length > 0) {
        throw new AppError(
          400,
          SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
          `Iconify 图标集 ${prefix} 缺少必要元信息：${missingFields.join('、')}`,
          { missingFields },
        );
      }
      return upsertIconifySource(orm, {
        prefix,
        metadata: rawMetadata as IconifyCollectionMetadataInput,
        enabled: true,
      });
    },

    async syncIconifySourceByPrefix(
      rawPrefix: string,
      syncService: SyncService,
    ): Promise<IconSourceSyncResult> {
      const prefix = typeof rawPrefix === 'string' ? rawPrefix.trim() : '';
      if (!prefix || !ICONIFY_PREFIX_PATTERN.test(prefix)) {
        throw new AppError(
          400,
          SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
          'Iconify 图标集前缀不合法',
          { missingFields: ['prefix'] },
        );
      }
      if (config.offlineMode) {
        throw new AppError(
          503,
          SOURCE_ADMIN_ERROR_CODES.SOURCE_OFFLINE_UNAVAILABLE,
          '离线模式下无法同步 Iconify 图库，请关闭离线模式后重试',
          { stage: 'sync' },
        );
      }
      const prefixKey = prefix.toLowerCase();
      if (syncingPrefixes.has(prefixKey)) {
        throw new AppError(
          409,
          SYNC_ERROR_CODES.SYNC_IN_PROGRESS,
          '该图标集正在同步中，请稍后再试',
        );
      }

      syncingPrefixes.add(prefixKey);
      let createdId: string | null = null;
      try {
        const existing = getSourceByCode(orm, `iconify:${prefix}`);
        if (existing && !existing.enabled) {
          throw new AppError(
            400,
            SOURCE_ADMIN_ERROR_CODES.SOURCE_DISABLED,
            '该图标集已停用，无法直接同步',
          );
        }

        let target = existing;
        if (!target) {
          const catalog = await fetchIconifyCollections();
          const rawMetadata = catalog[prefix];
          if (rawMetadata === undefined) {
            throw new AppError(
              404,
              SOURCE_ADMIN_ERROR_CODES.SOURCE_NOT_FOUND,
              `Iconify 图标集 ${prefix} 不存在`,
              { prefix },
            );
          }
          const missingFields = collectIconifyMetadataIssues(rawMetadata);
          if (missingFields.length > 0) {
            throw new AppError(
              400,
              SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
              `Iconify 图标集 ${prefix} 缺少必要元信息：${missingFields.join('、')}`,
              { missingFields },
            );
          }
          // 首次同步前保持未启用，避免跳过本地同步直接暴露为「在线可用」
          target = upsertIconifySource(orm, {
            prefix,
            metadata: rawMetadata as IconifyCollectionMetadataInput,
            enabled: false,
          });
          createdId = target.id;
        }

        const result = await syncService.syncIconifySource(target.id);
        if (result.success) {
          const finalSource = result.source.enabled
            ? result.source
            : updateSourceRecord(orm, result.source.id, { enabled: true });
          createdId = null;
          return {
            source: finalSource,
            success: true,
            error: null,
          };
        }

        if (createdId) {
          deleteSourceById(orm, createdId);
          createdId = null;
        }
        return result;
      } catch (error) {
        if (createdId) {
          deleteSourceById(orm, createdId);
        }
        throw error;
      } finally {
        syncingPrefixes.delete(prefixKey);
      }
    },

    updateSource(id: string, input: UpdateIconSourceInput): IconSourceItem {
      const existing = getSourceById(orm, id);
      if (!existing) {
        throw new AppError(404, SOURCE_ADMIN_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
      }
      const patch: {
        name?: string;
        enabled?: boolean;
        isDefaultScope?: boolean;
      } = {};
      if (input.name !== undefined) {
        const trimmed = input.name.trim();
        if (!trimmed) {
          throw new AppError(
            400,
            SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
            '来源名称不能为空',
            { missingFields: ['name'] },
          );
        }
        if (trimmed.length > 80) {
          throw new AppError(
            400,
            SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
            '来源名称不能超过 80 个字符',
            { field: 'name' },
          );
        }
        patch.name = trimmed;
      }
      const finalEnabled = input.enabled ?? existing.enabled;
      if (input.isDefaultScope === true && !finalEnabled) {
        throw new AppError(
          400,
          SOURCE_ADMIN_ERROR_CODES.SOURCE_DISABLED,
          '已停用的图标源不能设为团队默认范围',
        );
      }
      let nextDefault = existing.isDefaultScope;
      if (input.isDefaultScope !== undefined) {
        nextDefault = input.isDefaultScope;
      }
      if (!finalEnabled) {
        nextDefault = false;
      }
      if (input.enabled !== undefined) {
        patch.enabled = input.enabled;
      }
      if (nextDefault !== existing.isDefaultScope) {
        patch.isDefaultScope = nextDefault;
      }
      return updateSourceRecord(orm, id, patch);
    },

    async addCustomUrlSource(baseUrl: string): Promise<IconSourceItem> {
      return createCustomUrlSource(
        {
          orm,
          sqlite,
          offlineMode: config.offlineMode,
          timeoutMs: deps.timeoutMs,
          fetchImpl: deps.fetchImpl,
        },
        baseUrl,
      );
    },

    importLocalJsonSource(bytes: Uint8Array | Buffer): IconSourceItem {
      return createLocalJsonSource(orm, sqlite, bytes, {
        maxUploadBytes: config.maxUploadMb * 1024 * 1024,
      });
    },

    importLocalZipSource(bytes: Uint8Array | Buffer): IconSourceItem {
      return createLocalZipSource(orm, sqlite, bytes, {
        maxUploadBytes: config.maxUploadMb * 1024 * 1024,
        limits: deps.zipLimits,
      });
    },
  };
}
