import fs from 'node:fs';
import path from 'node:path';
import {
  ERROR_CODES,
  createUlid,
  type AuthUser,
  type DraftStatus,
  type ProjectSummary,
} from '@rinova/shared';
import { asc, eq, sql } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import {
  projectDraftDeletions,
  projectGroups,
  projectIcons,
  projectSlugHistory,
  projectUnicodes,
  projects,
  releaseIcons,
  releases,
  users,
} from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import type { DataPaths } from '../../storage/paths.js';
import {
  listAutoBackupEntries,
  readAutoBackupIndex,
  resolveAutoBackupFilePath,
  saveProjectAutoBackup,
  updateAutoBackupEntry,
  writeFileAtomic,
  type AutoBackupEntry,
  type AutoBackupFilter,
} from './auto-backups.js';
import { BACKUP_ERROR_CODES } from './codes.js';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  buildBackupArchive,
  parseBackupArchive,
  parseFontConfigJson,
  parseFontFormatsJson,
  parseIconKeywordsJson,
  parseIconSourceMetaJson,
  parseIconTransformJson,
  parseJsonArray,
  sha256Hex,
  type BackupManifestProject,
  type BackupProjectData,
  type BuiltBackupArchive,
  type ParsedBackup,
} from './format.js';

type ProjectRow = typeof projects.$inferSelect;

export interface BackupConflictProject {
  id: string;
  name: string;
  slug: string;
  releaseCount: number;
  draftRevision: number;
  status: 'active' | 'archived';
}

export interface BackupAnalysisResult {
  backupMeta: {
    exportedAt: number;
    sourceAppVersion: string;
    format: typeof BACKUP_FORMAT;
    schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  };
  project: BackupManifestProject & {
    status: 'active' | 'archived';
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

export interface BackupImportInput {
  mode: 'new' | 'overwrite';
  name?: string;
  creatorId?: string;
  projectId?: string;
  expectedDraftRevision?: number;
  expectedReleaseCount?: number;
}

export interface BackupImportResult {
  mode: 'new' | 'overwrite';
  project: ProjectSummary;
  backup: {
    exportedAt: number;
    sourceAppVersion: string;
    project: BackupManifestProject;
  };
  autoBackupId: string | null;
  restoredFromAutoBackupId: string | null;
}

export interface BackupsService {
  exportProjectBackup(
    projectId: string,
    actor: AuthUser,
  ): { filename: string; data: Buffer; sha256: string };
  analyzeBackup(buffer: Buffer): BackupAnalysisResult;
  importBackup(actor: AuthUser, buffer: Buffer, input: BackupImportInput): BackupImportResult;
  listAutoBackups(filter: AutoBackupFilter): { autoBackups: AutoBackupEntry[] };
  getAutoBackupEntry(entryId: string): AutoBackupEntry | null;
  restoreAutoBackup(entryId: string, actor: AuthUser): BackupImportResult;
}

export interface BackupsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  paths: DataPaths;
}

type IdTableKind =
  | 'groups'
  | 'icons'
  | 'releases'
  | 'releaseIcons'
  | 'slugHistory'
  | 'draftDeletions';

interface TakenIdSets {
  groups: Set<string>;
  icons: Set<string>;
  releases: Set<string>;
  releaseIcons: Set<string>;
  slugHistory: Set<string>;
  draftDeletions: Set<string>;
}

interface ReplacementRows {
  groupRows: Array<typeof projectGroups.$inferInsert>;
  iconRows: Array<typeof projectIcons.$inferInsert>;
  unicodeRows: Array<typeof projectUnicodes.$inferInsert>;
  slugHistoryRows: Array<typeof projectSlugHistory.$inferInsert>;
  draftDeletionRows: Array<typeof projectDraftDeletions.$inferInsert>;
  releaseRows: Array<typeof releases.$inferInsert>;
  releaseIconRows: Array<typeof releaseIcons.$inferInsert>;
  releaseIdMap: Map<string, string>;
  latestReleaseId: string | null;
}

interface BuildReplacementOptions {
  projectId: string;
  preserveIds: boolean;
  now: number;
  resolveLocalUserId: (id: string | null) => string | null;
}

function requireProjectRow(orm: OrmDatabase, projectId: string): ProjectRow {
  const row = orm.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!row) {
    throw new AppError(404, ERROR_CODES.PROJECT_NOT_FOUND, '项目不存在');
  }
  return row;
}

