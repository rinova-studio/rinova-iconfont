import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  APP_VERSION,
  SITE_BACKUP_DB_PATH,
  SITE_BACKUP_FORMAT,
  SITE_BACKUP_MANIFEST_FILENAME,
  SITE_BACKUP_SCHEMA_VERSION,
  type BackupManifestFile,
  type SiteBackupManifest,
  type SiteBackupStats,
} from '@rinova/shared';
import type { SqliteDatabase } from '../../db/client.js';
import { AppError } from '../../errors.js';
import type { DataPaths } from '../../storage/paths.js';
import { BACKUP_ERROR_CODES } from './codes.js';
import { BACKUP_FORMAT, sha256Hex } from './format.js';

export {
  SITE_BACKUP_DB_PATH,
  SITE_BACKUP_FORMAT,
  SITE_BACKUP_MANIFEST_FILENAME,
  SITE_BACKUP_SCHEMA_VERSION,
};

export const SITE_BACKUP_MAX_ENTRIES = 20_000;
export const SITE_BACKUP_MAX_ENTRY_BYTES = 256 * 1024 * 1024;
export const SITE_BACKUP_MAX_TOTAL_BYTES = 512 * 1024 * 1024;
export const SITE_BACKUP_MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
export const SITE_BACKUP_MAX_PATH_BYTES = 512;
const GUNZIP_MAX_OUTPUT_BYTES =
  SITE_BACKUP_MAX_TOTAL_BYTES + SITE_BACKUP_MAX_ENTRIES * 1024 + 2 * 1024 * 1024;
const TAR_BLOCK_SIZE = 512;

export interface BuiltSiteBackup {
  buffer: Buffer;
  sha256: string;
  manifest: SiteBackupManifest;
}

export interface ExtractedSiteBackup {
  stagingDir: string;
  dbFile: string;
  storageDir: string;
  manifest: SiteBackupManifest;
  dbSha256: string;
  dbSize: number;
  storageFiles: number;
  storageBytes: number;
}

export interface SiteArchiveEntryInput {
  path: string;
  data: Uint8Array;
}

function corrupted(message: string, details?: unknown): AppError {
  return new AppError(400, BACKUP_ERROR_CODES.BACKUP_CORRUPTED, message, details);
}

function invalidFormat(message: string): AppError {
  return new AppError(400, BACKUP_ERROR_CODES.INVALID_BACKUP_FORMAT, message);
}

function tooLarge(message: string): AppError {
  return new AppError(413, BACKUP_ERROR_CODES.BACKUP_TOO_LARGE, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSafeSiteArchivePath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0') || entryPath.includes('\\')) {
    return false;
  }
  if (entryPath.startsWith('/') || /^[A-Za-z]:/.test(entryPath)) {
    return false;
  }
  if (Buffer.byteLength(entryPath, 'utf8') > SITE_BACKUP_MAX_PATH_BYTES) {
    return false;
  }
  const segments = entryPath.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      return false;
    }
  }
  return true;
}

function isValidSiteManifestFilePath(filePath: string): boolean {
  if (filePath === SITE_BACKUP_DB_PATH) {
    return true;
  }
  if (!filePath.startsWith('storage/')) {
    return false;
  }
  if (filePath.length === 'storage/'.length) {
    return false;
  }
  return isSafeSiteArchivePath(filePath);
}

function writeOctal(
  header: Buffer,
  offset: number,
  fieldLength: number,
  value: number,
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('无效的归档数值');
  }
  const text = value.toString(8).padStart(fieldLength - 1, '0');
  if (text.length > fieldLength - 1) {
    throw new Error('归档数值超出范围');
  }
  header.write(text, offset, fieldLength - 1, 'ascii');
  header.writeUInt8(0, offset + fieldLength - 1);
}

