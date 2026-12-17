import fs from 'node:fs';
import path from 'node:path';
import {
  ERROR_CODES,
  SITE_BACKUP_FORMAT,
  SITE_BACKUP_SCHEMA_VERSION,
  createUlid,
  type AuthUser,
  type SiteBackupAnalysisResponse,
  type SiteBackupCounts,
  type SiteBackupCurrentProjectSummary,
  type SiteBackupCurrentSummary,
  type SiteBackupManifest,
  type SiteBackupMeta,
  type SiteBackupProjectSummary,
  type SiteBackupRestoreResponse,
} from '@rinova/shared';
import type { AppConfig } from '../../config.js';
import { openSqliteDatabase, type SqliteDatabase } from '../../db/client.js';
import type { DatabaseConnectionHolder } from '../../db/connection-holder.js';
import { runMigrations } from '../../db/migrate.js';
import { AppError } from '../../errors.js';
import { setMaintenanceMode } from '../../plugins/maintenance.js';
import type { DataPaths } from '../../storage/paths.js';
import {
  addAutoBackupEntry,
  readAutoBackupIndex,
  resolveAutoBackupFilePath,
  updateAutoBackupEntry,
  writeFileAtomic,
  type AutoBackupEntry,
} from './auto-backups.js';
import { BACKUP_ERROR_CODES } from './codes.js';
import { sha256Hex } from './format.js';
import {
  buildSiteBackupArchive,
  parseSiteBackupArchive,
  SITE_BACKUP_DB_PATH,
  type BuiltSiteBackup,
  type ExtractedSiteBackup,
} from './site-format.js';

const RESTORE_MARKER_FILENAME = '.restore-state.json';
const DB_PREV_DIRNAME = 'db.prev';
const STORAGE_PREV_DIRNAME = 'storage.prev';

export interface SiteBackupHooks {
  beforeAutoBackup?: () => void | Promise<void>;
  afterMaintenanceEnabled?: () => void | Promise<void>;
  afterSwap?: () => void | Promise<void>;
  onSchedulerStopped?: () => void;
  onSchedulerStarted?: () => void;
  rename?: (from: string, to: string) => void;
  openDatabase?: (dbFile: string) => SqliteDatabase;
}

export interface SiteBackupSchedulerControl {
  start(): void;
  stop(): void;
  isRunning(): boolean;
}

export interface SiteBackupServiceDeps {
  config: AppConfig;
  paths: DataPaths;
  holder: DatabaseConnectionHolder;
  scheduler?: SiteBackupSchedulerControl;
  hooks?: SiteBackupHooks;
}

export interface SiteBackupService {
  exportSiteBackup(
    actor: AuthUser,
  ): Promise<{ filename: string; data: Buffer; sha256: string; size: number }>;
  analyzeSiteBackup(buffer: Buffer): Promise<SiteBackupAnalysisResponse>;
  restoreSiteBackup(
    actor: AuthUser,
    buffer: Buffer,
    options?: { sourceAutoBackupId?: string | null },
  ): Promise<SiteBackupRestoreResponse>;
  restoreSiteAutoBackup(entryId: string, actor: AuthUser): Promise<SiteBackupRestoreResponse>;
}

interface StagedSiteValidation {
  sqlite: SqliteDatabase;
  counts: SiteBackupCounts;
  projects: SiteBackupProjectSummary[];
}

const REQUIRED_STAGED_TABLES = [
  'users',
  'system_settings',
  'projects',
  'project_groups',
  'project_icons',
  'project_unicodes',
  'releases',
  'icon_sources',
];

function corrupted(message: string, details?: unknown): AppError {
  return new AppError(400, BACKUP_ERROR_CODES.BACKUP_CORRUPTED, message, details);
}

function tableExists(sqlite: SqliteDatabase, tableName: string): boolean {
  try {
    const row = sqlite
      .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName);
    return row !== undefined;
  } catch {
    return false;
  }
}

function countRows(sqlite: SqliteDatabase, tableName: string): number {
  if (!tableExists(sqlite, tableName)) {
    return 0;
  }
  try {
    const row = sqlite.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get() as
      | { count: number }
      | undefined;
    return typeof row?.count === 'number' ? row.count : 0;
  } catch {
    return 0;
  }
}