function buildProjectSummary(orm: OrmDatabase, row: ProjectRow): ProjectSummary {
  const countRow = orm
    .select({ count: sql<number>`count(*)` })
    .from(projectIcons)
    .where(eq(projectIcons.projectId, row.id))
    .get();
  const iconCount = countRow?.count ?? 0;
  const draftStatus: DraftStatus =
    row.latestReleaseId === null ? (iconCount > 0 ? 'unreleased' : 'empty') : 'synced';
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    creatorId: row.creatorId ?? null,
    creatorName: row.creatorName,
    status: row.status,
    isPublishing: row.isPublishing,
    draftRevision: row.draftRevision,
    iconCount,
    latestReleaseId: row.latestReleaseId ?? null,
    releaseCount: row.releaseCount,
    draftStatus,
    fontConfig: parseFontConfigJson(row.fontConfigJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function loadBackupProjectData(
  orm: OrmDatabase,
  paths: DataPaths,
  projectId: string,
): { project: ProjectRow; data: BackupProjectData; releaseFiles: Map<string, Buffer> } {
  const project = requireProjectRow(orm, projectId);
  const groupRows = orm
    .select()
    .from(projectGroups)
    .where(eq(projectGroups.projectId, projectId))
    .orderBy(asc(projectGroups.sortOrder), asc(projectGroups.createdAt), asc(projectGroups.id))
    .all();
  const iconRows = orm
    .select()
    .from(projectIcons)
    .where(eq(projectIcons.projectId, projectId))
    .orderBy(asc(projectIcons.createdAt), asc(projectIcons.id))
    .all();
  const unicodeRows = orm
    .select()
    .from(projectUnicodes)
    .where(eq(projectUnicodes.projectId, projectId))
    .orderBy(asc(projectUnicodes.codepoint))
    .all();
  const slugHistoryRows = orm
    .select()
    .from(projectSlugHistory)
    .where(eq(projectSlugHistory.projectId, projectId))
    .orderBy(asc(projectSlugHistory.recordedAt), asc(projectSlugHistory.id))
    .all();
  const deletionRows = orm
    .select()
    .from(projectDraftDeletions)
    .where(eq(projectDraftDeletions.projectId, projectId))
    .orderBy(asc(projectDraftDeletions.deletedAt), asc(projectDraftDeletions.id))
    .all();
  const releaseRows = orm
    .select()
    .from(releases)
    .where(eq(releases.projectId, projectId))
    .orderBy(asc(releases.seqNo), asc(releases.id))
    .all();
  const releaseIconRows = orm
    .select()
    .from(releaseIcons)
    .where(eq(releaseIcons.projectId, projectId))
    .orderBy(asc(releaseIcons.releaseId), asc(releaseIcons.slug), asc(releaseIcons.id))
    .all();
  const releaseFiles = new Map<string, Buffer>();
  const storageRoot = path.resolve(paths.storageDir);
  for (const row of releaseRows) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(row.id)) {
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_EXPORT_FAILED,
        `历史版本 ${row.version} 标识不合法，无法导出备份`,
      );
    }
    const filePath = path.resolve(storageRoot, row.zipRelPath);
    if (
      !filePath.startsWith(`${storageRoot}${path.sep}`) ||
      !fs.existsSync(filePath) ||
      !fs.statSync(filePath).isFile()
    ) {
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_EXPORT_FAILED,
        `历史版本 ${row.version} 的资源包缺失，无法导出备份`,
      );
    }
    const buffer = fs.readFileSync(filePath);
    if (buffer.byteLength !== row.zipSize || sha256Hex(buffer) !== row.zipSha256) {
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_EXPORT_FAILED,
        `历史版本 ${row.version} 的资源包校验失败，无法导出备份`,
      );
    }
    releaseFiles.set(row.id, buffer);
  }
  const data: BackupProjectData = {
    schemaVersion: 1,
    project: {
      id: project.id,
      name: project.name,
      slug: project.slug,
      description: project.description,
      creatorId: project.creatorId ?? null,
      creatorName: project.creatorName,
      status: project.status,
      draftRevision: project.draftRevision,
      fontConfig: parseFontConfigJson(project.fontConfigJson),
      fontConfigUpdatedBy: project.fontConfigUpdatedBy ?? null,
      fontConfigUpdatedByName: project.fontConfigUpdatedByName ?? null,
      fontConfigUpdatedAt: project.fontConfigUpdatedAt ?? null,
      latestReleaseId: project.latestReleaseId ?? null,
      releaseCount: project.releaseCount,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    },
    groups: groupRows.map((row) => ({
      id: row.id,
      name: row.name,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    icons: iconRows.map((row) => ({
      id: row.id,
      groupId: row.groupId ?? null,
      slug: row.slug,
      displayName: row.displayName,
      keywords: parseIconKeywordsJson(row.keywordsJson),
      mode: row.mode,
      unicode: row.unicode ?? null,
      isMulticolor: row.isMulticolor,
      monochromeStale: row.monochromeStale,
      originalSvg: row.originalSvg,
      monochromeSvg: row.monochromeSvg ?? null,
      graphicHash: row.graphicHash,
      transform: parseIconTransformJson(row.transformJson),
      sourceMeta: parseIconSourceMetaJson(row.sourceMetaJson),
      version: row.version,
      updatedBy: row.updatedBy ?? null,
      updatedByName: row.updatedByName ?? null,
      updatedAt: row.updatedAt,
      createdAt: row.createdAt,
    })),
    unicodes: unicodeRows.map((row) => ({
      codepoint: row.codepoint,
      iconId: row.iconId ?? null,
      firstSlug: row.firstSlug,
      allocatedAt: row.allocatedAt,
    })),
    slugHistory: slugHistoryRows.map((row) => ({
      id: row.id,
      slug: row.slug,
      lastUnicode: row.lastUnicode ?? null,
      lastMode: row.lastMode,
      lastSvg: row.lastSvg,
      fate: row.fate,
      renamedToSlug: row.renamedToSlug ?? null,
      recordedByName: row.recordedByName,
      recordedAt: row.recordedAt,
    })),
    draftDeletions: deletionRows.map((row) => ({
      id: row.id,
      releaseIconId: row.releaseIconId,
      slug: row.slug,
      displayName: row.displayName,
      unicode: row.unicode ?? null,
      mode: row.mode,
      lastSvg: row.lastSvg,
      deletedBy: row.deletedBy ?? null,
      deletedByName: row.deletedByName,
      deletedAt: row.deletedAt,
    })),
    releases: releaseRows.map((row) => {
      const fontConfig = parseFontConfigJson(row.fontConfigJson);
      return {
        id: row.id,
        version: row.version,
        seqNo: row.seqNo,
        notes: row.notes,
        publisherId: row.publisherId ?? null,
        publisherName: row.publisherName,
        publishedAt: row.publishedAt,
        fontConfig,
        fontFormats: parseFontFormatsJson(row.fontFormatsJson, fontConfig.formats),
        iconCount: row.iconCount,
        fontIconCount: row.fontIconCount,
        svgOnlyCount: row.svgOnlyCount,
        changes: parseJsonArray(row.changesJson),
        breakingChanges: parseJsonArray(row.breakingChangesJson),
        zipSha256: row.zipSha256,
        zipSize: row.zipSize,
      };
    }),
    releaseIcons: releaseIconRows.map((row) => ({
      id: row.id,
      releaseId: row.releaseId,
      draftIconId: row.draftIconId,
      slug: row.slug,
      displayName: row.displayName,
      keywords: parseIconKeywordsJson(row.keywordsJson),
      groupName: row.groupName ?? null,
      mode: row.mode,
      unicode: row.unicode ?? null,
      isMulticolor: row.isMulticolor,
      originalSvg: row.originalSvg,
      monochromeSvg: row.monochromeSvg ?? null,
      transform: parseIconTransformJson(row.transformJson),
      sourceMeta: parseIconSourceMetaJson(row.sourceMetaJson),
      lastModifiedByName: row.lastModifiedByName ?? null,
      lastModifiedAt: row.lastModifiedAt,
    })),
  };
  return { project, data, releaseFiles };
}

function buildProjectBackupArchive(
  orm: OrmDatabase,
  paths: DataPaths,
  projectId: string,
  now: number,
): BuiltBackupArchive {
  const loaded = loadBackupProjectData(orm, paths, projectId);
  return buildBackupArchive(loaded.data, loaded.releaseFiles, now);
}

function loadConflictProjects(
  orm: OrmDatabase,
  name: string,
  slug: string,
): { sameName: BackupConflictProject[]; sameSlug: BackupConflictProject[] } {
  const columns = {
    id: projects.id,
    name: projects.name,
    slug: projects.slug,
    releaseCount: projects.releaseCount,
    draftRevision: projects.draftRevision,
    status: projects.status,
  };
  const sameName = orm
    .select(columns)
    .from(projects)
    .where(eq(projects.name, name))
    .orderBy(asc(projects.createdAt), asc(projects.id))
    .all();
  const sameSlug = orm
    .select(columns)
    .from(projects)
    .where(sql`lower(${projects.slug}) = ${slug.toLowerCase()}`)
    .orderBy(asc(projects.createdAt), asc(projects.id))
    .all();
  return { sameName, sameSlug };
}

function isSlugTaken(orm: OrmDatabase, slug: string): boolean {
  const row = orm
    .select({ id: projects.id })
    .from(projects)
    .where(sql`lower(${projects.slug}) = ${slug.toLowerCase()}`)
    .get();
  return row !== undefined;
}

function deriveUniqueSlug(orm: OrmDatabase, desired: string, now: number): string {
  if (!isSlugTaken(orm, desired)) {
    return desired;
  }
  for (let index = 2; index < 1000; index += 1) {
    const suffix = `-${index}`;
    const base = desired.slice(0, 48 - suffix.length).replace(/-+$/g, '');
    const candidate = `${base || 'project'}${suffix}`;
    if (!isSlugTaken(orm, candidate)) {
      return candidate;
    }
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = `project-${createUlid(now).slice(-6).toLowerCase()}`;
    if (!isSlugTaken(orm, candidate)) {
      return candidate;
    }
  }
  throw new AppError(500, BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED, '无法生成可用的项目标识');
}

function createUniqueProjectId(
  orm: OrmDatabase,
  paths: DataPaths,
  now: number,
): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const id = createUlid(now);
    const exists = orm.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get();
    if (exists) {
      continue;
    }
    if (fs.existsSync(path.join(paths.releasesDir, id))) {
      continue;
    }
    return id;
  }
  throw new AppError(500, BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED, '无法生成项目标识');
}

