import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_VERSION,
  DEFAULT_TRANSFORM,
  iconTransformSchema,
  type FontConfig,
  type FontFormat,
  type IconSourceMeta,
  type IconTransform,
} from '@rinova/shared';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import type { DataPaths } from '../../storage/paths.js';
import { BACKUP_ERROR_CODES } from './codes.js';

export const BACKUP_FORMAT = 'rinova-project-backup';
export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_SOURCE_APP_VERSION = APP_VERSION;
export const BACKUP_MANIFEST_FILENAME = 'backup-manifest.json';
export const BACKUP_PROJECT_FILENAME = 'project.json';

export const BACKUP_MAX_ENTRIES = 5000;
export const BACKUP_MAX_ENTRY_BYTES = 256 * 1024 * 1024;
export const BACKUP_MAX_TOTAL_BYTES = 512 * 1024 * 1024;
export const BACKUP_MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
export const BACKUP_MAX_PROJECT_JSON_BYTES = 128 * 1024 * 1024;

const UNICODE_MIN = 0xe001;
const UNICODE_MAX = 0xf8ff;
const MAX_UNICODES = UNICODE_MAX - UNICODE_MIN + 1;
const MAX_SVG_LENGTH = 4_000_000;

export interface BackupManifestFile {
  path: string;
  sha256: string;
  size: number;
}

export interface BackupManifestProject {
  id: string;
  name: string;
  slug: string;
  creatorName: string;
  iconCount: number;
  releaseCount: number;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: number;
  sourceAppVersion: string;
  project: BackupManifestProject;
  files: BackupManifestFile[];
}

const safeIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const iconSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
const projectSlugSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const fontFormatSchema = z.enum(['woff2', 'woff', 'ttf']);
const fontConfigSchema = z.object({
  fontName: z.string().min(1).max(80),
  baseClass: z.string().min(1).max(64),
  prefix: z.string().min(1).max(64),
  fontDir: z.string().max(200),
  fileName: z.string().min(1).max(80),
  formats: z.array(fontFormatSchema).max(3),
});
const sourceMetaSchema = z.object({
  kind: z.enum(['local_file', 'paste', 'iconify', 'custom_url', 'local_json', 'local_zip', 'ai']),
  sourceName: z.string().max(500),
  collectionName: z.string().max(500).optional(),
  originalId: z.string().max(500).optional(),
  author: z.string().max(500).optional(),
  license: z.string().max(500),
  licenseUrl: z.string().max(2000).optional(),
  sourceUrl: z.string().max(2000).optional(),
});
const nullableStringSchema = (max: number) => z.string().max(max).nullable();
const nullableUnicodeSchema = z
  .number()
  .int()
  .min(UNICODE_MIN)
  .max(UNICODE_MAX)
  .nullable();

const projectSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(60),
  slug: projectSlugSchema,
  description: z.string().max(300),
  creatorId: safeIdSchema.nullable(),
  creatorName: z.string().max(200),
  status: z.enum(['active', 'archived']),
  draftRevision: z.number().int().min(0),
  fontConfig: fontConfigSchema,
  fontConfigUpdatedBy: safeIdSchema.nullable(),
  fontConfigUpdatedByName: nullableStringSchema(200),
  fontConfigUpdatedAt: z.number().int().nullable(),
  latestReleaseId: safeIdSchema.nullable(),
  releaseCount: z.number().int().min(0),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

