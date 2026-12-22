import type {
  IconSourceItem,
  MemberSourcesResponse,
  SourceFetchIconsInput,
  SourceFetchIconsResponse,
  SourceIconItem,
  SourceSearchError,
  SourceSearchInput,
  SourceSearchResponse,
  SourceSearchStatus,
  UpdateSearchScopeInput,
  UserSearchScopeResponse,
} from '@rinova/shared';
import type { AppConfig } from '../../config.js';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { AppError } from '../../errors.js';
import {
  SourceAdapterError,
  SOURCE_ERROR_CODES,
  type IconSourceAdapter,
} from './adapter.js';
import { LocalFtsAdapter } from './local-fts.js';
import { readConfigString } from './mapping.js';
import { CustomUrlAdapter, IconifyOnlineAdapter } from './online-adapters.js';
import { getSourceById, listEnabledSources, listSources } from './repository.js';
import {
  getUserSearchScope,
  setUserSearchScope,
} from './scope.js';

export interface SourcesService {
  listMemberSources(userId: string): MemberSourcesResponse;
  getScope(userId: string): UserSearchScopeResponse;
  updateScope(userId: string, input: UpdateSearchScopeInput): UserSearchScopeResponse;
  search(userId: string, input: SourceSearchInput): Promise<SourceSearchResponse>;
  fetchIcons(input: SourceFetchIconsInput): Promise<SourceFetchIconsResponse>;
}

export interface SourcesServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  config: AppConfig;
  timeoutMs?: number;
  apiBaseUrl?: string;
}

export function createSourcesService(deps: SourcesServiceDeps): SourcesService {
  const { sqlite, orm, config } = deps;

  function createAdapter(source: IconSourceItem): IconSourceAdapter {
    if (source.kind === 'custom_url') {
      return new CustomUrlAdapter({
        source,
        offlineMode: config.offlineMode,
        timeoutMs: deps.timeoutMs,
      });
    }
    if (source.kind === 'iconify') {
      if (source.localSynced && source.activeSnapshotVer > 0) {
        return new LocalFtsAdapter({ sqlite, orm }, source);
      }
      return new IconifyOnlineAdapter({
        source,
        offlineMode: config.offlineMode,
        apiBaseUrl:
          deps.apiBaseUrl ?? readConfigString(source.config, 'apiBaseUrl') ?? undefined,
        timeoutMs: deps.timeoutMs,
      });
    }
    return new LocalFtsAdapter({ sqlite, orm }, source);
  }

  function errorParts(error: unknown): { code: string; message: string } {
    if (error instanceof SourceAdapterError) {
      return { code: error.code, message: error.message };
    }
    if (error instanceof Error) {
      return { code: SOURCE_ERROR_CODES.SOURCE_SEARCH_FAILED, message: error.message };
    }
    return { code: SOURCE_ERROR_CODES.SOURCE_SEARCH_FAILED, message: '图标源检索失败' };
  }

  return {
    listMemberSources(userId: string): MemberSourcesResponse {
      return {
        sources: listEnabledSources(orm),
        scope: getUserSearchScope(orm, userId),
        offlineMode: config.offlineMode,
      };
    },

    getScope(userId: string): UserSearchScopeResponse {
      return getUserSearchScope(orm, userId);
    },

    updateScope(userId: string, input: UpdateSearchScopeInput): UserSearchScopeResponse {
      if (input.useTeamDefault !== true && input.sourceIds !== undefined) {
        const allSources = listSources(orm);
        const byId = new Map(allSources.map((source) => [source.id, source]));
        const unknownSourceIds = input.sourceIds.filter((id) => !byId.has(id));
        if (unknownSourceIds.length > 0) {
          throw new AppError(
            400,
            SOURCE_ERROR_CODES.SOURCE_NOT_FOUND,
            '搜索范围包含不存在的图标源',
            { unknownSourceIds },
          );
        }
        const disabledSourceIds = input.sourceIds.filter((id) => !byId.get(id)?.enabled);
        if (disabledSourceIds.length > 0) {
          throw new AppError(
            400,
            SOURCE_ERROR_CODES.SOURCE_DISABLED,
            '已停用的图标源不能加入搜索范围',
            { disabledSourceIds },
          );
        }
      }
      return setUserSearchScope(orm, userId, input);
    },

    async search(userId: string, input: SourceSearchInput): Promise<SourceSearchResponse> {
      const scope = getUserSearchScope(orm, userId);
      const requestedIds =
        input.sourceIds !== undefined
          ? Array.from(new Set(input.sourceIds))
          : Array.from(new Set(scope.effectiveSourceIds));
      const enabled = listEnabledSources(orm);
      const enabledById = new Map(enabled.map((source) => [source.id, source]));
      const finalSources = requestedIds
        .map((id) => enabledById.get(id))
        .filter((source): source is IconSourceItem => Boolean(source));
      if (finalSources.length === 0) {
        throw new AppError(
          400,
          SOURCE_ERROR_CODES.ALL_SELECTED_SOURCES_DISABLED,
          requestedIds.length > 0
            ? '所选图标源均已停用，请重新选择搜索范围'
            : '当前没有已选用的可用图标源，请先选择搜索范围',
          {
            requestedSourceIds: requestedIds,
            effectiveSourceIds: scope.effectiveSourceIds,
            enabledSourceIds: enabled.map((source) => source.id),
          },
        );
      }

      const settled = await Promise.allSettled(
        finalSources.map(async (source) => {
          const adapter = createAdapter(source);
          return adapter.search({
            query: input.query,
            start: input.start,
            limit: input.limit,
            timeoutMs: deps.timeoutMs,
          });
        }),
      );

      const results: SourceIconItem[] = [];
      const sourceErrors: SourceSearchError[] = [];
      const sourceStatuses: SourceSearchStatus[] = [];
      settled.forEach((outcome, index) => {
        const source = finalSources[index]!;
        if (outcome.status === 'fulfilled') {
          results.push(...outcome.value.results);
          sourceStatuses.push({
            sourceId: source.id,
            sourceCode: source.code,
            sourceName: source.name,
            status: 'ok',
            resultCount: outcome.value.results.length,
            nextStart: outcome.value.hasMore ? input.start + input.limit : null,
            message: null,
          });
        } else {
          const parts = errorParts(outcome.reason);
          sourceErrors.push({
            sourceId: source.id,
            sourceCode: source.code,
            sourceName: source.name,
            ...parts,
          });
          sourceStatuses.push({
            sourceId: source.id,
            sourceCode: source.code,
            sourceName: source.name,
            status: 'error',
            resultCount: 0,
            message: parts.message,
          });
        }
      });

      return {
        query: input.query,
        limit: input.limit,
        start: input.start,
        results,
        sourceErrors,
        sourceStatuses,
      };
    },

    async fetchIcons(input: SourceFetchIconsInput): Promise<SourceFetchIconsResponse> {
      const source = getSourceById(orm, input.sourceId);
      if (!source) {
        throw new AppError(404, SOURCE_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
      }
      if (!source.enabled) {
        throw new AppError(400, SOURCE_ERROR_CODES.SOURCE_DISABLED, '图标源已停用');
      }
      try {
        const adapter = createAdapter(source);
        return await adapter.fetchIcons({
          iconKeys: input.iconKeys,
          timeoutMs: deps.timeoutMs,
        });
      } catch (error) {
        const parts = errorParts(error);
        return {
          icons: [],
          failures: input.iconKeys.map((iconKey) => ({
            iconKey,
            code: parts.code,
            message: parts.message,
          })),
        };
      }
    },
  };
}