function loadTakenIdSets(sqlite: SqliteDatabase, excludeProjectId: string | null): TakenIdSets {
  const load = (table: string): Set<string> => {
    const rows = excludeProjectId
      ? (sqlite
          .prepare(`SELECT id FROM ${table} WHERE project_id <> ?`)
          .all(excludeProjectId) as Array<{ id: string }>)
      : (sqlite.prepare(`SELECT id FROM ${table}`).all() as Array<{ id: string }>);
    return new Set(rows.map((row) => row.id));
  };
  return {
    groups: load('project_groups'),
    icons: load('project_icons'),
    releases: load('releases'),
    releaseIcons: load('release_icons'),
    slugHistory: load('project_slug_history'),
    draftDeletions: load('project_draft_deletions'),
  };
}

function createLocalUserResolver(
  sqlite: SqliteDatabase,
  mode: 'clear' | 'keep-existing',
): (id: string | null) => string | null {
  const cache = new Map<string, boolean>();
  return (id) => {
    if (!id || mode === 'clear') {
      return null;
    }
    let exists = cache.get(id);
    if (exists === undefined) {
      exists = Boolean(sqlite.prepare('SELECT 1 FROM users WHERE id = ?').get(id));
      cache.set(id, exists);
    }
    return exists ? id : null;
  };
}