const groupSchema = z.object({
  id: safeIdSchema,
  name: z.string().min(1).max(100),
  sortOrder: z.number().int(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

const iconSchema = z.object({
  id: safeIdSchema,
  groupId: safeIdSchema.nullable(),
  slug: iconSlugSchema,
  displayName: z.string().max(200),
  keywords: z.array(z.string().min(1).max(100)).max(20),
  mode: z.enum(['font', 'svg-only']),
  unicode: nullableUnicodeSchema,
  isMulticolor: z.boolean(),
  monochromeStale: z.boolean(),
  originalSvg: z.string().min(1).max(MAX_SVG_LENGTH),
  monochromeSvg: z.string().max(MAX_SVG_LENGTH).nullable(),
  graphicHash: z.string().min(1).max(200),
  transform: iconTransformSchema,
  sourceMeta: sourceMetaSchema,
  version: z.number().int().min(1),
  updatedBy: safeIdSchema.nullable(),
  updatedByName: nullableStringSchema(200),
  updatedAt: z.number().int(),
  createdAt: z.number().int(),
});

const unicodeSchema = z.object({
  codepoint: z.number().int().min(UNICODE_MIN).max(UNICODE_MAX),
  iconId: safeIdSchema.nullable(),
  firstSlug: z.string().min(1).max(64),
  allocatedAt: z.number().int(),
});

const slugHistorySchema = z.object({
  id: safeIdSchema,
  slug: z.string().min(1).max(64),
  lastUnicode: nullableUnicodeSchema,
  lastMode: z.enum(['font', 'svg-only']),
  lastSvg: z.string().max(MAX_SVG_LENGTH),
  fate: z.enum(['deleted', 'renamed']),
  renamedToSlug: z.string().max(64).nullable(),
  recordedByName: z.string().max(200),
  recordedAt: z.number().int(),
});

const draftDeletionSchema = z.object({
  id: safeIdSchema,
  releaseIconId: z.string().min(1).max(64),
  slug: z.string().min(1).max(64),
  displayName: z.string().max(200),
  unicode: nullableUnicodeSchema,
  mode: z.enum(['font', 'svg-only']),
  lastSvg: z.string().max(MAX_SVG_LENGTH),
  deletedBy: safeIdSchema.nullable(),
  deletedByName: z.string().max(200),
  deletedAt: z.number().int(),
});

const releaseSchema = z.object({
  id: safeIdSchema,
  version: z.string().min(1).max(64),
  seqNo: z.number().int().min(1),
  notes: z.string().max(1000),
  publisherId: safeIdSchema.nullable(),
  publisherName: z.string().max(200),
  publishedAt: z.number().int(),
  fontConfig: fontConfigSchema,
  fontFormats: z.array(fontFormatSchema).max(3),
  iconCount: z.number().int().min(0),
  fontIconCount: z.number().int().min(0),
  svgOnlyCount: z.number().int().min(0),
  changes: z.array(z.unknown()).max(200_000),
  breakingChanges: z.array(z.unknown()).max(200_000),
  zipSha256: z.string().regex(/^[0-9a-f]{64}$/),
  zipSize: z.number().int().min(0),
});

const releaseIconSchema = z.object({
  id: safeIdSchema,
  releaseId: safeIdSchema,
  draftIconId: z.string().min(1).max(64),
  slug: iconSlugSchema,
  displayName: z.string().max(200),
  keywords: z.array(z.string().min(1).max(100)).max(20),
  groupName: z.string().max(100).nullable(),
  mode: z.enum(['font', 'svg-only']),
  unicode: nullableUnicodeSchema,
  isMulticolor: z.boolean(),
  originalSvg: z.string().min(1).max(MAX_SVG_LENGTH),
  monochromeSvg: z.string().max(MAX_SVG_LENGTH).nullable(),
  transform: iconTransformSchema,
  sourceMeta: sourceMetaSchema,
  lastModifiedByName: nullableStringSchema(200),
  lastModifiedAt: z.number().int(),
});

export const backupProjectDataSchema = z.object({
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  project: projectSchema,
  groups: z.array(groupSchema).max(5000),
  icons: z.array(iconSchema).max(50_000),
  unicodes: z.array(unicodeSchema).max(MAX_UNICODES),
  slugHistory: z.array(slugHistorySchema).max(100_000),
  draftDeletions: z.array(draftDeletionSchema).max(100_000),
  releases: z.array(releaseSchema).max(2000),
  releaseIcons: z.array(releaseIconSchema).max(200_000),
});

export type BackupProjectData = z.infer<typeof backupProjectDataSchema>;
export type BackupProjectInfo = BackupProjectData['project'];
export type BackupGroup = BackupProjectData['groups'][number];
export type BackupIcon = BackupProjectData['icons'][number];
export type BackupUnicode = BackupProjectData['unicodes'][number];
export type BackupSlugHistory = BackupProjectData['slugHistory'][number];
export type BackupDraftDeletion = BackupProjectData['draftDeletions'][number];
export type BackupRelease = BackupProjectData['releases'][number];
export type BackupReleaseIcon = BackupProjectData['releaseIcons'][number];

const manifestSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  exportedAt: z.number().int().min(0),
  sourceAppVersion: z.string().min(1).max(50),
  project: z.object({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(60),
    slug: projectSlugSchema,
    creatorName: z.string().max(200),
    iconCount: z.number().int().min(0),
    releaseCount: z.number().int().min(0),
  }),
  files: z.array(
    z.object({
      path: z.string().min(1).max(200),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      size: z.number().int().min(0),
    }),
  ),
});

export interface ParsedBackup {
  manifest: BackupManifest;
  projectData: BackupProjectData;
  releaseFiles: Map<string, Buffer>;
}

export interface BuiltBackupArchive {
  buffer: Buffer;
  sha256: string;
  manifest: BackupManifest;
  projectData: BackupProjectData;
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function corrupted(message: string, details?: unknown): AppError {
  return new AppError(400, BACKUP_ERROR_CODES.BACKUP_CORRUPTED, message, details);
}

function formatZodIssues(issues: z.ZodIssue[]): Array<{ path: string; message: string }> {
  return issues.slice(0, 30).map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnsafeEntryName(name: string): boolean {
  if (!name || name.includes('\0')) {
    return true;
  }
  if (name.startsWith('/') || name.startsWith('\\') || name.includes('\\')) {
    return true;
  }
  if (/^[A-Za-z]:/.test(name)) {
    return true;
  }
  const segments = name.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      return true;
    }
  }
  return false;
}

function isValidManifestFilePath(filePath: string): boolean {
  if (filePath === BACKUP_PROJECT_FILENAME) {
    return true;
  }
  if (!filePath.startsWith('releases/') || !filePath.endsWith('.zip')) {
    return false;
  }
  const releaseId = filePath.slice('releases/'.length, -'.zip'.length);
  return safeIdSchema.safeParse(releaseId).success && !releaseId.includes('/');
}

function parseManifestBytes(raw: Uint8Array): BackupManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(raw));
  } catch {
    throw corrupted('备份清单不是有效的 JSON');
  }
  if (!isRecord(parsed)) {
    throw corrupted('备份清单格式不正确');
  }
  if (parsed.format !== BACKUP_FORMAT) {
    if (parsed.format === 'rinova-site-backup') {
      throw new AppError(
        400,
        BACKUP_ERROR_CODES.INVALID_BACKUP_FORMAT,
        '这是整站备份包，不能作为单项目备份导入',
      );
    }
    throw new AppError(
      400,
      BACKUP_ERROR_CODES.INVALID_BACKUP_FORMAT,
      '文件用途不符：请上传 Rinova 单项目备份包（.rinova-project.zip）',
    );
  }
  const version = parsed.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw corrupted('备份清单缺少有效的格式版本');
  }
  if (version !== BACKUP_SCHEMA_VERSION) {
    throw new AppError(
      400,
      BACKUP_ERROR_CODES.BACKUP_UNSUPPORTED_SCHEMA,
      `不支持的备份格式版本：${version}`,
      { schemaVersion: version, supported: [BACKUP_SCHEMA_VERSION] },
    );
  }
  const result = manifestSchema.safeParse(parsed);
  if (!result.success) {
    throw corrupted('备份清单字段不完整', formatZodIssues(result.error.issues));
  }
  const manifest = result.data;
  const seenPaths = new Set<string>();
  for (const file of manifest.files) {
    if (!isValidManifestFilePath(file.path)) {
      throw corrupted(`备份清单包含非法文件路径：${file.path}`);
    }
    if (seenPaths.has(file.path)) {
      throw corrupted(`备份清单包含重复文件：${file.path}`);
    }
    seenPaths.add(file.path);
  }
  if (!seenPaths.has(BACKUP_PROJECT_FILENAME)) {
    throw corrupted('备份缺少 project.json');
  }
  return manifest as BackupManifest;
}

