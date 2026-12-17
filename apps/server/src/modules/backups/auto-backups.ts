import fs from 'node:fs';
import path from 'node:path';
import { createUlid } from '@rinova/shared';
import type { DataPaths } from '../../storage/paths.js';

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

export interface AutoBackupIndex {
  version: 1;
  updatedAt: number;
  entries: AutoBackupEntry[];
}

export interface AutoBackupFilter {
  kind?: AutoBackupKind;
  projectId?: string;
}

export interface SaveProjectAutoBackupInput {
  project: {
    id: string;
    name: string;
    slug: string;
  };
  buffer: Buffer;
  sha256: string;
  reason: string;
  actor: {
    id: string;
    displayName: string;
  } | null;
  exportedAt: number;
  sourceAppVersion: string;
  now?: number;
}

function emptyIndex(): AutoBackupIndex {
  return { version: 1, updatedAt: 0, entries: [] };
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeEntry(value: unknown): AutoBackupEntry | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const id = record.id;
  const kind = record.kind;
  const fileRelPath = record.fileRelPath;
  const createdAt = record.createdAt;
  const size = record.size;
  const sha256 = record.sha256;
  const reason = record.reason;
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    (kind !== 'project' && kind !== 'site') ||
    typeof fileRelPath !== 'string' ||
    fileRelPath.length === 0 ||
    typeof createdAt !== 'number' ||
    !Number.isFinite(createdAt) ||
    typeof size !== 'number' ||
    !Number.isFinite(size) ||
    typeof sha256 !== 'string' ||
    typeof reason !== 'string'
  ) {
    return null;
  }
  return {
    id,
    kind,
    projectId: asStringOrNull(record.projectId),
    projectName: asStringOrNull(record.projectName),
    projectSlug: asStringOrNull(record.projectSlug),
    fileRelPath,
    createdAt,
    size,
    sha256,
    reason,
    triggeredBy: asStringOrNull(record.triggeredBy),
    triggeredByName: asStringOrNull(record.triggeredByName),
    backupExportedAt: asNumberOrNull(record.backupExportedAt),
    sourceAppVersion: asStringOrNull(record.sourceAppVersion),
    schemaVersion: asNumberOrNull(record.schemaVersion),
    note: asStringOrNull(record.note),
    lastRestoredAt: asNumberOrNull(record.lastRestoredAt),
    restoreCount:
      typeof record.restoreCount === 'number' && Number.isFinite(record.restoreCount)
        ? record.restoreCount
        : 0,
    dbSha256: asStringOrNull(record.dbSha256),
    dbSize: asNumberOrNull(record.dbSize),
  };
}

export function autoBackupIndexPath(paths: DataPaths): string {
  return path.join(paths.autoBackupsDir, 'index.json');
}

export function readAutoBackupIndex(paths: DataPaths): AutoBackupIndex {
  try {
    const indexPath = autoBackupIndexPath(paths);
    if (!fs.existsSync(indexPath)) {
      return emptyIndex();
    }
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return emptyIndex();
    }
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.entries)) {
      return emptyIndex();
    }
    const entries = record.entries
      .map(normalizeEntry)
      .filter((entry): entry is AutoBackupEntry => entry !== null);
    return {
      version: 1,
      updatedAt:
        typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
          ? record.updatedAt
          : 0,
      entries,
    };
  } catch {
    return emptyIndex();
  }
}

export function writeFileAtomic(
  paths: Pick<DataPaths, 'tmpDir'>,
  targetPath: string,
  data: Uint8Array,
  mode = 0o600,
): void {
  const targetDir = path.dirname(targetPath);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.mkdirSync(paths.tmpDir, { recursive: true });
  const tmpPath = path.join(
    paths.tmpDir,
    `${path.basename(targetPath)}.${process.pid}.${createUlid()}.tmp`,
  );
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', mode);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, targetPath);
  } catch (error) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        void 0;
      }
    }
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      void 0;
    }
    throw error;
  }
  try {
    const dirFd = fs.openSync(targetDir, 'r');
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } catch {
    void 0;
  }
}