function buildReplacementRows(
  sqlite: SqliteDatabase,
  data: BackupProjectData,
  options: BuildReplacementOptions,
): ReplacementRows {
  const taken = loadTakenIdSets(sqlite, options.preserveIds ? options.projectId : null);
  const reserved: Record<IdTableKind, Set<string>> = {
    groups: new Set(taken.groups),
    icons: new Set(taken.icons),
    releases: new Set(taken.releases),
    releaseIcons: new Set(taken.releaseIcons),
    slugHistory: new Set(taken.slugHistory),
    draftDeletions: new Set(taken.draftDeletions),
  };
  for (const group of data.groups) {
    reserved.groups.add(group.id);
  }
  for (const icon of data.icons) {
    reserved.icons.add(icon.id);
  }
  for (const release of data.releases) {
    reserved.releases.add(release.id);
  }
  for (const icon of data.releaseIcons) {
    reserved.releaseIcons.add(icon.id);
  }
  for (const record of data.slugHistory) {
    reserved.slugHistory.add(record.id);
  }
  for (const record of data.draftDeletions) {
    reserved.draftDeletions.add(record.id);
  }
  const mapped: Record<IdTableKind, Map<string, string>> = {
    groups: new Map(),
    icons: new Map(),
    releases: new Map(),
    releaseIcons: new Map(),
    slugHistory: new Map(),
    draftDeletions: new Map(),
  };
  const generate = (kind: IdTableKind): string => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const id = createUlid(options.now);
      if (!reserved[kind].has(id)) {
        reserved[kind].add(id);
        return id;
      }
    }
    throw new AppError(500, BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED, '生成新标识失败');
  };
  const mapId = (kind: IdTableKind, oldId: string): string => {
    const existing = mapped[kind].get(oldId);
    if (existing) {
      return existing;
    }
    const next =
      options.preserveIds && !taken[kind].has(oldId) ? oldId : generate(kind);
    mapped[kind].set(oldId, next);
    return next;
  };
  for (const group of data.groups) {
    mapId('groups', group.id);
  }
  for (const icon of data.icons) {
    mapId('icons', icon.id);
  }
  for (const release of data.releases) {
    mapId('releases', release.id);
  }
  for (const icon of data.releaseIcons) {
    mapId('releaseIcons', icon.id);
  }
  for (const record of data.slugHistory) {
    mapId('slugHistory', record.id);
  }
  for (const record of data.draftDeletions) {
    mapId('draftDeletions', record.id);
  }
  const missingDraftIconIds = new Map<string, string>();
  const resolveDraftIconId = (oldId: string): string => {
    const mappedIcon = mapped.icons.get(oldId);
    if (mappedIcon) {
      return mappedIcon;
    }
    const existing = missingDraftIconIds.get(oldId);
    if (existing) {
      return existing;
    }
    const next = generate('icons');
    missingDraftIconIds.set(oldId, next);
    return next;
  };
  const missingReleaseIconIds = new Map<string, string>();
  const resolveDeletionReleaseIconId = (oldId: string): string => {
    const mappedIcon = mapped.releaseIcons.get(oldId);
    if (mappedIcon) {
      return mappedIcon;
    }
    const existing = missingReleaseIconIds.get(oldId);
    if (existing) {
      return existing;
    }
    const next = generate('releaseIcons');
    missingReleaseIconIds.set(oldId, next);
    return next;
  };
  const groupRows = data.groups.map((group) => ({
    id: mapped.groups.get(group.id)!,
    projectId: options.projectId,
    name: group.name,
    sortOrder: group.sortOrder,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  }));
  const iconRows = data.icons.map((icon) => ({
    id: mapped.icons.get(icon.id)!,
    projectId: options.projectId,
    groupId: icon.groupId ? mapped.groups.get(icon.groupId)! : null,
    slug: icon.slug,
    displayName: icon.displayName,
    keywordsJson: JSON.stringify(icon.keywords),
    mode: icon.mode,
    unicode: icon.unicode,
    isMulticolor: icon.isMulticolor,
    monochromeStale: icon.monochromeStale,
    originalSvg: icon.originalSvg,
    monochromeSvg: icon.monochromeSvg,
    graphicHash: icon.graphicHash,
    transformJson: JSON.stringify(icon.transform),
    sourceMetaJson: JSON.stringify(icon.sourceMeta),
    version: icon.version,
    updatedBy: options.resolveLocalUserId(icon.updatedBy),
    updatedByName: icon.updatedByName,
    updatedAt: icon.updatedAt,
    createdAt: icon.createdAt,
  }));
  const unicodeRows = data.unicodes.map((record) => ({
    projectId: options.projectId,
    codepoint: record.codepoint,
    iconId: record.iconId ? (mapped.icons.get(record.iconId) ?? null) : null,
    firstSlug: record.firstSlug,
    allocatedAt: record.allocatedAt,
  }));
  const slugHistoryRows = data.slugHistory.map((record) => ({
    id: mapped.slugHistory.get(record.id)!,
    projectId: options.projectId,
    slug: record.slug,
    lastUnicode: record.lastUnicode,
    lastMode: record.lastMode,
    lastSvg: record.lastSvg,
    fate: record.fate,
    renamedToSlug: record.renamedToSlug,
    recordedByName: record.recordedByName,
    recordedAt: record.recordedAt,
  }));
  const draftDeletionRows = data.draftDeletions.map((record) => ({
    id: mapped.draftDeletions.get(record.id)!,
    projectId: options.projectId,
    releaseIconId: resolveDeletionReleaseIconId(record.releaseIconId),
    slug: record.slug,
    displayName: record.displayName,
    unicode: record.unicode,
    mode: record.mode,
    lastSvg: record.lastSvg,
    deletedBy: options.resolveLocalUserId(record.deletedBy),
    deletedByName: record.deletedByName,
    deletedAt: record.deletedAt,
  }));
  const releaseRows = data.releases.map((release) => {
    const newId = mapped.releases.get(release.id)!;
    return {
      id: newId,
      projectId: options.projectId,
      version: release.version,
      seqNo: release.seqNo,
      notes: release.notes,
      publisherId: options.resolveLocalUserId(release.publisherId),
      publisherName: release.publisherName,
      publishedAt: release.publishedAt,
      fontConfigJson: JSON.stringify(release.fontConfig),
      fontFormatsJson: JSON.stringify(release.fontFormats),
      iconCount: release.iconCount,
      fontIconCount: release.fontIconCount,
      svgOnlyCount: release.svgOnlyCount,
      changesJson: JSON.stringify(release.changes),
      breakingChangesJson: JSON.stringify(release.breakingChanges),
      zipRelPath: `releases/${options.projectId}/${newId}.zip`,
      zipSha256: release.zipSha256,
      zipSize: release.zipSize,
    };
  });
  const releaseIconRows = data.releaseIcons.map((icon) => ({
    id: mapped.releaseIcons.get(icon.id)!,
    releaseId: mapped.releases.get(icon.releaseId)!,
    projectId: options.projectId,
    draftIconId: resolveDraftIconId(icon.draftIconId),
    slug: icon.slug,
    displayName: icon.displayName,
    keywordsJson: JSON.stringify(icon.keywords),
    groupName: icon.groupName,
    mode: icon.mode,
    unicode: icon.unicode,
    isMulticolor: icon.isMulticolor,
    originalSvg: icon.originalSvg,
    monochromeSvg: icon.monochromeSvg,
    transformJson: JSON.stringify(icon.transform),
    sourceMetaJson: JSON.stringify(icon.sourceMeta),
    lastModifiedByName: icon.lastModifiedByName,
    lastModifiedAt: icon.lastModifiedAt,
  }));
  const latestReleaseId = data.project.latestReleaseId
    ? (mapped.releases.get(data.project.latestReleaseId) ?? null)
    : null;
  return {
    groupRows,
    iconRows,
    unicodeRows,
    slugHistoryRows,
    draftDeletionRows,
    releaseRows,
    releaseIconRows,
    releaseIdMap: mapped.releases,
    latestReleaseId,
  };
}