function validateProjectDataIntegrity(data: BackupProjectData): void {
  const issues: string[] = [];
  const groupIds = new Set<string>();
  const groupNames = new Set<string>();
  for (const group of data.groups) {
    if (groupIds.has(group.id)) {
      issues.push(`分组 ID 重复：${group.id}`);
    }
    if (groupNames.has(group.name)) {
      issues.push(`分组名称重复：${group.name}`);
    }
    groupIds.add(group.id);
    groupNames.add(group.name);
  }
  const iconIds = new Set<string>();
  const iconSlugs = new Set<string>();
  for (const icon of data.icons) {
    if (iconIds.has(icon.id)) {
      issues.push(`图标 ID 重复：${icon.id}`);
    }
    if (iconSlugs.has(icon.slug)) {
      issues.push(`图标标识重复：${icon.slug}`);
    }
    if (icon.groupId !== null && !groupIds.has(icon.groupId)) {
      issues.push(`图标 ${icon.slug} 引用了不存在的分组`);
    }
    iconIds.add(icon.id);
    iconSlugs.add(icon.slug);
  }
  const codepoints = new Set<number>();
  for (const record of data.unicodes) {
    if (codepoints.has(record.codepoint)) {
      issues.push(`Unicode 记录重复：${record.codepoint}`);
    }
    if (record.iconId !== null && !iconIds.has(record.iconId)) {
      issues.push(`Unicode 记录引用了不存在的图标：${record.codepoint}`);
    }
    codepoints.add(record.codepoint);
  }
  const historyIds = new Set<string>();
  for (const record of data.slugHistory) {
    if (historyIds.has(record.id)) {
      issues.push(`历史标识记录 ID 重复：${record.id}`);
    }
    historyIds.add(record.id);
  }
  const deletionIds = new Set<string>();
  for (const record of data.draftDeletions) {
    if (deletionIds.has(record.id)) {
      issues.push(`草稿删除记录 ID 重复：${record.id}`);
    }
    deletionIds.add(record.id);
  }
  const releaseIds = new Set<string>();
  const versions = new Set<string>();
  const seqNos = new Set<number>();
  for (const release of data.releases) {
    if (releaseIds.has(release.id)) {
      issues.push(`版本 ID 重复：${release.id}`);
    }
    if (versions.has(release.version)) {
      issues.push(`版本号重复：${release.version}`);
    }
    if (seqNos.has(release.seqNo)) {
      issues.push(`版本序号重复：${release.seqNo}`);
    }
    if (release.fontIconCount + release.svgOnlyCount !== release.iconCount) {
      issues.push(`版本 ${release.version} 的图标计数不一致`);
    }
    releaseIds.add(release.id);
    versions.add(release.version);
    seqNos.add(release.seqNo);
  }
  if (data.project.releaseCount !== data.releases.length) {
    issues.push('项目版本数量与版本列表不一致');
  }
  if (data.project.latestReleaseId !== null && !releaseIds.has(data.project.latestReleaseId)) {
    issues.push('项目最新版本引用了不存在的版本');
  }
  const releaseIconIds = new Set<string>();
  const iconsByRelease = new Map<string, BackupProjectData['releaseIcons']>();
  const slugsByRelease = new Map<string, Set<string>>();
  for (const icon of data.releaseIcons) {
    if (releaseIconIds.has(icon.id)) {
      issues.push(`版本图标 ID 重复：${icon.id}`);
    }
    releaseIconIds.add(icon.id);
    if (!releaseIds.has(icon.releaseId)) {
      issues.push(`版本图标 ${icon.slug} 引用了不存在的版本`);
      continue;
    }
    const list = iconsByRelease.get(icon.releaseId) ?? [];
    list.push(icon);
    iconsByRelease.set(icon.releaseId, list);
    const slugs = slugsByRelease.get(icon.releaseId) ?? new Set<string>();
    if (slugs.has(icon.slug)) {
      issues.push(`版本图标标识重复：${icon.releaseId}/${icon.slug}`);
    }
    slugs.add(icon.slug);
    slugsByRelease.set(icon.releaseId, slugs);
  }
  for (const release of data.releases) {
    const icons = iconsByRelease.get(release.id) ?? [];
    const fontCount = icons.filter((icon) => icon.mode === 'font').length;
    if (icons.length !== release.iconCount) {
      issues.push(`版本 ${release.version} 的图标明细数量与记录不一致`);
    }
    if (fontCount !== release.fontIconCount || icons.length - fontCount !== release.svgOnlyCount) {
      issues.push(`版本 ${release.version} 的字体图标计数不一致`);
    }
  }
  if (issues.length > 0) {
    throw corrupted('备份中的项目数据不完整或相互矛盾', issues.slice(0, 30));
  }
}