export function writeAutoBackupIndex(paths: DataPaths, index: AutoBackupIndex): void {
  writeFileAtomic(
    paths,
    autoBackupIndexPath(paths),
    Buffer.from(JSON.stringify(index), 'utf8'),
  );
}

export function listAutoBackupEntries(
  paths: DataPaths,
  filter: AutoBackupFilter = {},
): AutoBackupEntry[] {
  const index = readAutoBackupIndex(paths);
  return index.entries
    .filter((entry) => {
      if (filter.kind && entry.kind !== filter.kind) {
        return false;
      }
      if (filter.projectId && entry.projectId !== filter.projectId) {
        return false;
      }
      return true;
    })
    .slice()
    .sort((left, right) => {
      if (right.createdAt !== left.createdAt) {
        return right.createdAt - left.createdAt;
      }
      return right.id.localeCompare(left.id);
    });
}

export function addAutoBackupEntry(
  paths: DataPaths,
  entry: AutoBackupEntry,
  now: number = Date.now(),
): AutoBackupIndex {
  const index = readAutoBackupIndex(paths);
  const next: AutoBackupIndex = {
    version: 1,
    updatedAt: now,
    entries: [...index.entries.filter((item) => item.id !== entry.id), entry],
  };
  writeAutoBackupIndex(paths, next);
  return next;
}

export function updateAutoBackupEntry(
  paths: DataPaths,
  id: string,
  patch: Partial<Omit<AutoBackupEntry, 'id'>>,
  now: number = Date.now(),
): AutoBackupEntry | null {
  const index = readAutoBackupIndex(paths);
  const position = index.entries.findIndex((entry) => entry.id === id);
  if (position === -1) {
    return null;
  }
  const current = index.entries[position]!;
  const updated: AutoBackupEntry = { ...current, ...patch, id: current.id };
  const entries = index.entries.slice();
  entries[position] = updated;
  writeAutoBackupIndex(paths, { version: 1, updatedAt: now, entries });
  return updated;
}

export function resolveAutoBackupFilePath(paths: DataPaths, fileRelPath: string): string {
  if (
    fileRelPath.startsWith('/') ||
    fileRelPath.startsWith('\\') ||
    fileRelPath.includes('\\') ||
    fileRelPath.includes('\0')
  ) {
    throw new Error('非法的自动备份路径');
  }
  const segments = fileRelPath.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error('非法的自动备份路径');
  }
  const root = path.resolve(paths.autoBackupsDir);
  const fullPath = path.resolve(root, fileRelPath);
  if (!fullPath.startsWith(`${root}${path.sep}`)) {
    throw new Error('非法的自动备份路径');
  }
  return fullPath;
}

export function saveProjectAutoBackup(
  paths: DataPaths,
  input: SaveProjectAutoBackupInput,
): AutoBackupEntry {
  const now = input.now ?? Date.now();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(input.project.id)) {
    throw new Error('非法的项目标识');
  }
  const id = createUlid(now);
  const projectDir = path.join(paths.autoBackupProjectsDir, input.project.id);
  const fileName = `${now}-${id}.rinova-project.zip`;
  const fileRelPath = `projects/${input.project.id}/${fileName}`;
  const targetPath = path.join(projectDir, fileName);
  writeFileAtomic(paths, targetPath, input.buffer);
  const entry: AutoBackupEntry = {
    id,
    kind: 'project',
    projectId: input.project.id,
    projectName: input.project.name,
    projectSlug: input.project.slug,
    fileRelPath,
    createdAt: now,
    size: input.buffer.byteLength,
    sha256: input.sha256,
    reason: input.reason,
    triggeredBy: input.actor?.id ?? null,
    triggeredByName: input.actor?.displayName ?? null,
    backupExportedAt: input.exportedAt,
    sourceAppVersion: input.sourceAppVersion,
    schemaVersion: 1,
    note: null,
    lastRestoredAt: null,
    restoreCount: 0,
    dbSha256: null,
    dbSize: null,
  };
  try {
    addAutoBackupEntry(paths, entry, now);
  } catch (error) {
    try {
      fs.rmSync(targetPath, { force: true });
    } catch {
      void 0;
    }
    throw error;
  }
  return entry;
}