function insertChildRows(orm: OrmDatabase, rows: ReplacementRows): void {
  for (const row of rows.groupRows) {
    orm.insert(projectGroups).values(row).run();
  }
  for (const row of rows.iconRows) {
    orm.insert(projectIcons).values(row).run();
  }
  for (const row of rows.slugHistoryRows) {
    orm.insert(projectSlugHistory).values(row).run();
  }
  for (const row of rows.draftDeletionRows) {
    orm.insert(projectDraftDeletions).values(row).run();
  }
  for (const row of rows.releaseRows) {
    orm.insert(releases).values(row).run();
  }
  for (const row of rows.releaseIconRows) {
    orm.insert(releaseIcons).values(row).run();
  }
  for (const row of rows.unicodeRows) {
    orm.insert(projectUnicodes).values(row).onConflictDoNothing().run();
  }
}

function requireReleaseFiles(
  data: BackupProjectData,
  releaseFiles: Map<string, Buffer>,
  releaseIdMap: Map<string, string>,
): Array<{ newId: string; buffer: Buffer }> {
  const entries: Array<{ newId: string; buffer: Buffer }> = [];
  for (const release of data.releases) {
    const newId = releaseIdMap.get(release.id);
    const buffer = releaseFiles.get(release.id);
    if (!newId || !buffer) {
      throw new AppError(
        400,
        BACKUP_ERROR_CODES.BACKUP_CORRUPTED,
        '备份中的历史版本资源包不完整',
      );
    }
    entries.push({ newId, buffer });
  }
  return entries;
}