function hasExistingSiteData(sqlite: SqliteDatabase): boolean {
  try {
    if (tableExists(sqlite, 'users')) {
      const row = sqlite.prepare('SELECT 1 AS found FROM users LIMIT 1').get();
      if (row) {
        return true;
      }
    }
    if (tableExists(sqlite, 'system_settings')) {
      const row = sqlite
        .prepare("SELECT 1 AS found FROM system_settings WHERE key = 'initialized' LIMIT 1")
        .get();
      if (row) {
        return true;
      }
    }
    if (tableExists(sqlite, 'projects')) {
      const row = sqlite.prepare('SELECT 1 AS found FROM projects LIMIT 1').get();
      if (row) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function readCurrentSummary(sqlite: SqliteDatabase): SiteBackupCurrentSummary {
  const initialized = hasExistingSiteData(sqlite);
  let projects: SiteBackupCurrentProjectSummary[] = [];
  if (tableExists(sqlite, 'projects')) {
    try {
      const rows = sqlite
        .prepare('SELECT id, name, slug, status FROM projects ORDER BY created_at ASC, id ASC')
        .all() as Array<{ id: string; name: string; slug: string; status: string }>;
      projects = rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        status: row.status === 'archived' ? 'archived' : 'active',
      }));
    } catch {
      projects = [];
    }
  }
  return {
    initialized,
    counts: {
      users: countRows(sqlite, 'users'),
      projects: countRows(sqlite, 'projects'),
      releases: countRows(sqlite, 'releases'),
      sources: countRows(sqlite, 'icon_sources'),
    },
    projects,
  };
}

function closeQuietly(sqlite: SqliteDatabase | null): void {
  if (!sqlite) {
    return;
  }
  try {
    if (sqlite.open) {
      sqlite.close();
    }
  } catch {
    void 0;
  }
}

function openAndValidateStagedDatabase(
  extracted: ExtractedSiteBackup,
  migrationsDir: string,
): StagedSiteValidation {
  let sqlite: SqliteDatabase | null = null;
  try {
    sqlite = openSqliteDatabase(extracted.dbFile);
    const integrityRows = sqlite.pragma('integrity_check') as Array<Record<string, unknown>>;
    const firstValue = integrityRows[0]
      ? Object.values(integrityRows[0])[0]
      : undefined;
    if (integrityRows.length !== 1 || firstValue !== 'ok') {
      const issues = integrityRows
        .map((row) => String(Object.values(row)[0] ?? ''))
        .slice(0, 10);
      throw corrupted('备份数据库完整性校验失败', { issues });
    }
    for (const requiredTable of ['users', 'system_settings', 'projects']) {
      if (!tableExists(sqlite, requiredTable)) {
        throw corrupted('备份数据库缺少必要的数据表');
      }
    }
    try {
      runMigrations(sqlite, migrationsDir);
    } catch {
      throw corrupted('备份数据库无法升级到当前版本');
    }
    for (const requiredTable of REQUIRED_STAGED_TABLES) {
      if (!tableExists(sqlite, requiredTable)) {
        throw corrupted('备份数据库缺少必要的数据表');
      }
    }
    const adminRow = sqlite
      .prepare("SELECT 1 AS found FROM users WHERE role = 'admin' AND is_active = 1 LIMIT 1")
      .get();
    if (!adminRow) {
      throw corrupted('备份中缺少启用状态的管理员账号');
    }
    const counts: SiteBackupCounts = {
      users: countRows(sqlite, 'users'),
      projects: countRows(sqlite, 'projects'),
      releases: countRows(sqlite, 'releases'),
      icons: countRows(sqlite, 'project_icons'),
      groups: countRows(sqlite, 'project_groups'),
      unicodes: countRows(sqlite, 'project_unicodes'),
      sources: countRows(sqlite, 'icon_sources'),
      sourceIcons: countRows(sqlite, 'source_icons'),
      storageFiles: extracted.storageFiles,
    };
    const projectRows = sqlite
      .prepare(
        `SELECT p.id AS id, p.name AS name, p.slug AS slug, p.status AS status,
          (SELECT COUNT(*) FROM project_icons i WHERE i.project_id = p.id) AS iconCount,
          (SELECT COUNT(*) FROM releases r WHERE r.project_id = p.id) AS releaseCount
         FROM projects p
         ORDER BY p.created_at ASC, p.id ASC`,
      )
      .all() as Array<{
      id: string;
      name: string;
      slug: string;
      status: string;
      iconCount: number;
      releaseCount: number;
    }>;
    const projects: SiteBackupProjectSummary[] = projectRows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status === 'archived' ? 'archived' : 'active',
      iconCount: row.iconCount,
      releaseCount: row.releaseCount,
    }));
    return { sqlite, counts, projects };
  } catch (error) {
    closeQuietly(sqlite);
    if (error instanceof AppError) {
      throw error;
    }
    throw corrupted('备份数据库损坏或无法读取');
  }
}

