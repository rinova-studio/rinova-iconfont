import { z } from 'zod';

export const iconSourceKindSchema = z.enum([
  'iconify',
  'custom_url',
  'local_json',
  'local_zip',
]);

export type IconLibrarySourceKind = z.infer<typeof iconSourceKindSchema>;

export const sourceSyncStatusSchema = z.enum(['idle', 'syncing', 'success', 'failed']);
export type SourceSyncStatus = z.infer<typeof sourceSyncStatusSchema>;

export interface IconSourceItem {
  id: string;
  kind: IconLibrarySourceKind;
  code: string;
  name: string;
  author: string;
  license: string;
  licenseUrl: string | null;
  homepageUrl: string | null;
  enabled: boolean;
  isDefaultScope: boolean;
  config: Record<string, unknown>;
  localSynced: boolean;
  activeSnapshotVer: number;
  iconCount: number;
  syncScheduleEnabled: boolean;
  syncCronExpr: string | null;
  nextSyncAt: number | null;
  lastSyncStatus: SourceSyncStatus;
  lastSyncAt: number | null;
  lastSyncError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface UserSearchScopeResponse {
  useTeamDefault: boolean;
  sourceIds: string[];
  teamDefaultSourceIds: string[];
  effectiveSourceIds: string[];
}

export const updateSearchScopeSchema = z
  .object({
    useTeamDefault: z.boolean().optional(),
    sourceIds: z.array(z.string().min(1, '来源 ID 不能为空')).max(500, '来源数量过多').optional(),
  })
  .refine(
    (data) => data.useTeamDefault === true || data.sourceIds !== undefined,
    { message: '请选择搜索来源或恢复团队默认范围' },
  );

export type UpdateSearchScopeInput = z.infer<typeof updateSearchScopeSchema>;

export const sourceSearchSchema = z.object({
  query: z.string().trim().max(100, '搜索关键词不能超过 100 个字符'),
  sourceIds: z.array(z.string().min(1)).max(500, '来源数量过多').optional(),
  limit: z.number().int().min(1).max(100).default(24),
  start: z.number().int().min(0).default(0),
});

export type SourceSearchInput = z.infer<typeof sourceSearchSchema>;

export const sourceFetchIconsSchema = z.object({
  sourceId: z.string().min(1, '来源 ID 不能为空'),
  iconKeys: z.array(z.string().min(1, '图标标识不能为空')).min(1, '至少提供一个图标').max(100, '单次最多获取 100 枚图标'),
});

export type SourceFetchIconsInput = z.infer<typeof sourceFetchIconsSchema>;

export interface SourceIconItem {
  sourceId: string;
  sourceCode: string;
  sourceKind: IconLibrarySourceKind;
  sourceName: string;
  iconKey: string;
  iconName: string;
  displayName: string;
  svg: string;
  width: number;
  height: number;
  viewBox: string;
  author: string;
  license: string;
  licenseUrl: string | null;
  sourceUrl: string | null;
  collectionName: string | null;
  originalId: string;
  local: boolean;
}

export interface SourceSearchError {
  sourceId: string;
  sourceCode: string;
  sourceName: string;
  code: string;
  message: string;
}

export interface SourceSearchStatus {
  sourceId: string;
  sourceCode: string;
  sourceName: string;
  status: 'ok' | 'error';
  resultCount: number;
  nextStart?: number | null;
  message: string | null;
}

export interface SourceSearchResponse {
  query: string;
  limit: number;
  start: number;
  results: SourceIconItem[];
  sourceErrors: SourceSearchError[];
  sourceStatuses: SourceSearchStatus[];
}

export interface SourceFetchIconFailure {
  iconKey: string;
  code: string;
  message: string;
}

export interface SourceFetchIconsResponse {
  icons: SourceIconItem[];
  failures: SourceFetchIconFailure[];
}

export interface MemberSourcesResponse {
  sources: IconSourceItem[];
  scope: UserSearchScopeResponse;
  offlineMode: boolean;
}

export interface IconifyCatalogItem {
  prefix: string;
  name: string;
  total: number;
  authorName: string;
  authorUrl: string | null;
  licenseTitle: string | null;
  licenseSpdx: string | null;
  licenseUrl: string | null;
  category: string | null;
  tags: string[];
  samples: string[];
  height: number | null;
  palette: boolean | null;
  sourceId: string | null;
  enabled: boolean;
  localSynced: boolean;
  activeSnapshotVer: number;
}

export interface IconifyCatalogResponse {
  query: string;
  total: number;
  items: IconifyCatalogItem[];
}

export const updateIconSourceSchema = z.object({
  name: z.string().trim().min(1, '请填写来源名称').max(80, '来源名称不能超过 80 个字符').optional(),
  enabled: z.boolean().optional(),
  isDefaultScope: z.boolean().optional(),
});

export type UpdateIconSourceInput = z.infer<typeof updateIconSourceSchema>;

export const sourceScheduleFrequencySchema = z.enum(['hourly', 'daily', 'weekly']);
export type SourceScheduleFrequency = z.infer<typeof sourceScheduleFrequencySchema>;

export const updateSourceScheduleSchema = z.object({
  enabled: z.boolean(),
  frequency: sourceScheduleFrequencySchema.optional(),
});

export type UpdateSourceScheduleInput = z.infer<typeof updateSourceScheduleSchema>;

const previewPrefix = z.string().max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const previewName = z.string().max(128).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const previewQuery = z.string().trim().max(100);
export const iconifyCompareSchema = z.object({ query: previewQuery.min(1) });
export const iconifyPreviewSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('samples'), prefix: previewPrefix, samples: z.array(previewName).max(8) }),
  z.object({ mode: z.literal('matches'), prefix: previewPrefix, names: z.array(previewName).min(1).max(4) }),
  z.object({ mode: z.literal('browse'), prefix: previewPrefix, query: previewQuery, page: z.number().int().min(1).max(10000) }),
]);
export const ICONIFY_PREVIEW_PAGE_SIZE = 24;
export type IconifyPreviewInput = z.infer<typeof iconifyPreviewSchema>;
export interface IconifyPreviewResponse {
  query: string;
  total: number;
  icons: { name: string; svg: string | null }[];
}
export interface IconifyCompareResponse {
  query: string;
  limited: boolean;
  groups: { prefix: string; names: string[] }[];
}
