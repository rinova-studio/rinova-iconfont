import type { ProjectStatus, ProjectSummary } from '@rinova/shared';
import { apiDownload, apiGet, apiRequest, type ApiDownloadResult } from './client';

export interface BackupProjectInfo {
  id: string;
  name: string;
  slug: string;
  creatorName: string;
  iconCount: number;
  releaseCount: number;
}

export interface BackupMeta {
  exportedAt: number;
  sourceAppVersion: string;
}

export interface BackupConflictProject {
  id: string;
  name: string;
  slug: string;
  releaseCount: number;
  draftRevision: number;
  status: ProjectStatus;
}

export interface BackupAnalysisResult {
  backupMeta: BackupMeta & {
    format: string;
    schemaVersion: number;
  };
  project: BackupProjectInfo & {
    status: ProjectStatus;
  };
  counts: {
    icons: number;
    releases: number;
    groups: number;
    unicodes: number;
    slugHistory: number;
    draftDeletions: number;
  };
  conflicts: {
    sameName: BackupConflictProject[];
    sameSlug: BackupConflictProject[];
  };
}

export interface BackupImportNewFields {
  name?: string;
  creatorId?: string;
}

export interface BackupImportOverwriteFields {
  projectId: string;
  expectedDraftRevision: number;
  expectedReleaseCount: number;
}

export type BackupImportFields =
  | ({ mode: 'new' } & BackupImportNewFields)
  | ({ mode: 'overwrite' } & BackupImportOverwriteFields);

export type BackupImportMode = BackupImportFields['mode'];

export interface BackupImportResult {
  mode: 'new' | 'overwrite';
  project: ProjectSummary;
  backup: BackupMeta & {
    project: BackupProjectInfo;
  };
  autoBackupId: string | null;
  restoredFromAutoBackupId: string | null;
}

export type AutoBackupKind = 'project' | 'site';

export interface AutoBackupEntry {
  id: string;
  kind: AutoBackupKind;
  projectId: string | null;
  projectName: string | null;
  projectSlug: string | null;
  fileRelPath: string;
  createdAt: number;
  size: number;
  sha256: string;
  reason: string;
  triggeredBy: string | null;
  triggeredByName: string | null;
  backupExportedAt: number | null;
  sourceAppVersion: string | null;
  schemaVersion: number | null;
  note: string | null;
  lastRestoredAt: number | null;
  restoreCount: number;
  dbSha256: string | null;
  dbSize: number | null;
}

export interface AutoBackupListQuery {
  kind?: AutoBackupKind;
  projectId?: string;
}

export interface AutoBackupListResponse {
  autoBackups: AutoBackupEntry[];
}

function buildAutoBackupQuery(params: AutoBackupListQuery): string {
  const search = new URLSearchParams();
  if (params.kind) {
    search.set('kind', params.kind);
  }
  if (params.projectId) {
    search.set('projectId', params.projectId);
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

function buildBackupImportFormData(file: File, fields: BackupImportFields): FormData {
  const form = new FormData();
  form.append('backup', file);
  form.append('mode', fields.mode);
  if (fields.mode === 'new') {
    if (fields.name !== undefined) {
      form.append('name', fields.name);
    }
    if (fields.creatorId) {
      form.append('creatorId', fields.creatorId);
    }
  } else {
    form.append('projectId', fields.projectId);
    form.append('expectedDraftRevision', String(fields.expectedDraftRevision));
    form.append('expectedReleaseCount', String(fields.expectedReleaseCount));
  }
  return form;
}

export const backupsApi = {
  exportProjectBackup(projectId: string): Promise<ApiDownloadResult> {
    return apiDownload(`/api/projects/${projectId}/backup/export`, { method: 'POST' });
  },

  analyzeProjectBackup(file: File): Promise<BackupAnalysisResult> {
    const form = new FormData();
    form.append('backup', file);
    return apiRequest<BackupAnalysisResult>('/api/projects/backup/analyze', {
      method: 'POST',
      body: form,
    });
  },

  importProjectBackup(file: File, fields: BackupImportFields): Promise<BackupImportResult> {
    return apiRequest<BackupImportResult>('/api/projects/backup/import', {
      method: 'POST',
      body: buildBackupImportFormData(file, fields),
    });
  },

  listAutoBackups(params: AutoBackupListQuery = {}): Promise<AutoBackupListResponse> {
    return apiGet<AutoBackupListResponse>(
      `/api/admin/auto-backups${buildAutoBackupQuery(params)}`,
    );
  },

  restoreAutoBackup(autoBackupId: string): Promise<BackupImportResult> {
    return apiRequest<BackupImportResult>(
      `/api/admin/auto-backups/${encodeURIComponent(autoBackupId)}/restore`,
      { method: 'POST' },
    );
  },
};
