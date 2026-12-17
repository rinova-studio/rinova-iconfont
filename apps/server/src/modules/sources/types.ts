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

export interface UpdateSearchScopeInput {
  useTeamDefault?: boolean;
  sourceIds?: string[];
}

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

export interface SourceFetchIconFailure {
  iconKey: string;
  code: string;
  message: string;
}

export interface SourceFetchIconsResponse {
  icons: SourceIconItem[];
  failures: SourceFetchIconFailure[];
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