function writeNewProjectReleaseFiles(
  paths: DataPaths,
  projectId: string,
  data: BackupProjectData,
  releaseIdMap: Map<string, string>,
  releaseFiles: Map<string, Buffer>,
): string {
  const targetDir = path.join(paths.releasesDir, projectId);
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    for (const entry of requireReleaseFiles(data, releaseFiles, releaseIdMap)) {
      writeFileAtomic(paths, path.join(targetDir, `${entry.newId}.zip`), entry.buffer);
    }
  } catch (error) {
    fs.rmSync(targetDir, { recursive: true, force: true });
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      500,
      BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED,
      '写入历史版本资源包失败，导入已中止',
    );
  }
  return targetDir;
}

function writeStagingReleaseFiles(
  paths: DataPaths,
  targetId: string,
  data: BackupProjectData,
  releaseIdMap: Map<string, string>,
  releaseFiles: Map<string, Buffer>,
  now: number,
): string {
  const releasesRoot = path.resolve(paths.releasesDir);
  fs.mkdirSync(releasesRoot, { recursive: true });
  const stagingDir = path.join(releasesRoot, `.staging-${targetId}-${createUlid(now)}`);
  try {
    fs.mkdirSync(stagingDir, { recursive: true });
    for (const entry of requireReleaseFiles(data, releaseFiles, releaseIdMap)) {
      writeFileAtomic(paths, path.join(stagingDir, `${entry.newId}.zip`), entry.buffer);
    }
  } catch (error) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      500,
      BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED,
      '写入历史版本资源包失败，覆盖恢复已中止',
    );
  }
  return stagingDir;
}

function assertOverwriteBaseline(
  project: ProjectRow,
  expectedDraftRevision?: number,
  expectedReleaseCount?: number,
): void {
  if (project.isPublishing) {
    throw new AppError(409, ERROR_CODES.PROJECT_PUBLISHING, '项目正在发布中，暂不能覆盖恢复');
  }
  if (
    (expectedDraftRevision !== undefined && project.draftRevision !== expectedDraftRevision) ||
    (expectedReleaseCount !== undefined && project.releaseCount !== expectedReleaseCount)
  ) {
    throw new AppError(
      409,
      BACKUP_ERROR_CODES.BACKUP_STALE_TARGET,
      '目标项目在确认期间已发生变化，请重新核对后再覆盖',
      {
        currentDraftRevision: project.draftRevision,
        currentReleaseCount: project.releaseCount,
        expectedDraftRevision: expectedDraftRevision ?? null,
        expectedReleaseCount: expectedReleaseCount ?? null,
      },
    );
  }
}

