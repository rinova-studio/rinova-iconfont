import type {
  BatchAddKeywordsInput,
  BatchDeletePreview,
  BatchDeleteResult,
  BatchMonochromeConfirmResult,
  BatchMonochromePreviewResult,
  BatchMoveGroupInput,
  BatchMoveResult,
  CopyAnalyzeInput,
  CopyAnalyzeResponse,
  CopyCommitInput,
  CopyCommitResponse,
  CreateGroupInput,
  CreateProjectInput,
  DownloadSvgVariant,
  FontConfigInput,
  GroupItem,
  GroupsResponse,
  HomeGalleryResponse,
  IconItem,
  IconListResponse,
  IconSelection,
  ImportAnalysis,
  ImportAnalyzeInput,
  ImportBatchAnalysisItem,
  ImportBatchCommitResponse,
  ImportBatchItemInput,
  ImportCommitInput,
  MonochromePreview,
  ProjectSummary,
  PublishReleaseInput,
  ReleaseDetailResponse,
  ReleaseIconSelection,
  ReleaseListResponse,
  ReleasePreviewResponse,
  ReleasePublishResponse,
  ReplaceIconInput,
  SetIconModeInput,
  TransformIconInput,
  UpdateIconInput,
  UpdateProjectInput,
} from '@rinova/shared';
import { apiDelete, apiDownload, apiGet, apiPatch, apiPost, apiPut, type ApiDownloadResult } from './client';

export interface ReleaseDetailParams {
  q?: string;
  page?: number;
  pageSize?: number;
}

