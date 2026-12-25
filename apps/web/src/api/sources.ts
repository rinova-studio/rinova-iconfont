import {
  CUSTOM_SOURCE_UPLOAD_FIELD,
  type AdminIconifyCatalogResponse,
  type AdminSourceResponse,
  type AdminSourcesResponse,
  type CustomSourceImportResponse,
  type CustomUrlSourceRequest,
  type IconifyCompareResponse,
  type IconifyPreviewInput,
  type IconifyPreviewResponse,
  type MemberSourcesResponse,
  type OfflineSyncSettingInput,
  type OfflineSyncSettingResponse,
  type SourceFetchIconsInput,
  type SourceFetchIconsResponse,
  type SourceSearchInput,
  type SourceSearchResponse,
  type SourceSyncStatusResponse,
  type TriggerSourceSyncResponse,
  type UpdateIconSourceInput,
  type UpdateSearchScopeInput,
  type UpdateSourceSyncScheduleInput,
  type UpdateSourceSyncScheduleResponse,
  type UserSearchScopeResponse,
} from '@rinova/shared';
import { apiGet, apiPatch, apiPost, apiPut, apiUploadForm } from './client';

function buildCatalogQuery(q: string): string {
  const trimmed = q.trim();
  return trimmed ? `?q=${encodeURIComponent(trimmed)}` : '';
}

function buildUploadForm(file: File): FormData {
  const form = new FormData();
  form.append(CUSTOM_SOURCE_UPLOAD_FIELD, file);
  return form;
}

export const sourcesApi = {
  listMine(): Promise<MemberSourcesResponse> {
    return apiGet<MemberSourcesResponse>('/api/sources');
  },

  getMyScope(): Promise<UserSearchScopeResponse> {
    return apiGet<UserSearchScopeResponse>('/api/sources/my-scope');
  },

  updateMyScope(input: UpdateSearchScopeInput): Promise<UserSearchScopeResponse> {
    return apiPut<UserSearchScopeResponse>('/api/sources/my-scope', input);
  },

  search(input: SourceSearchInput): Promise<SourceSearchResponse> {
    return apiPost<SourceSearchResponse>('/api/sources/search', input);
  },

  fetchIcons(input: SourceFetchIconsInput): Promise<SourceFetchIconsResponse> {
    return apiPost<SourceFetchIconsResponse>('/api/sources/fetch-icons', input);
  },

  listCatalog(q: string): Promise<AdminIconifyCatalogResponse> {
    return apiGet<AdminIconifyCatalogResponse>(
      `/api/sources/iconify/catalog${buildCatalogQuery(q)}`,
    );
  },

  previewIconify(input: IconifyPreviewInput): Promise<IconifyPreviewResponse> {
    return apiPost('/api/sources/iconify/preview', input);
  },

  compareIconify(query: string): Promise<IconifyCompareResponse> {
    return apiPost('/api/sources/iconify/compare', { query });
  },

  enableIconify(prefix: string): Promise<AdminSourceResponse> {
    return apiPost<AdminSourceResponse>(
      `/api/sources/iconify/${encodeURIComponent(prefix)}/enable`,
    );
  },

  syncIconify(prefix: string): Promise<TriggerSourceSyncResponse> {
    return apiPost<TriggerSourceSyncResponse>(
      `/api/sources/iconify/${encodeURIComponent(prefix)}/sync`,
    );
  },

  addCustomUrl(input: CustomUrlSourceRequest): Promise<CustomSourceImportResponse> {
    return apiPost<CustomSourceImportResponse>('/api/sources/custom-url', input);
  },

  uploadLocalJson(file: File): Promise<CustomSourceImportResponse> {
    return apiUploadForm<CustomSourceImportResponse>(
      '/api/sources/local-json',
      buildUploadForm(file),
    );
  },

  uploadLocalZip(file: File): Promise<CustomSourceImportResponse> {
    return apiUploadForm<CustomSourceImportResponse>(
      '/api/sources/local-zip',
      buildUploadForm(file),
    );
  },

  adminGetOfflineSync(): Promise<OfflineSyncSettingResponse> {
    return apiGet<OfflineSyncSettingResponse>('/api/admin/settings/offline-sync');
  },

  adminSetOfflineSync(input: OfflineSyncSettingInput): Promise<OfflineSyncSettingResponse> {
    return apiPut<OfflineSyncSettingResponse>('/api/admin/settings/offline-sync', input);
  },

  adminList(): Promise<AdminSourcesResponse> {
    return apiGet<AdminSourcesResponse>('/api/admin/sources');
  },

  adminCatalog(q: string): Promise<AdminIconifyCatalogResponse> {
    return apiGet<AdminIconifyCatalogResponse>(
      `/api/admin/sources/iconify/catalog${buildCatalogQuery(q)}`,
    );
  },

  adminEnableIconify(prefix: string): Promise<AdminSourceResponse> {
    return apiPost<AdminSourceResponse>(
      `/api/admin/sources/iconify/${encodeURIComponent(prefix)}/enable`,
    );
  },

  adminUpdateSource(id: string, input: UpdateIconSourceInput): Promise<AdminSourceResponse> {
    return apiPatch<AdminSourceResponse>(
      `/api/admin/sources/${encodeURIComponent(id)}`,
      input,
    );
  },

  adminAddCustomUrl(input: CustomUrlSourceRequest): Promise<CustomSourceImportResponse> {
    return apiPost<CustomSourceImportResponse>('/api/admin/sources/custom-url', input);
  },

  adminUploadLocalJson(file: File): Promise<CustomSourceImportResponse> {
    return apiUploadForm<CustomSourceImportResponse>(
      '/api/admin/sources/local-json',
      buildUploadForm(file),
    );
  },

  adminUploadLocalZip(file: File): Promise<CustomSourceImportResponse> {
    return apiUploadForm<CustomSourceImportResponse>(
      '/api/admin/sources/local-zip',
      buildUploadForm(file),
    );
  },

  adminSyncSource(id: string): Promise<TriggerSourceSyncResponse> {
    return apiPost<TriggerSourceSyncResponse>(
      `/api/admin/sources/${encodeURIComponent(id)}/sync`,
    );
  },

  adminGetSyncStatus(id: string): Promise<SourceSyncStatusResponse> {
    return apiGet<SourceSyncStatusResponse>(
      `/api/admin/sources/${encodeURIComponent(id)}/sync-status`,
    );
  },

  adminUpdateSchedule(
    id: string,
    input: UpdateSourceSyncScheduleInput,
  ): Promise<UpdateSourceSyncScheduleResponse> {
    return apiPut<UpdateSourceSyncScheduleResponse>(
      `/api/admin/sources/${encodeURIComponent(id)}/schedule`,
      input,
    );
  },
};