function buildTarHeader(entryPath: string, size: number, mtimeSec: number): Buffer {
  if (!isSafeSiteArchivePath(entryPath)) {
    throw new Error(`非法的归档路径：${entryPath}`);
  }
  const header = Buffer.alloc(TAR_BLOCK_SIZE);
  let nameField = entryPath;
  let prefixField = '';
  if (Buffer.byteLength(entryPath, 'utf8') > 100) {
    const segments = entryPath.split('/');
    let splitIndex = -1;
    for (let index = segments.length - 1; index > 0; index -= 1) {
      const prefix = segments.slice(0, index).join('/');
      const remainder = segments.slice(index).join('/');
      if (
        Buffer.byteLength(prefix, 'utf8') <= 155 &&
        Buffer.byteLength(remainder, 'utf8') <= 100
      ) {
        splitIndex = index;
        prefixField = prefix;
        nameField = remainder;
        break;
      }
    }
    if (splitIndex === -1) {
      throw new Error(`归档路径过长：${entryPath}`);
    }
  }
  header.write(nameField, 0, 100, 'utf8');
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtimeSec);
  header.fill(0x20, 148, 156);
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'latin1');
  header.write('00', 263, 2, 'ascii');
  header.write('root', 265, 32, 'ascii');
  header.write('root', 297, 32, 'ascii');
  writeOctal(header, 329, 8, 0);
  writeOctal(header, 337, 8, 0);
  if (prefixField) {
    header.write(prefixField, 345, 155, 'utf8');
  }
  let checksum = 0;
  for (let index = 0; index < TAR_BLOCK_SIZE; index += 1) {
    checksum += header[index]!;
  }
  const checksumText = `${checksum.toString(8).padStart(6, '0')}\0 `;
  header.write(checksumText, 148, 8, 'ascii');
  return header;
}

export function packTar(
  entries: SiteArchiveEntryInput[],
  mtimeSec: number = Math.floor(Date.now() / 1000),
): Buffer {
  const chunks: Buffer[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!isSafeSiteArchivePath(entry.path)) {
      throw new Error(`非法的归档路径：${entry.path}`);
    }
    if (seen.has(entry.path)) {
      throw new Error(`归档路径重复：${entry.path}`);
    }
    seen.add(entry.path);
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const header = buildTarHeader(entry.path, data.byteLength, mtimeSec);
    chunks.push(header);
    if (data.byteLength > 0) {
      chunks.push(data);
    }
    const remainder = data.byteLength % TAR_BLOCK_SIZE;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(TAR_BLOCK_SIZE - remainder));
    }
  }
  chunks.push(Buffer.alloc(TAR_BLOCK_SIZE * 2));
  return Buffer.concat(chunks);
}

function readTarString(block: Buffer, offset: number, length: number): string {
  const slice = block.subarray(offset, offset + length);
  const zeroIndex = slice.indexOf(0);
  const end = zeroIndex === -1 ? slice.length : zeroIndex;
  return slice.subarray(0, end).toString('utf8');
}

function parseTarOctal(
  block: Buffer,
  offset: number,
  length: number,
  fieldName: string,
): number {
  const raw = block.subarray(offset, offset + length).toString('ascii');
  const zeroIndex = raw.indexOf('\0');
  const text = (zeroIndex === -1 ? raw : raw.slice(0, zeroIndex)).trim();
  if (!/^[0-7]+$/.test(text)) {
    throw corrupted(`备份归档头字段无效：${fieldName}`);
  }
  const value = Number.parseInt(text, 8);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw corrupted(`备份归档头字段无效：${fieldName}`);
  }
  return value;
}

function isZeroBlock(block: Buffer): boolean {
  for (let index = 0; index < block.length; index += 1) {
    if (block[index] !== 0) {
      return false;
    }
  }
  return true;
}