function validateManifestConsistency(
  manifest: BackupManifest,
  data: BackupProjectData,
): void {
  const project = data.project;
  if (
    manifest.project.id !== project.id ||
    manifest.project.name !== project.name ||
    manifest.project.slug !== project.slug ||
    manifest.project.creatorName !== project.creatorName
  ) {
    throw corrupted('备份清单中的项目信息与 project.json 不一致');
  }
  if (
    manifest.project.iconCount !== data.icons.length ||
    manifest.project.releaseCount !== data.releases.length
  ) {
    throw corrupted('备份清单中的图标或版本数量与 project.json 不一致');
  }
  const manifestPaths = new Set(manifest.files.map((file) => file.path));
  const expectedReleasePaths = new Set(
    data.releases.map((release) => `releases/${release.id}.zip`),
  );
  manifestPaths.delete(BACKUP_PROJECT_FILENAME);
  for (const filePath of expectedReleasePaths) {
    if (!manifestPaths.has(filePath)) {
      throw corrupted(`备份缺少历史版本资源包：${filePath}`);
    }
  }
  for (const filePath of manifestPaths) {
    if (!expectedReleasePaths.has(filePath)) {
      throw corrupted(`备份清单包含多余的资源包：${filePath}`);
    }
  }
}

function inspectArchiveEntries(
  bytes: Uint8Array,
): { infos: Map<string, { compressedSize: number; originalSize: number }>; manifestBytes: Uint8Array | null } {
  const infos = new Map<string, { compressedSize: number; originalSize: number }>();
  let violation: AppError | null = null;
  let entryCount = 0;
  let totalOriginalSize = 0;
  let manifestBytes: Uint8Array | null = null;
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, {
      filter: (file) => {
        entryCount += 1;
        if (entryCount > BACKUP_MAX_ENTRIES) {
          violation ??= corrupted('备份包条目数量超过限制');
          return false;
        }
        if (isUnsafeEntryName(file.name)) {
          violation ??= corrupted(`备份包包含非法路径：${file.name}`);
          return false;
        }
        if (infos.has(file.name)) {
          violation ??= corrupted(`备份包包含重复条目：${file.name}`);
          return false;
        }
        if (file.originalSize > BACKUP_MAX_ENTRY_BYTES) {
          violation ??= corrupted('备份包内单个文件体积超过限制');
          return false;
        }
        totalOriginalSize += file.originalSize;
        if (totalOriginalSize > BACKUP_MAX_TOTAL_BYTES) {
          violation ??= corrupted('备份包解压后总体积超过限制');
          return false;
        }
        infos.set(file.name, {
          compressedSize: file.size,
          originalSize: file.originalSize,
        });
        if (file.name === BACKUP_MANIFEST_FILENAME) {
          if (file.originalSize > BACKUP_MAX_MANIFEST_BYTES) {
            violation ??= corrupted('备份清单体积超过限制');
            return false;
          }
          return true;
        }
        return false;
      },
    });
  } catch {
    if (violation) {
      throw violation;
    }
    throw corrupted('备份文件损坏或不是有效的 ZIP 压缩包');
  }
  if (violation) {
    throw violation;
  }
  const manifestValue = extracted[BACKUP_MANIFEST_FILENAME];
  if (manifestValue) {
    manifestBytes = manifestValue;
  }
  return { infos, manifestBytes };
}