function mergeProjectUnicodeProtection(
  currentSqlite: SqliteDatabase,
  stagedSqlite: SqliteDatabase,
): void {
  if (
    !tableExists(currentSqlite, 'projects') ||
    !tableExists(currentSqlite, 'project_unicodes') ||
    !tableExists(stagedSqlite, 'projects') ||
    !tableExists(stagedSqlite, 'project_unicodes')
  ) {
    return;
  }
  const stagingProjects = stagedSqlite.prepare('SELECT id FROM projects').all() as Array<{
    id: string;
  }>;
  const stagingProjectIds = new Set(stagingProjects.map((row) => row.id));
  if (stagingProjectIds.size === 0) {
    return;
  }
  const currentRows = currentSqlite
    .prepare('SELECT project_id, codepoint, first_slug, allocated_at FROM project_unicodes')
    .all() as Array<{
    project_id: string;
    codepoint: number;
    first_slug: string;
    allocated_at: number;
  }>;
  const relevantRows = currentRows.filter((row) => stagingProjectIds.has(row.project_id));
  if (relevantRows.length === 0) {
    return;
  }
  const insertStatement = stagedSqlite.prepare(
    `INSERT OR IGNORE INTO project_unicodes (project_id, codepoint, icon_id, first_slug, allocated_at)
     VALUES (?, ?, NULL, ?, ?)`,
  );
  const apply = stagedSqlite.transaction(
    (rows: Array<{ project_id: string; codepoint: number; first_slug: string; allocated_at: number }>) => {
      for (const row of rows) {
        insertStatement.run(row.project_id, row.codepoint, row.first_slug, row.allocated_at);
      }
    },
  );
  apply(relevantRows);
}

function restoreMarkerPath(paths: DataPaths): string {
  return path.join(paths.root, RESTORE_MARKER_FILENAME);
}

function writeRestoreMarker(paths: DataPaths, phase: 'swapping' | 'swapped', now: number): void {
  writeFileAtomic(
    paths,
    restoreMarkerPath(paths),
    Buffer.from(JSON.stringify({ phase, at: now }), 'utf8'),
  );
}

function removeRestoreMarker(paths: DataPaths): void {
  try {
    fs.rmSync(restoreMarkerPath(paths), { force: true });
  } catch {
    void 0;
  }
}

export function recoverInterruptedSiteRestore(paths: DataPaths): void {
  const markerPath = restoreMarkerPath(paths);
  const dbPrev = path.join(paths.root, DB_PREV_DIRNAME);
  const storagePrev = path.join(paths.root, STORAGE_PREV_DIRNAME);
  const markerExists = fs.existsSync(markerPath);
  let phase: string | null = null;
  if (markerExists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as { phase?: unknown };
      phase = typeof parsed.phase === 'string' ? parsed.phase : null;
    } catch {
      phase = null;
    }
  }
  if (phase === 'swapped') {
    try {
      fs.rmSync(dbPrev, { recursive: true, force: true });
    } catch {
      void 0;
    }
    try {
      fs.rmSync(storagePrev, { recursive: true, force: true });
    } catch {
      void 0;
    }
    removeRestoreMarker(paths);
    return;
  }
  const needsRollback =
    markerExists ||
    (fs.existsSync(dbPrev) && !fs.existsSync(paths.dbDir)) ||
    (fs.existsSync(storagePrev) && !fs.existsSync(paths.storageDir));
  if (!needsRollback) {
    return;
  }
  if (fs.existsSync(dbPrev)) {
    try {
      if (fs.existsSync(paths.dbDir)) {
        fs.rmSync(paths.dbDir, { recursive: true, force: true });
      }
      fs.renameSync(dbPrev, paths.dbDir);
    } catch {
      void 0;
    }
  }
  if (fs.existsSync(storagePrev)) {
    try {
      if (fs.existsSync(paths.storageDir)) {
        fs.rmSync(paths.storageDir, { recursive: true, force: true });
      }
      fs.renameSync(storagePrev, paths.storageDir);
    } catch {
      void 0;
    }
  }
  removeRestoreMarker(paths);
}