export function unpackTar(input: Uint8Array): Map<string, Buffer> {
  const data = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const entries = new Map<string, Buffer>();
  let offset = 0;
  let entryCount = 0;
  let totalBytes = 0;
  let ended = false;
  while (offset < data.length) {
    if (offset + TAR_BLOCK_SIZE > data.length) {
      const tail = data.subarray(offset);
      if (isZeroBlock(tail)) {
        ended = true;
        break;
      }
      throw corrupted('备份归档被截断');
    }
    const header = data.subarray(offset, offset + TAR_BLOCK_SIZE);
    if (isZeroBlock(header)) {
      const tail = data.subarray(offset);
      if (!isZeroBlock(tail)) {
        throw corrupted('备份归档末尾包含无效数据');
      }
      ended = true;
      break;
    }
    const storedChecksum = parseTarOctal(header, 148, 8, 'checksum');
    let unsignedSum = 0;
    let signedSum = 0;
    for (let index = 0; index < TAR_BLOCK_SIZE; index += 1) {
      const byte = index >= 148 && index < 156 ? 0x20 : header[index]!;
      unsignedSum += byte;
      signedSum += byte > 127 ? byte - 256 : byte;
    }
    if (storedChecksum !== unsignedSum && storedChecksum !== signedSum) {
      throw corrupted('备份归档头校验和无效');
    }
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const entryPath = prefix ? `${prefix}/${name}` : name;
    const size = parseTarOctal(header, 124, 12, 'size');
    const typeFlag = String.fromCharCode(header[156] ?? 0);
    entryCount += 1;
    if (entryCount > SITE_BACKUP_MAX_ENTRIES) {
      throw tooLarge('备份包条目数量超过限制');
    }
    if (typeFlag === '5') {
      const normalized = entryPath.endsWith('/') ? entryPath.slice(0, -1) : entryPath;
      if (normalized !== '' && !isSafeSiteArchivePath(normalized)) {
        throw corrupted(`备份包包含非法路径：${entryPath}`);
      }
      const dataStart = offset + TAR_BLOCK_SIZE;
      const paddedEnd = dataStart + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
      if (paddedEnd > data.length) {
        throw corrupted('备份归档被截断');
      }
      offset = paddedEnd;
      continue;
    }
    if (typeFlag !== '0' && typeFlag !== '\0') {
      throw corrupted('备份包包含不支持的条目类型');
    }
    if (!isSafeSiteArchivePath(entryPath)) {
      throw corrupted(`备份包包含非法路径：${entryPath}`);
    }
    if (entries.has(entryPath)) {
      throw corrupted(`备份包包含重复条目：${entryPath}`);
    }
    if (size > SITE_BACKUP_MAX_ENTRY_BYTES) {
      throw tooLarge('备份包内单个文件体积超过限制');
    }
    totalBytes += size;
    if (totalBytes > SITE_BACKUP_MAX_TOTAL_BYTES) {
      throw tooLarge('备份包解压后总体积超过限制');
    }
    const dataStart = offset + TAR_BLOCK_SIZE;
    const dataEnd = dataStart + size;
    const paddedEnd = dataStart + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    if (dataEnd > data.length || paddedEnd > data.length) {
      throw corrupted('备份归档被截断');
    }
    entries.set(entryPath, data.subarray(dataStart, dataEnd));
    offset = paddedEnd;
  }
  if (!ended) {
    throw corrupted('备份归档被截断');
  }
  return entries;
}

function parseSiteManifestBytes(raw: Buffer): SiteBackupManifest {
  if (raw.byteLength > SITE_BACKUP_MAX_MANIFEST_BYTES) {
    throw corrupted('备份清单体积超过限制');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw corrupted('备份清单不是有效的 JSON');
  }
  if (!isRecord(parsed)) {
    throw corrupted('备份清单格式不正确');
  }
  if (parsed.format !== SITE_BACKUP_FORMAT) {
    if (parsed.format === BACKUP_FORMAT) {
      throw invalidFormat('这是单项目备份包，不能作为整站备份导入');
    }
    throw invalidFormat('文件用途不符：请上传 Rinova 整站备份包（.rinova-site.tar.gz）');
  }
  const version = parsed.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw corrupted('备份清单缺少有效的格式版本');
  }
  if (version !== SITE_BACKUP_SCHEMA_VERSION) {
    throw new AppError(
      400,
      BACKUP_ERROR_CODES.BACKUP_UNSUPPORTED_SCHEMA,
      `不支持的整站备份格式版本：${version}`,
      { schemaVersion: version, supported: [SITE_BACKUP_SCHEMA_VERSION] },
    );
  }
  const exportedAt = parsed.exportedAt;
  if (typeof exportedAt !== 'number' || !Number.isInteger(exportedAt) || exportedAt < 0) {
    throw corrupted('备份清单缺少有效的导出时间');
  }
  const sourceAppVersion = parsed.sourceAppVersion;
  if (
    typeof sourceAppVersion !== 'string' ||
    sourceAppVersion.length === 0 ||
    sourceAppVersion.length > 50
  ) {
    throw corrupted('备份清单缺少有效的来源平台版本');
  }
  if (!Array.isArray(parsed.files)) {
    throw corrupted('备份清单缺少文件列表');
  }
  if (parsed.files.length > SITE_BACKUP_MAX_ENTRIES) {
    throw tooLarge('备份清单条目数量超过限制');
  }
  const files: BackupManifestFile[] = [];
  const seenPaths = new Set<string>();
  let hasDatabase = false;
  for (const item of parsed.files) {
    if (!isRecord(item)) {
      throw corrupted('备份清单包含无效的文件条目');
    }
    const filePath = item.path;
    const sha256 = item.sha256;
    const size = item.size;
    if (typeof filePath !== 'string' || !isValidSiteManifestFilePath(filePath)) {
      throw corrupted(`备份清单包含非法文件路径：${String(filePath)}`);
    }
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw corrupted(`备份清单包含无效的文件校验值：${filePath}`);
    }
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 0) {
      throw corrupted(`备份清单包含无效的文件大小：${filePath}`);
    }
    if (size > SITE_BACKUP_MAX_ENTRY_BYTES) {
      throw tooLarge('备份包内单个文件体积超过限制');
    }
    if (seenPaths.has(filePath)) {
      throw corrupted(`备份清单包含重复文件：${filePath}`);
    }
    seenPaths.add(filePath);
    if (filePath === SITE_BACKUP_DB_PATH) {
      hasDatabase = true;
    }
    files.push({ path: filePath, sha256, size });
  }
  if (!hasDatabase) {
    throw corrupted('备份缺少数据库文件 db/rinova.db');
  }
  let stats: SiteBackupStats | undefined;
  if (isRecord(parsed.stats)) {
    const rawStats = parsed.stats;
    if (
      typeof rawStats.storageFiles === 'number' &&
      typeof rawStats.storageBytes === 'number' &&
      typeof rawStats.dbSize === 'number' &&
      typeof rawStats.dbSha256 === 'string'
    ) {
      stats = {
        storageFiles: rawStats.storageFiles,
        storageBytes: rawStats.storageBytes,
        dbSize: rawStats.dbSize,
        dbSha256: rawStats.dbSha256,
      };
    }
  }
  const manifest: SiteBackupManifest = {
    format: SITE_BACKUP_FORMAT,
    schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
    exportedAt,
    sourceAppVersion,
    files,
  };
  if (stats) {
    manifest.stats = stats;
  }
  return manifest;
}