function verifyFileEntry(
  manifestFile: BackupManifestFile,
  bytes: Uint8Array,
): void {
  if (bytes.byteLength !== manifestFile.size) {
    throw corrupted(`备份文件大小校验失败：${manifestFile.path}`, {
      path: manifestFile.path,
      expectedSize: manifestFile.size,
      actualSize: bytes.byteLength,
    });
  }
  const actualHash = sha256Hex(bytes);
  if (actualHash !== manifestFile.sha256) {
    throw corrupted(`备份文件 SHA-256 校验失败：${manifestFile.path}`, {
      path: manifestFile.path,
    });
  }
}

export function parseBackupArchive(input: Uint8Array | Buffer, paths: DataPaths): ParsedBackup {
  const bytes = Buffer.isBuffer(input) ? new Uint8Array(input) : input;
  if (bytes.byteLength === 0) {
    throw corrupted('备份文件为空');
  }
  const { infos, manifestBytes } = inspectArchiveEntries(bytes);
  if (!manifestBytes) {
    throw new AppError(
      400,
      BACKUP_ERROR_CODES.INVALID_BACKUP_FORMAT,
      '文件用途不符：请上传 Rinova 单项目备份包（.rinova-project.zip），不能使用业务发布 ZIP',
    );
  }
  const manifest = parseManifestBytes(manifestBytes);
  const expectedPaths = new Set<string>([
    BACKUP_MANIFEST_FILENAME,
    ...manifest.files.map((file) => file.path),
  ]);
  for (const manifestFile of manifest.files) {
    if (!infos.has(manifestFile.path)) {
      throw corrupted(`备份缺少文件：${manifestFile.path}`, { path: manifestFile.path });
    }
  }
  for (const entryName of infos.keys()) {
    if (!expectedPaths.has(entryName)) {
      throw corrupted(`备份包含未登记的文件：${entryName}`, { path: entryName });
    }
  }
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, {
      filter: (file) => expectedPaths.has(file.name),
    });
  } catch {
    throw corrupted('备份文件损坏，无法解压');
  }
  for (const manifestFile of manifest.files) {
    const entryBytes = extracted[manifestFile.path];
    if (!entryBytes) {
      throw corrupted(`备份缺少文件：${manifestFile.path}`, { path: manifestFile.path });
    }
    verifyFileEntry(manifestFile, entryBytes);
  }
  const projectEntry = extracted[BACKUP_PROJECT_FILENAME];
  if (!projectEntry) {
    throw corrupted('备份缺少 project.json');
  }
  if (projectEntry.byteLength > BACKUP_MAX_PROJECT_JSON_BYTES) {
    throw corrupted('备份中的项目数据体积超过限制');
  }

  fs.mkdirSync(paths.tmpDir, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(paths.tmpDir, 'import-'));
  try {
    const tempRoot = path.resolve(tempDir);
    for (const manifestFile of manifest.files) {
      const safePath = path.resolve(tempRoot, manifestFile.path);
      if (!safePath.startsWith(`${tempRoot}${path.sep}`)) {
        throw corrupted(`备份文件路径非法：${manifestFile.path}`);
      }
      const target = path.join(tempDir, manifestFile.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, extracted[manifestFile.path]!);
    }
    const projectJsonBytes = fs.readFileSync(path.join(tempDir, BACKUP_PROJECT_FILENAME));
    const projectManifestFile = manifest.files.find(
      (file) => file.path === BACKUP_PROJECT_FILENAME,
    );
    if (!projectManifestFile) {
      throw corrupted('备份缺少 project.json');
    }
    verifyFileEntry(projectManifestFile, projectJsonBytes);
    let rawProject: unknown;
    try {
      rawProject = JSON.parse(projectJsonBytes.toString('utf8'));
    } catch {
      throw corrupted('备份中的 project.json 不是有效的 JSON');
    }
    const projectResult = backupProjectDataSchema.safeParse(rawProject);
    if (!projectResult.success) {
      throw corrupted('备份中的项目数据格式不完整', formatZodIssues(projectResult.error.issues));
    }
    const projectData = projectResult.data;
    validateProjectDataIntegrity(projectData);
    validateManifestConsistency(manifest, projectData);

    const manifestFileByPath = new Map(
      manifest.files.map((file) => [file.path, file] as const),
    );
    const releaseFiles = new Map<string, Buffer>();
    for (const release of projectData.releases) {
      const relPath = `releases/${release.id}.zip`;
      const manifestFile = manifestFileByPath.get(relPath);
      if (!manifestFile) {
        throw corrupted(`备份缺少历史版本资源包：${relPath}`);
      }
      if (manifestFile.sha256 !== release.zipSha256 || manifestFile.size !== release.zipSize) {
        throw corrupted(`历史版本 ${release.version} 的资源包校验信息不一致`);
      }
      const filePath = path.join(tempDir, relPath);
      const releaseBytes = fs.readFileSync(filePath);
      verifyFileEntry(manifestFile, releaseBytes);
      releaseFiles.set(release.id, releaseBytes);
    }
    return { manifest, projectData, releaseFiles };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export function buildBackupArchive(
  projectData: BackupProjectData,
  releaseFiles: Map<string, Buffer>,
  exportedAt: number,
): BuiltBackupArchive {
  const projectJsonBytes = Buffer.from(strToU8(JSON.stringify(projectData)));
  const files: BackupManifestFile[] = [
    {
      path: BACKUP_PROJECT_FILENAME,
      sha256: sha256Hex(projectJsonBytes),
      size: projectJsonBytes.byteLength,
    },
  ];
  const releaseEntries: Array<{ path: string; data: Buffer }> = [];
  for (const release of projectData.releases) {
    const buffer = releaseFiles.get(release.id);
    if (!buffer) {
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_EXPORT_FAILED,
        `历史版本 ${release.version} 的资源包缺失，无法导出备份`,
      );
    }
    const digest = sha256Hex(buffer);
    if (digest !== release.zipSha256 || buffer.byteLength !== release.zipSize) {
      throw new AppError(
        500,
        BACKUP_ERROR_CODES.BACKUP_EXPORT_FAILED,
        `历史版本 ${release.version} 的资源包校验失败，无法导出备份`,
      );
    }
    const relPath = `releases/${release.id}.zip`;
    files.push({ path: relPath, sha256: digest, size: buffer.byteLength });
    releaseEntries.push({ path: relPath, data: buffer });
  }
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    sourceAppVersion: BACKUP_SOURCE_APP_VERSION,
    project: {
      id: projectData.project.id,
      name: projectData.project.name,
      slug: projectData.project.slug,
      creatorName: projectData.project.creatorName,
      iconCount: projectData.icons.length,
      releaseCount: projectData.releases.length,
    },
    files,
  };
  const manifestBytes = Buffer.from(strToU8(JSON.stringify(manifest)));
  const zippable: Zippable = {
    [BACKUP_MANIFEST_FILENAME]: [new Uint8Array(manifestBytes), { level: 6 }],
    [BACKUP_PROJECT_FILENAME]: [new Uint8Array(projectJsonBytes), { level: 6 }],
  };
  for (const entry of releaseEntries) {
    zippable[entry.path] = [new Uint8Array(entry.data), { level: 0 }];
  }
  const archive = Buffer.from(zipSync(zippable, { level: 6 }));
  return {
    buffer: archive,
    sha256: sha256Hex(archive),
    manifest,
    projectData,
  };
}