export function siteBackupFilename(now: number): string {
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  return `rinova-site-backup-${stamp}.tar.gz`;
}

function saveSiteAutoBackup(
  paths: DataPaths,
  built: BuiltSiteBackup,
  actor: AuthUser,
  reason: string,
  now: number,
): AutoBackupEntry {
  const id = createUlid(now);
  const fileName = `${now}-${id}.rinova-site.tar.gz`;
  const fileRelPath = `site/${fileName}`;
  const targetDir = paths.autoBackupSiteDir;
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, fileName);
  writeFileAtomic(paths, targetPath, built.buffer);
  const dbFileEntry = built.manifest.files.find((file) => file.path === SITE_BACKUP_DB_PATH);
  const entry: AutoBackupEntry = {
    id,
    kind: 'site',
    projectId: null,
    projectName: null,
    projectSlug: null,
    fileRelPath,
    createdAt: now,
    size: built.buffer.byteLength,
    sha256: built.sha256,
    reason,
    triggeredBy: actor?.id ?? null,
    triggeredByName: actor?.displayName ?? null,
    backupExportedAt: built.manifest.exportedAt,
    sourceAppVersion: built.manifest.sourceAppVersion,
    schemaVersion: built.manifest.schemaVersion,
    note: null,
    lastRestoredAt: null,
    restoreCount: 0,
    dbSha256: dbFileEntry?.sha256 ?? built.manifest.stats?.dbSha256 ?? null,
    dbSize: dbFileEntry?.size ?? built.manifest.stats?.dbSize ?? null,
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

function backupMetaFromManifest(manifest: SiteBackupManifest): SiteBackupMeta {
  return {
    exportedAt: manifest.exportedAt,
    sourceAppVersion: manifest.sourceAppVersion,
    format: SITE_BACKUP_FORMAT,
    schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
  };
}

export function createSiteBackupService(deps: SiteBackupServiceDeps): SiteBackupService {
  const { config, paths, holder, scheduler, hooks } = deps;

  function assertAdmin(actor: AuthUser): void {
    if (actor.role !== 'admin') {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '需要管理员权限');
    }
  }

  async function performSiteRestore(
    actor: AuthUser,
    buffer: Buffer,
    sourceAutoBackupId: string | null,
  ): Promise<SiteBackupRestoreResponse> {
    assertAdmin(actor);
    const now = Date.now();
    const extracted = parseSiteBackupArchive(buffer, paths);
    let staged: SqliteDatabase | null = null;
    let maintenanceEnabled = false;
    let schedulerStopped = false;
    let autoEntry: AutoBackupEntry | null = null;
    try {
      const validation = openAndValidateStagedDatabase(extracted, config.migrationsDir);
      staged = validation.sqlite;
      setMaintenanceMode(true);
      maintenanceEnabled = true;
      const wasSchedulerRunning = scheduler?.isRunning() ?? false;
      scheduler?.stop();
      schedulerStopped = wasSchedulerRunning;
      if (wasSchedulerRunning) {
        hooks?.onSchedulerStopped?.();
      }
      if (hooks?.afterMaintenanceEnabled) {
        await hooks.afterMaintenanceEnabled();
      }
      const current = holder.getCurrent();
      if (hasExistingSiteData(current.sqlite)) {
        let built: BuiltSiteBackup;
        try {
          if (hooks?.beforeAutoBackup) {
            await hooks.beforeAutoBackup();
          }
          built = await buildSiteBackupArchive({ paths, sqlite: current.sqlite, now });
        } catch (error) {
          const detail = error instanceof Error && error.message ? `：${error.message}` : '';
          throw new AppError(
            500,
            BACKUP_ERROR_CODES.AUTO_BACKUP_FAILED,
            `恢复前自动备份失败，已中止恢复${detail}`,
          );
        }
        try {
          autoEntry = saveSiteAutoBackup(paths, built, actor, 'restore', now);
        } catch (error) {
          const detail = error instanceof Error && error.message ? `：${error.message}` : '';
          throw new AppError(
            500,
            BACKUP_ERROR_CODES.AUTO_BACKUP_FAILED,
            `恢复前自动备份失败，已中止恢复${detail}`,
          );
        }
      }
      mergeProjectUnicodeProtection(current.sqlite, staged);
      try {
        staged.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        void 0;
      }
      staged.close();
      staged = null;

      const stagingDb = path.join(extracted.stagingDir, 'db');
      const stagingStorage = path.join(extracted.stagingDir, 'storage');
      fs.mkdirSync(stagingDb, { recursive: true });
      fs.mkdirSync(stagingStorage, { recursive: true });
      const dbPrev = path.join(paths.root, DB_PREV_DIRNAME);
      const storagePrev = path.join(paths.root, STORAGE_PREV_DIRNAME);
      const hadDb = fs.existsSync(paths.dbDir);
      const hadStorage = fs.existsSync(paths.storageDir);
      const swapState = {
        movedDb: false,
        movedStorage: false,
        installedDb: false,
        installedStorage: false,
      };
      const doRename = hooks?.rename ?? ((from: string, to: string) => fs.renameSync(from, to));
      const tryRename = (from: string, to: string): void => {
        try {
          fs.renameSync(from, to);
        } catch {
          void 0;
        }
      };

      writeRestoreMarker(paths, 'swapping', Date.now());
      holder.closeCurrent();
      for (const stalePrev of [dbPrev, storagePrev]) {
        try {
          fs.rmSync(stalePrev, { recursive: true, force: true });
        } catch {
          void 0;
        }
      }
      try {
        if (hadDb) {
          doRename(paths.dbDir, dbPrev);
          swapState.movedDb = true;
        }
        if (hadStorage) {
          doRename(paths.storageDir, storagePrev);
          swapState.movedStorage = true;
        }
        doRename(stagingDb, paths.dbDir);
        swapState.installedDb = true;
        doRename(stagingStorage, paths.storageDir);
        swapState.installedStorage = true;
        if (hooks?.afterSwap) {
          await hooks.afterSwap();
        }
        const opener = hooks?.openDatabase ?? openSqliteDatabase;
        let newSqlite: SqliteDatabase | null = null;
        try {
          newSqlite = opener(paths.dbFile);
          runMigrations(newSqlite, config.migrationsDir);
          holder.replace(newSqlite);
          newSqlite = null;
        } finally {
          closeQuietly(newSqlite);
        }
      } catch (error) {
        if (swapState.installedStorage) {
          tryRename(paths.storageDir, stagingStorage);
        }
        if (swapState.movedStorage) {
          tryRename(storagePrev, paths.storageDir);
        }
        if (swapState.installedDb) {
          tryRename(paths.dbDir, stagingDb);
        }
        if (swapState.movedDb) {
          tryRename(dbPrev, paths.dbDir);
        }
        if (!fs.existsSync(paths.dbFile) && fs.existsSync(dbPrev) && !fs.existsSync(paths.dbDir)) {
          tryRename(dbPrev, paths.dbDir);
        }
        try {
          holder.replace(openSqliteDatabase(paths.dbFile));
        } catch {
          void 0;
        }
        removeRestoreMarker(paths);
        const reason = error instanceof Error && error.message ? error.message : '';
        throw new AppError(
          500,
          BACKUP_ERROR_CODES.BACKUP_RESTORE_FAILED,
          '站点恢复失败，已回滚至恢复前状态',
          reason ? { reason } : undefined,
        );
      }
      try {
        writeRestoreMarker(paths, 'swapped', Date.now());
      } catch {
        void 0;
      }
      try {
        fs.rmSync(dbPrev, { recursive: true, force: true });
      } catch {
        void 0;
      }
      try {
        fs.rmSync(storagePrev, { recursive: true, force: true });
      } catch {
        void 0;
      }
      removeRestoreMarker(paths);

      const restoredAt = Date.now();
      if (sourceAutoBackupId) {
        try {
          const latest = readAutoBackupIndex(paths).entries.find(
            (entry) => entry.id === sourceAutoBackupId,
          );
          if (latest) {
            updateAutoBackupEntry(
              paths,
              sourceAutoBackupId,
              {
                lastRestoredAt: restoredAt,
                restoreCount: (latest.restoreCount ?? 0) + 1,
              },
              restoredAt,
            );
          }
        } catch {
          void 0;
        }
      }
      return {
        restored: true,
        autoBackupId: autoEntry?.id ?? null,
        restoredFromAutoBackupId: sourceAutoBackupId,
        backupMeta: backupMetaFromManifest(extracted.manifest),
        projectCount: validation.projects.length,
        counts: validation.counts,
        restoredAt,
      };
    } finally {
      if (maintenanceEnabled) {
        setMaintenanceMode(false);
      }
      if (schedulerStopped) {
        scheduler?.start();
        hooks?.onSchedulerStarted?.();
      }
      closeQuietly(staged);
      try {
        fs.rmSync(extracted.stagingDir, { recursive: true, force: true });
      } catch {
        void 0;
      }
    }
  }

  return {
    async exportSiteBackup(actor) {
      assertAdmin(actor);
      try {
        const current = holder.getCurrent();
        const now = Date.now();
        const built = await buildSiteBackupArchive({ paths, sqlite: current.sqlite, now });
        return {
          filename: siteBackupFilename(now),
          data: built.buffer,
          sha256: built.sha256,
          size: built.buffer.byteLength,
        };
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        const detail = error instanceof Error && error.message ? `：${error.message}` : '';
        throw new AppError(
          500,
          BACKUP_ERROR_CODES.BACKUP_EXPORT_FAILED,
          `导出整站备份失败${detail}`,
        );
      }
    },

    async analyzeSiteBackup(buffer) {
      const extracted = parseSiteBackupArchive(buffer, paths);
      let staged: SqliteDatabase | null = null;
      try {
        const validation = openAndValidateStagedDatabase(extracted, config.migrationsDir);
        staged = validation.sqlite;
        const current = holder.getCurrent();
        const currentSummary = readCurrentSummary(current.sqlite);
        return {
          backupMeta: backupMetaFromManifest(extracted.manifest),
          counts: validation.counts,
          projects: validation.projects,
          currentInitialized: currentSummary.initialized,
          currentSummary,
        };
      } finally {
        closeQuietly(staged);
        try {
          fs.rmSync(extracted.stagingDir, { recursive: true, force: true });
        } catch {
          void 0;
        }
      }
    },

    async restoreSiteBackup(actor, buffer, options) {
      return performSiteRestore(actor, buffer, options?.sourceAutoBackupId ?? null);
    },

    async restoreSiteAutoBackup(entryId, actor) {
      assertAdmin(actor);
      const entry = readAutoBackupIndex(paths).entries.find((item) => item.id === entryId);
      if (!entry) {
        throw new AppError(
          404,
          BACKUP_ERROR_CODES.AUTO_BACKUP_NOT_FOUND,
          '自动备份不存在',
        );
      }
      if (entry.kind !== 'site') {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          '该自动备份不是整站备份，无法按整站恢复',
        );
      }
      let filePath: string;
      try {
        filePath = resolveAutoBackupFilePath(paths, entry.fileRelPath);
      } catch {
        throw new AppError(
          404,
          BACKUP_ERROR_CODES.AUTO_BACKUP_NOT_FOUND,
          '自动备份文件不存在',
        );
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        throw new AppError(
          404,
          BACKUP_ERROR_CODES.AUTO_BACKUP_NOT_FOUND,
          '自动备份文件不存在',
        );
      }
      const buffer = fs.readFileSync(filePath);
      if (entry.size !== buffer.byteLength || sha256Hex(buffer) !== entry.sha256) {
        throw corrupted('自动备份文件校验失败，可能已损坏');
      }
      return performSiteRestore(actor, buffer, entry.id);
    },
  };
}