export function parseSiteBackupArchive(input: Uint8Array | Buffer, paths: DataPaths): ExtractedSiteBackup {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.byteLength === 0) {
    throw corrupted('备份文件为空');
  }
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[2] !== 0x08) {
    throw invalidFormat('文件用途不符：请上传 Rinova 整站备份包（.rinova-site.tar.gz）');
  }
  let tarBytes: Buffer;
  try {
    tarBytes = gunzipSync(bytes, { maxOutputLength: GUNZIP_MAX_OUTPUT_BYTES });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    if (code === 'ERR_BUFFER_TOO_LARGE') {
      throw tooLarge('备份包解压后总体积超过限制');
    }
    throw corrupted('备份文件损坏，无法解压');
  }
  const entries = unpackTar(tarBytes);
  const manifestBytes = entries.get(SITE_BACKUP_MANIFEST_FILENAME);
  if (!manifestBytes) {
    throw invalidFormat(
      '文件用途不符：未找到整站备份清单 backup-manifest.json，请上传整站备份包（.rinova-site.tar.gz）',
    );
  }
  const manifest = parseSiteManifestBytes(manifestBytes);
  const expectedPaths = new Set<string>([
    SITE_BACKUP_MANIFEST_FILENAME,
    ...manifest.files.map((file) => file.path),
  ]);
  for (const manifestFile of manifest.files) {
    const entryBytes = entries.get(manifestFile.path);
    if (!entryBytes) {
      throw corrupted(`备份缺少文件：${manifestFile.path}`, { path: manifestFile.path });
    }
    if (entryBytes.byteLength !== manifestFile.size) {
      throw corrupted(`备份文件大小校验失败：${manifestFile.path}`, {
        path: manifestFile.path,
        expectedSize: manifestFile.size,
        actualSize: entryBytes.byteLength,
      });
    }
    if (sha256Hex(entryBytes) !== manifestFile.sha256) {
      throw corrupted(`备份文件 SHA-256 校验失败：${manifestFile.path}`, {
        path: manifestFile.path,
      });
    }
  }
  for (const entryPath of entries.keys()) {
    if (!expectedPaths.has(entryPath)) {
      throw corrupted(`备份包含未登记的文件：${entryPath}`, { path: entryPath });
    }
  }
  const dbBytes = entries.get(SITE_BACKUP_DB_PATH);
  if (!dbBytes) {
    throw corrupted('备份缺少数据库文件 db/rinova.db');
  }
  const dbManifestFile = manifest.files.find((file) => file.path === SITE_BACKUP_DB_PATH);
  fs.mkdirSync(paths.tmpDir, { recursive: true });
  const stagingDir = fs.mkdtempSync(path.join(paths.tmpDir, 'site-restore-'));
  try {
    const stagingRoot = path.resolve(stagingDir);
    const dbDir = path.join(stagingDir, 'db');
    fs.mkdirSync(dbDir, { recursive: true });
    const dbFile = path.join(dbDir, 'rinova.db');
    fs.writeFileSync(dbFile, dbBytes);
    const storageDir = path.join(stagingDir, 'storage');
    fs.mkdirSync(storageDir, { recursive: true });
    let storageFiles = 0;
    let storageBytes = 0;
    for (const manifestFile of manifest.files) {
      if (!manifestFile.path.startsWith('storage/')) {
        continue;
      }
      const target = path.resolve(stagingRoot, manifestFile.path);
      if (!target.startsWith(`${stagingRoot}${path.sep}`)) {
        throw corrupted(`备份文件路径非法：${manifestFile.path}`);
      }
      const entryBytes = entries.get(manifestFile.path)!;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entryBytes);
      storageFiles += 1;
      storageBytes += entryBytes.byteLength;
    }
    return {
      stagingDir,
      dbFile,
      storageDir,
      manifest,
      dbSha256: dbManifestFile?.sha256 ?? sha256Hex(dbBytes),
      dbSize: dbBytes.byteLength,
      storageFiles,
      storageBytes,
    };
  } catch (error) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      500,
      BACKUP_ERROR_CODES.BACKUP_IMPORT_FAILED,
      '写入恢复暂存目录失败',
    );
  }
}