export function parseFontConfigJson(json: string): FontConfig {
  const fallback: FontConfig = {
    fontName: 'iconfont',
    baseClass: 'iconfont',
    prefix: 'icon-',
    fontDir: 'fonts/',
    fileName: 'iconfont',
    formats: ['woff2', 'woff', 'ttf'],
  };
  try {
    const parsed = JSON.parse(json) as Partial<FontConfig>;
    if (!parsed || typeof parsed !== 'object') {
      return fallback;
    }
    return {
      ...fallback,
      ...parsed,
      formats: Array.isArray(parsed.formats) ? parsed.formats : fallback.formats,
    };
  } catch {
    return fallback;
  }
}

export function parseIconTransformJson(json: string): IconTransform {
  try {
    const parsed = JSON.parse(json) as Partial<IconTransform>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_TRANSFORM };
    }
    return { ...DEFAULT_TRANSFORM, ...parsed };
  } catch {
    return { ...DEFAULT_TRANSFORM };
  }
}

export function parseIconSourceMetaJson(json: string): IconSourceMeta {
  try {
    const parsed = JSON.parse(json) as IconSourceMeta;
    if (parsed && typeof parsed === 'object' && typeof parsed.kind === 'string') {
      return parsed;
    }
  } catch {
    void 0;
  }
  return { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' };
}

export function parseIconKeywordsJson(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function parseFontFormatsJson(json: string, fallback: FontFormat[]): FontFormat[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (Array.isArray(parsed)) {
      const formats = parsed.filter(
        (item): item is FontFormat => item === 'woff2' || item === 'woff' || item === 'ttf',
      );
      if (formats.length > 0 || parsed.length === 0) {
        return formats;
      }
    }
  } catch {
    void 0;
  }
  return fallback;
}

export function parseJsonArray(json: string): unknown[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