export function createBackupsService(deps: BackupsServiceDeps): BackupsService {
  const { sqlite, orm, paths } = deps;

  function importAsNew(
    actor: AuthUser,
    buffer: Buffer,
    input: BackupImportInput,
  ): BackupImportResult {
    let creatorId = actor.id;
    let creatorName = actor.displayName;
    if (input.creatorId) {
      if (actor.role !== 'admin') {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, '仅管理员可指定其他成员为项目创建者');
      }
      const targetUser = orm.select().from(users).where(eq(users.id, input.creatorId)).get();
      if (!targetUser || !targetUser.isActive) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          '指定的创建者不存在或已停用',
          [{ path: 'creatorId', message: '请选择目标平台中已启用的成员' }],
        );
      }
      creatorId = targetUser.id;
      creatorName = targetUser.displayName;
    }
    const parsed = parseBackupArchive(buffer, paths);
    const data = parsed.projectData;
    const now = Date.now();
    const projectId = createUniqueProjectId(orm, paths, now);
    const slug = deriveUniqueSlug(orm, data.project.slug, now);
    const rows = buildReplacementRows(sqlite, data, {
      projectId,
      preserveIds: false,
      now,
      resolveLocalUserId: createLocalUserResolver(sqlite, 'clear'),
    });
    const projectRow: typeof projects.$inferInsert = {
      id: projectId,
      name: input.name ?? data.project.name,
      slug,
      description: data.project.description,
      creatorId,
      creatorName,
      status: data.project.status,
      isPublishing: false,
      draftRevision: data.project.draftRevision,
      fontConfigJson: JSON.stringify(data.project.fontConfig),
      fontConfigUpdatedBy: null,
      fontConfigUpdatedByName: data.project.fontConfigUpdatedByName,
      fontConfigUpdatedAt: data.project.fontConfigUpdatedAt,
      latestReleaseId: rows.latestReleaseId,
      releaseCount: data.releases.length,
      createdAt: data.project.createdAt,
      updatedAt: data.project.updatedAt,
    };
    const targetDir = writeNewProjectReleaseFiles(
      paths,
      projectId,
      data,
      rows.releaseIdMap,
      parsed.releaseFiles,
    );
    try {
      withImmediateTransaction(sqlite, () => {
        orm.insert(projects).values(projectRow).run();
        insertChildRows(orm, rows);
      });
    } catch (error) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED,
        '导入项目失败，操作已回滚',
      );
    }
    const inserted = requireProjectRow(orm, projectId);
    return {
      mode: 'new',
      project: buildProjectSummary(orm, inserted),
      backup: {
        exportedAt: parsed.manifest.exportedAt,
        sourceAppVersion: parsed.manifest.sourceAppVersion,
        project: { ...parsed.manifest.project },
      },
      autoBackupId: null,
      restoredFromAutoBackupId: null,
    };
  }

  function overwriteWithParsedBackup(
    actor: AuthUser,
    parsed: ParsedBackup,
    targetId: string,
    options: {
      expectedDraftRevision?: number;
      expectedReleaseCount?: number;
      reason: 'overwrite' | 'restore';
      sourceAutoBackupId: string | null;
    },
  ): BackupImportResult {
    if (actor.role !== 'admin') {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, '仅管理员可覆盖已有项目');
    }
    const now = Date.now();
    const targetBefore = requireProjectRow(orm, targetId);
    assertOverwriteBaseline(
      targetBefore,
      options.expectedDraftRevision,
      options.expectedReleaseCount,
    );
    let autoEntry: AutoBackupEntry;
    try {
      const built = buildProjectBackupArchive(orm, paths, targetId, now);
      autoEntry = saveProjectAutoBackup(paths, {
        project: {
          id: targetBefore.id,
          name: targetBefore.name,
          slug: targetBefore.slug,
        },
        buffer: built.buffer,
        sha256: built.sha256,
        reason: options.reason,
        actor,
        exportedAt: built.manifest.exportedAt,
        sourceAppVersion: built.manifest.sourceAppVersion,
        now,
      });
    } catch (error) {
      const detail = error instanceof AppError ? error.message : '写入自动备份失败';
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.AUTO_BACKUP_FAILED,
        `自动备份失败，已中止操作：${detail}`,
      );
    }
    const data = parsed.projectData;
    const resolveUserId = createLocalUserResolver(sqlite, 'keep-existing');
    const rows = buildReplacementRows(sqlite, data, {
      projectId: targetId,
      preserveIds: true,
      now,
      resolveLocalUserId: resolveUserId,
    });
    const stagingDir = writeStagingReleaseFiles(
      paths,
      targetId,
      data,
      rows.releaseIdMap,
      parsed.releaseFiles,
      now,
    );
    const targetDir = path.join(paths.releasesDir, targetId);
    const prevDir = path.join(paths.releasesDir, `.prev-${targetId}-${createUlid(now)}`);
    const swapState = { swapped: false, hadTargetDir: false };
    const projectUpdate = {
      name: data.project.name,
      slug: data.project.slug,
      description: data.project.description,
      creatorId: resolveUserId(data.project.creatorId),
      creatorName: data.project.creatorName,
      status: data.project.status,
      isPublishing: false,
      draftRevision: data.project.draftRevision,
      fontConfigJson: JSON.stringify(data.project.fontConfig),
      fontConfigUpdatedBy: resolveUserId(data.project.fontConfigUpdatedBy),
      fontConfigUpdatedByName: data.project.fontConfigUpdatedByName,
      fontConfigUpdatedAt: data.project.fontConfigUpdatedAt,
      latestReleaseId: rows.latestReleaseId,
      releaseCount: data.releases.length,
      createdAt: data.project.createdAt,
      updatedAt: data.project.updatedAt,
    };
    try {
      withImmediateTransaction(sqlite, () => {
        const current = requireProjectRow(orm, targetId);
        assertOverwriteBaseline(
          current,
          options.expectedDraftRevision,
          options.expectedReleaseCount,
        );
        orm
          .update(projectUnicodes)
          .set({ iconId: null })
          .where(eq(projectUnicodes.projectId, targetId))
          .run();
        orm
          .delete(projectDraftDeletions)
          .where(eq(projectDraftDeletions.projectId, targetId))
          .run();
        orm.delete(releaseIcons).where(eq(releaseIcons.projectId, targetId)).run();
        orm.delete(releases).where(eq(releases.projectId, targetId)).run();
        orm.delete(projectIcons).where(eq(projectIcons.projectId, targetId)).run();
        orm.delete(projectGroups).where(eq(projectGroups.projectId, targetId)).run();
        orm
          .delete(projectSlugHistory)
          .where(eq(projectSlugHistory.projectId, targetId))
          .run();
        orm.update(projects).set(projectUpdate).where(eq(projects.id, targetId)).run();
        insertChildRows(orm, rows);
        const hadTargetDir = fs.existsSync(targetDir);
        if (hadTargetDir) {
          fs.renameSync(targetDir, prevDir);
        }
        try {
          fs.renameSync(stagingDir, targetDir);
        } catch (error) {
          if (hadTargetDir) {
            try {
              fs.renameSync(prevDir, targetDir);
            } catch {
              void 0;
            }
          }
          throw error;
        }
        swapState.hadTargetDir = hadTargetDir;
        swapState.swapped = true;
      });
    } catch (error) {
      if (swapState.swapped) {
        try {
          fs.rmSync(targetDir, { recursive: true, force: true });
          if (swapState.hadTargetDir) {
            fs.renameSync(prevDir, targetDir);
          }
        } catch {
          void 0;
        }
      }
      fs.rmSync(stagingDir, { recursive: true, force: true });
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED,
        '覆盖恢复失败，项目保持原状',
      );
    }
    if (swapState.hadTargetDir) {
      try {
        fs.rmSync(prevDir, { recursive: true, force: true });
      } catch {
        void 0;
      }
    }
    if (options.sourceAutoBackupId) {
      try {
        const source = readAutoBackupIndex(paths).entries.find(
          (entry) => entry.id === options.sourceAutoBackupId,
        );
        if (source) {
          updateAutoBackupEntry(
            paths,
            source.id,
            {
              lastRestoredAt: now,
              restoreCount: (source.restoreCount ?? 0) + 1,
            },
            now,
          );
        }
      } catch {
        void 0;
      }
    }
    const updated = requireProjectRow(orm, targetId);
    return {
      mode: 'overwrite',
      project: buildProjectSummary(orm, updated),
      backup: {
        exportedAt: parsed.manifest.exportedAt,
        sourceAppVersion: parsed.manifest.sourceAppVersion,
        project: { ...parsed.manifest.project },
      },
      autoBackupId: autoEntry.id,
      restoredFromAutoBackupId: options.sourceAutoBackupId,
    };
  }

  return {
    exportProjectBackup(projectId, actor) {
      const project = requireProjectRow(orm, projectId);
      if (actor.role !== 'admin' && project.creatorId !== actor.id) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          '仅项目创建者或管理员可导出项目备份',
        );
      }
      const built = buildProjectBackupArchive(orm, paths, projectId, Date.now());
      const safeSlug = project.slug.replace(/[^a-z0-9-]/gi, '-') || 'project';
      return {
        filename: `${safeSlug}-backup.rinova-project.zip`,
        data: built.buffer,
        sha256: built.sha256,
      };
    },

    analyzeBackup(buffer) {
      const parsed = parseBackupArchive(buffer, paths);
      const data = parsed.projectData;
      const conflicts = loadConflictProjects(orm, data.project.name, data.project.slug);
      return {
        backupMeta: {
          exportedAt: parsed.manifest.exportedAt,
          sourceAppVersion: parsed.manifest.sourceAppVersion,
          format: BACKUP_FORMAT,
          schemaVersion: BACKUP_SCHEMA_VERSION,
        },
        project: {
          id: data.project.id,
          name: data.project.name,
          slug: data.project.slug,
          creatorName: data.project.creatorName,
          iconCount: data.icons.length,
          releaseCount: data.releases.length,
          status: data.project.status,
        },
        counts: {
          icons: data.icons.length,
          releases: data.releases.length,
          groups: data.groups.length,
          unicodes: data.unicodes.length,
          slugHistory: data.slugHistory.length,
          draftDeletions: data.draftDeletions.length,
        },
        conflicts,
      };
    },

    importBackup(actor, buffer, input) {
      if (input.mode === 'new') {
        return importAsNew(actor, buffer, input);
      }
      if (actor.role !== 'admin') {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, '仅管理员可覆盖已有项目');
      }
      if (!input.projectId) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请选择要覆盖的目标项目', [
          { path: 'projectId', message: '缺少目标项目' },
        ]);
      }
      if (
        input.expectedDraftRevision === undefined ||
        input.expectedReleaseCount === undefined
      ) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '缺少覆盖预检信息', [
          { path: 'expectedDraftRevision', message: '需要提供预检时的草稿修订号与版本数' },
        ]);
      }
      const target = requireProjectRow(orm, input.projectId);
      assertOverwriteBaseline(
        target,
        input.expectedDraftRevision,
        input.expectedReleaseCount,
      );
      const parsed = parseBackupArchive(buffer, paths);
      return overwriteWithParsedBackup(actor, parsed, input.projectId, {
        expectedDraftRevision: input.expectedDraftRevision,
        expectedReleaseCount: input.expectedReleaseCount,
        reason: 'overwrite',
        sourceAutoBackupId: null,
      });
    },

    listAutoBackups(filter) {
      return { autoBackups: listAutoBackupEntries(paths, filter) };
    },

    getAutoBackupEntry(entryId) {
      return readAutoBackupIndex(paths).entries.find((item) => item.id === entryId) ?? null;
    },

    restoreAutoBackup(entryId, actor) {
      if (actor.role !== 'admin') {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, '仅管理员可从自动备份恢复项目');
      }
      const entry = readAutoBackupIndex(paths).entries.find((item) => item.id === entryId);
      if (!entry) {
        throw new AppError(
          404,
          BACKUP_ERROR_CODES.AUTO_BACKUP_NOT_FOUND,
          '自动备份不存在',
        );
      }
      if (entry.kind !== 'project' || !entry.projectId) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          '该自动备份不是单项目备份，无法按单项目恢复',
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
        throw new AppError(
          400,
          BACKUP_ERROR_CODES.BACKUP_CORRUPTED,
          '自动备份文件校验失败，可能已损坏',
        );
      }
      const parsed = parseBackupArchive(buffer, paths);
      const target = orm
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, entry.projectId))
        .get();
      if (!target) {
        throw new AppError(404, ERROR_CODES.PROJECT_NOT_FOUND, '自动备份对应的项目不存在');
      }
      return overwriteWithParsedBackup(actor, parsed, entry.projectId, {
        reason: 'restore',
        sourceAutoBackupId: entry.id,
      });
    },
  };
}