interface StorageFileEntry {
  relPath: string;
  fullPath: string;
}

function collectStorageFiles(storageDir: string): StorageFileEntry[] {
  if (!fs.existsSync(storageDir) || !fs.statSync(storageDir).isDirectory()) {
    return [];
  }
  const files: StorageFileEntry[] = [];
  const walk = (directory: string, relativePrefix: string): void => {
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      if (entry.isSymbolicLink()) {
        continue;
      }
      const fullPath = path.join(directory, entry.name);
      const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
        continue;
      }
      if (entry.isFile()) {
        files.push({ relPath, fullPath });
      }
    }
  };
  walk(storageDir, '');
  files.sort((left, right) => left.relPath.localeCompare(right.relPath));
  return files;
}

export async function buildSiteBackupArchive(input: {
  paths: DataPaths;
  sqlite: SqliteDatabase;
  now?: number;
}): Promise<BuiltSiteBackup> {
  const { paths, sqlite } = input;
  const now = input.now ?? Date.now();
  if (!sqlite.open) {
    throw new Error('数据库连接未打开');
  }
  fs.mkdirSync(paths.tmpDir, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(paths.tmpDir, 'site-bak-'));
  try {
    const snapshotDir = path.join(tempDir, 'db');
    fs.mkdirSync(snapshotDir, { recursive: true });
    const snapshotPath = path.join(snapshotDir, 'rinova.db');
    await sqlite.backup(snapshotPath);
    if (!fs.existsSync(snapshotPath)) {
      throw new Error('数据库快照生成失败');
    }
    const dbBytes = fs.readFileSync(snapshotPath);
    const dbSha256 = sha256Hex(dbBytes);
    const archiveEntries: SiteArchiveEntryInput[] = [];
    const manifestFiles: BackupManifestFile[] = [
      { path: SITE_BACKUP_DB_PATH, sha256: dbSha256, size: dbBytes.byteLength },
    ];
    const storageRows: Array<{ path: string; data: Buffer }> = [];
    let storageBytes = 0;
    for (const file of collectStorageFiles(paths.storageDir)) {
      const archivePath = `storage/${file.relPath}`;
      if (!isSafeSiteArchivePath(archivePath)) {
        throw new Error(`存储文件路径非法：${file.relPath}`);
      }
      const data = fs.readFileSync(file.fullPath);
      const digest = sha256Hex(data);
      manifestFiles.push({ path: archivePath, sha256: digest, size: data.byteLength });
      storageRows.push({ path: archivePath, data });
      storageBytes += data.byteLength;
    }
    const manifest: SiteBackupManifest = {
      format: SITE_BACKUP_FORMAT,
      schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
      exportedAt: now,
      sourceAppVersion: APP_VERSION,
      files: manifestFiles,
      stats: {
        storageFiles: storageRows.length,
        storageBytes,
        dbSize: dbBytes.byteLength,
        dbSha256,
      },
    };
    const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
    archiveEntries.push({ path: SITE_BACKUP_MANIFEST_FILENAME, data: manifestBytes });
    archiveEntries.push({ path: SITE_BACKUP_DB_PATH, data: dbBytes });
    for (const row of storageRows) {
      archiveEntries.push({ path: row.path, data: row.data });
    }
    const tarBytes = packTar(archiveEntries, Math.floor(now / 1000));
    const buffer = gzipSync(tarBytes, { level: 6 });
    return {
      buffer,
      sha256: sha256Hex(buffer),
      manifest,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