function buildReleaseQuery(params: ReleaseDetailParams): string {
  const search = new URLSearchParams();
  const q = params.q?.trim();
  if (q) {
    search.set('q', q);
  }
  if (params.page !== undefined) {
    search.set('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.set('pageSize', String(params.pageSize));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

export interface IconListParams {
  q?: string;
  groupId?: string;
  page?: number;
  pageSize?: number;
}

function buildQuery(params: IconListParams): string {
  const search = new URLSearchParams();
  if (params.q) {
    search.set('q', params.q);
  }
  if (params.groupId) {
    search.set('groupId', params.groupId);
  }
  if (params.page !== undefined) {
    search.set('page', String(params.page));
  }
  if (params.pageSize !== undefined) {
    search.set('pageSize', String(params.pageSize));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

export const projectsApi = {
  homeGallery(params: { q?: string; status?: 'all' | 'active' | 'archived' } = {}): Promise<HomeGalleryResponse> {
    const search = new URLSearchParams();
    if (params.q?.trim()) {
      search.set('q', params.q.trim());
    }
    if (params.status && params.status !== 'all') {
      search.set('status', params.status);
    }
    const qs = search.toString();
    return apiGet<HomeGalleryResponse>(`/api/home/gallery${qs ? `?${qs}` : ''}`);
  },

  analyzeCopy(targetProjectId: string, input: CopyAnalyzeInput): Promise<CopyAnalyzeResponse> {
    return apiPost<CopyAnalyzeResponse>(`/api/projects/${targetProjectId}/copy/analyze`, input);
  },

  commitCopy(targetProjectId: string, input: CopyCommitInput): Promise<CopyCommitResponse> {
    return apiPost<CopyCommitResponse>(`/api/projects/${targetProjectId}/copy/commit`, input);
  },

  list(q: string): Promise<{ projects: ProjectSummary[] }> {
    const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return apiGet<{ projects: ProjectSummary[] }>(`/api/projects${query}`);
  },

  create(input: CreateProjectInput): Promise<{ project: ProjectSummary }> {
    return apiPost<{ project: ProjectSummary }>('/api/projects', input);
  },

  get(projectId: string): Promise<{ project: ProjectSummary }> {
    return apiGet<{ project: ProjectSummary }>(`/api/projects/${projectId}`);
  },

  rename(projectId: string, input: UpdateProjectInput): Promise<{ project: ProjectSummary }> {
    return apiPatch<{ project: ProjectSummary }>(`/api/projects/${projectId}`, input);
  },

  archiveProject(projectId: string): Promise<{ project: ProjectSummary }> {
    return apiPost<{ project: ProjectSummary }>(`/api/projects/${projectId}/archive`);
  },

  unarchiveProject(projectId: string): Promise<{ project: ProjectSummary }> {
    return apiPost<{ project: ProjectSummary }>(`/api/projects/${projectId}/unarchive`);
  },

  deleteProject(projectId: string, input: { confirmName: string }): Promise<void> {
    return apiDelete<void>(`/api/projects/${projectId}`, input);
  },

  listGroups(projectId: string): Promise<GroupsResponse> {
    return apiGet<GroupsResponse>(`/api/projects/${projectId}/groups`);
  },

  createGroup(projectId: string, input: CreateGroupInput): Promise<{ group: GroupItem }> {
    return apiPost<{ group: GroupItem }>(`/api/projects/${projectId}/groups`, input);
  },

  renameGroup(
    projectId: string,
    groupId: string,
    input: { name: string },
  ): Promise<{ group: GroupItem }> {
    return apiPatch<{ group: GroupItem }>(
      `/api/projects/${projectId}/groups/${groupId}`,
      input,
    );
  },

  deleteGroup(projectId: string, groupId: string): Promise<void> {
    return apiDelete<void>(`/api/projects/${projectId}/groups/${groupId}`);
  },

  listIcons(projectId: string, params: IconListParams = {}): Promise<IconListResponse> {
    return apiGet<IconListResponse>(`/api/projects/${projectId}/icons${buildQuery(params)}`);
  },

  analyzeImport(
    projectId: string,
    input: ImportAnalyzeInput,
  ): Promise<{ analysis: ImportAnalysis }> {
    return apiPost<{ analysis: ImportAnalysis }>(
      `/api/projects/${projectId}/imports/analyze`,
      input,
    );
  },

  commitImport(projectId: string, input: ImportCommitInput): Promise<{ icon: IconItem }> {
    return apiPost<{ icon: IconItem }>(`/api/projects/${projectId}/imports/commit`, input);
  },

  analyzeImportBatch(
    projectId: string,
    items: ImportAnalyzeInput[],
  ): Promise<{ items: ImportBatchAnalysisItem[] }> {
    return apiPost<{ items: ImportBatchAnalysisItem[] }>(
      `/api/projects/${projectId}/imports/analyze`,
      { items },
    );
  },

  commitImportBatch(
    projectId: string,
    items: ImportBatchItemInput[],
  ): Promise<ImportBatchCommitResponse> {
    return apiPost<ImportBatchCommitResponse>(`/api/projects/${projectId}/imports/commit`, {
      items,
    });
  },

  getIcon(projectId: string, iconId: string): Promise<{ icon: IconItem }> {
    return apiGet<{ icon: IconItem }>(`/api/projects/${projectId}/icons/${iconId}`);
  },

  updateIcon(
    projectId: string,
    iconId: string,
    input: UpdateIconInput,
  ): Promise<{ icon: IconItem }> {
    return apiPatch<{ icon: IconItem }>(`/api/projects/${projectId}/icons/${iconId}`, input);
  },

  replaceIcon(
    projectId: string,
    iconId: string,
    input: ReplaceIconInput,
  ): Promise<{ icon: IconItem }> {
    return apiPost<{ icon: IconItem }>(
      `/api/projects/${projectId}/icons/${iconId}/replace`,
      input,
    );
  },

  updateTransform(
    projectId: string,
    iconId: string,
    input: TransformIconInput,
  ): Promise<{ icon: IconItem }> {
    return apiPost<{ icon: IconItem }>(
      `/api/projects/${projectId}/icons/${iconId}/transform`,
      input,
    );
  },

  resetTransform(
    projectId: string,
    iconId: string,
    input: { expectedVersion: number },
  ): Promise<{ icon: IconItem }> {
    return apiPost<{ icon: IconItem }>(
      `/api/projects/${projectId}/icons/${iconId}/transform/reset`,
      input,
    );
  },

  deleteIcon(projectId: string, iconId: string, expectedVersion: number): Promise<void> {
    return apiDelete<void>(
      `/api/projects/${projectId}/icons/${iconId}?expectedVersion=${expectedVersion}`,
    );
  },

  previewMonochrome(projectId: string, iconId: string): Promise<MonochromePreview> {
    return apiPost<MonochromePreview>(
      `/api/projects/${projectId}/icons/${iconId}/monochrome-preview`,
    );
  },

  confirmMonochrome(
    projectId: string,
    iconId: string,
    input: { expectedVersion: number },
  ): Promise<{ icon: IconItem }> {
    return apiPost<{ icon: IconItem }>(
      `/api/projects/${projectId}/icons/${iconId}/monochrome-confirm`,
      input,
    );
  },

  setIconMode(
    projectId: string,
    iconId: string,
    input: SetIconModeInput,
  ): Promise<{ icon: IconItem }> {
    return apiPost<{ icon: IconItem }>(
      `/api/projects/${projectId}/icons/${iconId}/mode`,
      input,
    );
  },

  updateFontConfig(
    projectId: string,
    input: FontConfigInput,
  ): Promise<{ project: ProjectSummary }> {
    return apiPut<{ project: ProjectSummary }>(
      `/api/projects/${projectId}/font-config`,
      input,
    );
  },

  downloadIconSvg(
    projectId: string,
    iconId: string,
    variant: 'adjusted' | 'original',
  ): Promise<ApiDownloadResult> {
    return apiDownload(
      `/api/projects/${projectId}/icons/${iconId}/svg?variant=${variant}`,
    );
  },

  moveGroupBatch(projectId: string, input: BatchMoveGroupInput): Promise<BatchMoveResult> {
    return apiPost<BatchMoveResult>(
      `/api/projects/${projectId}/icons/batch/move-group`,
      input,
    );
  },

  addKeywordsBatch(projectId: string, input: BatchAddKeywordsInput): Promise<BatchMoveResult> {
    return apiPost<BatchMoveResult>(
      `/api/projects/${projectId}/icons/batch/add-keywords`,
      input,
    );
  },

  deletePreview(projectId: string, selection: IconSelection): Promise<BatchDeletePreview> {
    return apiPost<BatchDeletePreview>(
      `/api/projects/${projectId}/icons/batch/delete-preview`,
      { selection },
    );
  },

  deleteBatch(projectId: string, selection: IconSelection): Promise<BatchDeleteResult> {
    return apiPost<BatchDeleteResult>(
      `/api/projects/${projectId}/icons/batch/delete`,
      { selection },
    );
  },

  monochromePreview(
    projectId: string,
    selection: IconSelection,
  ): Promise<BatchMonochromePreviewResult> {
    return apiPost<BatchMonochromePreviewResult>(
      `/api/projects/${projectId}/icons/batch/monochrome-preview`,
      { selection },
    );
  },

  monochromeConfirm(
    projectId: string,
    selection: IconSelection,
  ): Promise<BatchMonochromeConfirmResult> {
    return apiPost<BatchMonochromeConfirmResult>(
      `/api/projects/${projectId}/icons/batch/monochrome-confirm`,
      { selection },
    );
  },

  exportDraftSvgs(
    projectId: string,
    selection: IconSelection,
    variant: DownloadSvgVariant = 'adjusted',
  ): Promise<ApiDownloadResult> {
    return apiDownload(`/api/projects/${projectId}/svg-export`, {
      method: 'POST',
      body: { selection, variant },
    });
  },

  previewRelease(projectId: string): Promise<ReleasePreviewResponse> {
    return apiPost<ReleasePreviewResponse>(`/api/projects/${projectId}/releases/preview`);
  },

  publishRelease(projectId: string, input: PublishReleaseInput): Promise<ReleasePublishResponse> {
    return apiPost<ReleasePublishResponse>(`/api/projects/${projectId}/releases`, input);
  },

  listReleases(projectId: string): Promise<ReleaseListResponse> {
    return apiGet<ReleaseListResponse>(`/api/projects/${projectId}/releases`);
  },

  getRelease(
    projectId: string,
    releaseId: string,
    params: ReleaseDetailParams = {},
  ): Promise<ReleaseDetailResponse> {
    return apiGet<ReleaseDetailResponse>(
      `/api/projects/${projectId}/releases/${releaseId}${buildReleaseQuery(params)}`,
    );
  },

  downloadReleaseZip(projectId: string, releaseId: string): Promise<ApiDownloadResult> {
    return apiDownload(`/api/projects/${projectId}/releases/${releaseId}/download`);
  },

  exportReleaseSvgs(
    projectId: string,
    releaseId: string,
    selection: ReleaseIconSelection,
    variant: DownloadSvgVariant = 'adjusted',
  ): Promise<ApiDownloadResult> {
    return apiDownload(`/api/projects/${projectId}/releases/${releaseId}/svg-export`, {
      method: 'POST',
      body: { selection, variant },
    });
  },
};
