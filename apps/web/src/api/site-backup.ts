import type {
  SiteAutoBackupEntry,
  SiteBackupAnalysisResponse,
  SiteBackupRestoreResponse,
} from '@rinova/shared';
import { apiDownloadWithMeta, apiGet, apiRequest } from './client';

export interface SiteBackupExportResult {
  blob: Blob;
  filename: string;
  sha256: string | null;
  size: number | null;
}

export interface SiteAutoBackupListResponse {
  autoBackups: SiteAutoBackupEntry[];
}

function buildBackupForm(file: File): FormData {
  const form = new FormData();
  form.append('backup', file);
  return form;
}

function fallbackSiteBackupFilename(now: number = Date.now()): string {
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  return `rinova-site-backup-${stamp}.tar.gz`;
}

export const siteBackupApi = {
  async exportSiteBackup(): Promise<SiteBackupExportResult> {
    const result = await apiDownloadWithMeta('/api/admin/site-backup/export', {
      method: 'POST',
    });
    const filename =
      result.filename && result.filename.trim()
        ? result.filename
        : fallbackSiteBackupFilename();
    const headerSize = Number(result.headers.get('x-backup-size'));
    return {
      blob: result.blob,
      filename,
      sha256: result.headers.get('x-content-sha256'),
      size: Number.isFinite(headerSize) && headerSize > 0 ? headerSize : result.blob.size,
    };
  },

  analyzeSiteBackup(file: File): Promise<SiteBackupAnalysisResponse> {
    return apiRequest<SiteBackupAnalysisResponse>('/api/admin/site-backup/analyze', {
      method: 'POST',
      body: buildBackupForm(file),
    });
  },

  restoreSiteBackup(file: File): Promise<SiteBackupRestoreResponse> {
    return apiRequest<SiteBackupRestoreResponse>('/api/admin/site-backup/restore', {
      method: 'POST',
      body: buildBackupForm(file),
    });
  },

  listSiteAutoBackups(): Promise<SiteAutoBackupListResponse> {
    return apiGet<SiteAutoBackupListResponse>('/api/admin/auto-backups?kind=site');
  },

  restoreSiteAutoBackup(autoBackupId: string): Promise<SiteBackupRestoreResponse> {
    return apiRequest<SiteBackupRestoreResponse>(
      `/api/admin/auto-backups/${encodeURIComponent(autoBackupId)}/restore`,
      { method: 'POST' },
    );
  },
};
