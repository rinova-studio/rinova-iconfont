import { z } from 'zod';
import type { FontConfig, FontFormat, ProjectStatus, ProjectSummary } from './projects.js';

export const BACKUP_PROJECT_FORMAT = 'rinova-project-backup';
export const BACKUP_PROJECT_SCHEMA_VERSION = 1;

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

export interface BackupAnalysisResponse {
  backupMeta: BackupMeta & {
    format: typeof BACKUP_PROJECT_FORMAT;
    schemaVersion: typeof BACKUP_PROJECT_SCHEMA_VERSION;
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

function emptyToUndefined(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

const idFieldSchema = z.string().trim().min(1).max(64);

const nonNegativeIntFieldSchema = z.preprocess(
  (value) =>
    typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value,
  z.number().int().min(0),
);

export const backupImportFieldsSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('new'),
    name: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(60).optional()),
    creatorId: z.preprocess(emptyToUndefined, idFieldSchema.optional()),
  }),
  z.object({
    mode: z.literal('overwrite'),
    projectId: z.preprocess(emptyToUndefined, idFieldSchema),
    expectedDraftRevision: nonNegativeIntFieldSchema,
    expectedReleaseCount: nonNegativeIntFieldSchema,
  }),
]);

export type BackupImportFields = z.infer<typeof backupImportFieldsSchema>;

export interface BackupImportResponse {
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

export interface AutoBackupListResponse {
  autoBackups: AutoBackupEntry[];
}

export interface AutoBackupListQuery {
  kind?: AutoBackupKind;
  projectId?: string;
}

export interface BackupManifestFile {
  path: string;
  sha256: string;
  size: number;
}

export interface BackupProjectManifest {
  format: typeof BACKUP_PROJECT_FORMAT;
  schemaVersion: typeof BACKUP_PROJECT_SCHEMA_VERSION;
  exportedAt: number;
  sourceAppVersion: string;
  project: BackupProjectInfo;
  files: BackupManifestFile[];
}

export interface BackupFontConfigSnapshot extends FontConfig {
  formats: FontFormat[];
}

export interface BackupExportSummary {
  exportedAt: number;
  sourceAppVersion: string;
  project: BackupProjectInfo;
}

export const SITE_BACKUP_FORMAT = 'rinova-site-backup';
export const SITE_BACKUP_SCHEMA_VERSION = 1;
export const SITE_BACKUP_MANIFEST_FILENAME = 'backup-manifest.json';
export const SITE_BACKUP_DB_PATH = 'db/rinova.db';

export interface SiteBackupMeta {
  exportedAt: number;
  sourceAppVersion: string;
  format: typeof SITE_BACKUP_FORMAT;
  schemaVersion: typeof SITE_BACKUP_SCHEMA_VERSION;
}

export interface SiteBackupStats {
  storageFiles: number;
  storageBytes: number;
  dbSize: number;
  dbSha256: string;
}

export interface SiteBackupManifest {
  format: typeof SITE_BACKUP_FORMAT;
  schemaVersion: typeof SITE_BACKUP_SCHEMA_VERSION;
  exportedAt: number;
  sourceAppVersion: string;
  files: BackupManifestFile[];
  stats?: SiteBackupStats;
}

export interface SiteBackupCounts {
  users: number;
  projects: number;
  releases: number;
  icons: number;
  groups: number;
  unicodes: number;
  sources: number;
  sourceIcons: number;
  storageFiles: number;
}

export interface SiteBackupProjectSummary {
  id: string;
  name: string;
  slug: string;
  status: ProjectStatus;
  iconCount: number;
  releaseCount: number;
}

export interface SiteBackupCurrentProjectSummary {
  id: string;
  name: string;
  slug: string;
  status: ProjectStatus;
}

export interface SiteBackupCurrentSummary {
  initialized: boolean;
  counts: {
    users: number;
    projects: number;
    releases: number;
    sources: number;
  };
  projects: SiteBackupCurrentProjectSummary[];
}

export interface SiteBackupAnalysisResponse {
  backupMeta: SiteBackupMeta;
  counts: SiteBackupCounts;
  projects: SiteBackupProjectSummary[];
  currentInitialized: boolean;
  currentSummary: SiteBackupCurrentSummary;
}

export interface SiteBackupRestoreResponse {
  restored: true;
  autoBackupId: string | null;
  restoredFromAutoBackupId: string | null;
  backupMeta: SiteBackupMeta;
  projectCount: number;
  counts: SiteBackupCounts;
  restoredAt: number;
}

export interface SiteAutoBackupEntry extends AutoBackupEntry {
  kind: 'site';
  projectId: null;
  projectName: null;
  projectSlug: null;
}
