import type {
  CreateGroupInput,
  CreateProjectInput,
  GroupItem,
  GroupsResponse,
  IconItem,
  IconListResponse,
  ImportAnalysis,
  ImportAnalyzeInput,
  ImportCommitInput,
  ProjectSummary,
  UpdateProjectInput,
} from '@rinova/shared';
import { apiDelete, apiGet, apiPatch, apiPost } from './client';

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

  listGroups(projectId: string): Promise<GroupsResponse> {
    return apiGet<GroupsResponse>(`/api/projects/${projectId}/groups`);
  },

  createGroup(projectId: string, input: CreateGroupInput): Promise<{ group: GroupItem }> {
    return apiPost<{ group: GroupItem }>(`/api/projects/${projectId}/groups`, input);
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
};
