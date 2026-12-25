import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { APP_VERSION } from '@rinova/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '@src/server/errors.js';
import { getDataPaths, type DataPaths } from '@src/server/storage/paths.js';
import {
  autoBackupIndexPath,
  listAutoBackupEntries,
  readAutoBackupIndex,
  saveProjectAutoBackup,
  updateAutoBackupEntry,
} from '@src/server/modules/backups/auto-backups.js';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  buildBackupArchive,
  parseBackupArchive,
  sha256Hex,
  type BackupProjectData,
} from '@src/server/modules/backups/format.js';

const FONT_CONFIG: BackupProjectData['project']['fontConfig'] = {
  fontName: 'iconfont',
  baseClass: 'iconfont',
  prefix: 'icon-',
  fontDir: 'fonts/',
  fileName: 'iconfont',
  formats: ['woff2', 'woff', 'ttf'],
};

const TRANSFORM: BackupProjectData['icons'][number]['transform'] = {
  scale: 100,
  offsetX: 0,
  offsetY: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
};

const SOURCE_META: BackupProjectData['icons'][number]['sourceMeta'] = {
  kind: 'paste',
  sourceName: '粘贴源码',
  license: '团队自有',
};

let dataDir: string;
let paths: DataPaths;

function makeProjectData(overrides: Partial<BackupProjectData> = {}): BackupProjectData {
  return {
    schemaVersion: 1,
    project: {
      id: 'proj-1',
      name: '源项目',
      slug: 'source-project',
      description: '项目描述',
      creatorId: 'user-1',
      creatorName: '管理员',
      status: 'active',
      draftRevision: 0,
      fontConfig: { ...FONT_CONFIG, formats: [...FONT_CONFIG.formats] },
      fontConfigUpdatedBy: null,
      fontConfigUpdatedByName: null,
      fontConfigUpdatedAt: null,
      latestReleaseId: null,
      releaseCount: 0,
      createdAt: 1000,
      updatedAt: 2000,
    },
    groups: [],
    icons: [],
    unicodes: [],
    slugHistory: [],
    draftDeletions: [],
    releases: [],
    releaseIcons: [],
    ...overrides,
  };
}

function makeReleaseData(): { data: BackupProjectData; releaseBytes: Buffer } {
  const releaseBytes = Buffer.from('fake-release-zip-bytes');
  const digest = sha256Hex(releaseBytes);
  const base = makeProjectData();
  const data = makeProjectData({
    project: {
      ...base.project,
      draftRevision: 1,
      latestReleaseId: 'rel-1',
      releaseCount: 1,
    },
    icons: [
      {
        id: 'icon-1',
        groupId: null,
        slug: 'home',
        displayName: '首页',
        keywords: ['主页'],
        mode: 'font',
        unicode: 0xe001,
        isMulticolor: false,
        monochromeStale: false,
        originalSvg: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
        monochromeSvg: null,
        graphicHash: 'hash-home',
        transform: { ...TRANSFORM },
        sourceMeta: { ...SOURCE_META },
        version: 1,
        updatedBy: 'user-1',
        updatedByName: '管理员',
        updatedAt: 1000,
        createdAt: 1000,
      },
    ],
    unicodes: [{ codepoint: 0xe001, iconId: 'icon-1', firstSlug: 'home', allocatedAt: 1000 }],
    releases: [
      {
        id: 'rel-1',
        version: 'v1',
        seqNo: 1,
        notes: '首次发布',
        publisherId: 'user-1',
        publisherName: '管理员',
        publishedAt: 1500,
        fontConfig: { ...FONT_CONFIG, formats: [...FONT_CONFIG.formats] },
        fontFormats: ['woff2', 'woff', 'ttf'],
        iconCount: 1,
        fontIconCount: 1,
        svgOnlyCount: 0,
        changes: [{ category: 'added', slug: 'home' }],
        breakingChanges: [],
        zipSha256: digest,
        zipSize: releaseBytes.byteLength,
      },
    ],
    releaseIcons: [
      {
        id: 'ri-1',
        releaseId: 'rel-1',
        draftIconId: 'icon-1',
        slug: 'home',
        displayName: '首页',
        keywords: ['主页'],
        groupName: null,
        mode: 'font',
        unicode: 0xe001,
        isMulticolor: false,
        originalSvg: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
        monochromeSvg: null,
        transform: { ...TRANSFORM },
        sourceMeta: { ...SOURCE_META },
        lastModifiedByName: '管理员',
        lastModifiedAt: 1000,
      },
    ],
  });
  return { data, releaseBytes };
}

function captureError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected AppError');
}

function mutateArchive(buffer: Buffer, mutate: (files: Record<string, Uint8Array>) => void): Buffer {
  const files = unzipSync(new Uint8Array(buffer));
  mutate(files);
  return Buffer.from(zipSync(files));
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-backup-format-'));
  paths = getDataPaths(dataDir);
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('single project backup archive format', () => {
  it('packs and parses a valid backup with manifest, project data and release files', () => {
    const { data, releaseBytes } = makeReleaseData();
    const built = buildBackupArchive(data, new Map([['rel-1', releaseBytes]]), 12345);
    const files = unzipSync(new Uint8Array(built.buffer));
    expect(Object.keys(files).sort()).toEqual([
      'backup-manifest.json',
      'project.json',
      'releases/rel-1.zip',
    ]);
    const parsed = parseBackupArchive(built.buffer, paths);
    expect(parsed.manifest).toEqual(built.manifest);
    expect(parsed.manifest).toMatchObject({
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: 12345,
      sourceAppVersion: APP_VERSION,
      project: {
        id: 'proj-1',
        name: '源项目',
        slug: 'source-project',
        creatorName: '管理员',
        iconCount: 1,
        releaseCount: 1,
      },
    });
    expect(parsed.manifest.files).toHaveLength(2);
    for (const file of parsed.manifest.files) {
      const bytes = files[file.path]!;
      expect(sha256Hex(bytes)).toBe(file.sha256);
      expect(bytes.byteLength).toBe(file.size);
    }
    expect(parsed.projectData).toEqual(data);
    expect(parsed.releaseFiles.get('rel-1')?.equals(releaseBytes)).toBe(true);
  });

  it('rejects a business release zip and archives without a valid backup manifest', () => {
    const businessZip = Buffer.from(
      zipSync({
        'manifest.json': strToU8('{"format":"rinova-release"}'),
        'svg/home.svg': strToU8('<svg/>'),
        'demo.html': strToU8('<html/>'),
      }),
    );
    const error = captureError(() => parseBackupArchive(businessZip, paths));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('INVALID_BACKUP_FORMAT');

    const otherFormat = Buffer.from(
      zipSync({
        'backup-manifest.json': strToU8(
          JSON.stringify({ format: 'other-backup', schemaVersion: 1 }),
        ),
        'project.json': strToU8('{}'),
      }),
    );
    const formatError = captureError(() => parseBackupArchive(otherFormat, paths));
    expect(formatError.code).toBe('INVALID_BACKUP_FORMAT');
  });

  it('rejects unsupported schema versions with a dedicated error', () => {
    const archive = Buffer.from(
      zipSync({
        'backup-manifest.json': strToU8(
          JSON.stringify({
            format: BACKUP_FORMAT,
            schemaVersion: BACKUP_SCHEMA_VERSION + 1,
          }),
        ),
        'project.json': strToU8('{}'),
      }),
    );
    const error = captureError(() => parseBackupArchive(archive, paths));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('BACKUP_UNSUPPORTED_SCHEMA');
    expect(error.details).toEqual({ schemaVersion: 2, supported: [1] });
  });

  it('detects corrupted manifest json and tampered file hashes', () => {
    const brokenManifest = Buffer.from(
      zipSync({
        'backup-manifest.json': strToU8('{invalid'),
        'project.json': strToU8('{}'),
      }),
    );
    expect(captureError(() => parseBackupArchive(brokenManifest, paths)).code).toBe(
      'BACKUP_CORRUPTED',
    );

    const { data, releaseBytes } = makeReleaseData();
    const built = buildBackupArchive(data, new Map([['rel-1', releaseBytes]]), 12345);
    const tamperedProject = mutateArchive(built.buffer, (files) => {
      files['project.json'] = strToU8(`${Buffer.from(files['project.json']!).toString('utf8')} `);
    });
    expect(captureError(() => parseBackupArchive(tamperedProject, paths)).code).toBe(
      'BACKUP_CORRUPTED',
    );

    const tamperedRelease = mutateArchive(built.buffer, (files) => {
      files['releases/rel-1.zip'] = strToU8('other-release-bytes');
    });
    const releaseError = captureError(() => parseBackupArchive(tamperedRelease, paths));
    expect(releaseError.code).toBe('BACKUP_CORRUPTED');
  });

  it('rejects zip slip entries and missing release files without extracting outside tmp', () => {
    const slipArchive = Buffer.from(
      zipSync({
        '../evil.txt': strToU8('evil'),
        'project.json': strToU8('{}'),
      }),
    );
    const slipError = captureError(() => parseBackupArchive(slipArchive, paths));
    expect(slipError.code).toBe('BACKUP_CORRUPTED');
    expect(existsSync(path.join(paths.root, 'tmp', 'evil.txt'))).toBe(false);
    expect(existsSync(path.join(paths.root, 'evil.txt'))).toBe(false);

    const manifestWithoutProject = Buffer.from(
      zipSync({
        'backup-manifest.json': strToU8(
          JSON.stringify({
            format: BACKUP_FORMAT,
            schemaVersion: 1,
            exportedAt: 1,
            sourceAppVersion: '1.0.0',
            project: {
              id: 'proj-1',
              name: '源项目',
              slug: 'source-project',
              creatorName: '管理员',
              iconCount: 0,
              releaseCount: 0,
            },
            files: [
              {
                path: 'project.json',
                sha256: sha256Hex('{}'),
                size: 2,
              },
            ],
          }),
        ),
      }),
    );
    expect(captureError(() => parseBackupArchive(manifestWithoutProject, paths)).code).toBe(
      'BACKUP_CORRUPTED',
    );
  });

  it('rejects internally inconsistent project data', () => {
    const base = makeProjectData();
    const broken = makeProjectData({
      project: { ...base.project, releaseCount: 1 },
    });
    const built = buildBackupArchive(broken, new Map(), 1000);
    const error = captureError(() => parseBackupArchive(built.buffer, paths));
    expect(error.code).toBe('BACKUP_CORRUPTED');
    expect(Array.isArray(error.details)).toBe(true);
  });

  it('fails export building when a release zip is missing or corrupted', () => {
    const { data } = makeReleaseData();
    const missingError = captureError(() =>
      buildBackupArchive(data, new Map(), 1000),
    );
    expect(missingError.statusCode).toBe(500);
    expect(missingError.code).toBe('BACKUP_EXPORT_FAILED');

    const wrongBytes = Buffer.from('different-release-zip');
    const mismatchError = captureError(() =>
      buildBackupArchive(data, new Map([['rel-1', wrongBytes]]), 1000),
    );
    expect(mismatchError.code).toBe('BACKUP_EXPORT_FAILED');
  });
});

describe('auto backup index and atomic writes', () => {
  it('writes project auto backup files and maintains a sorted atomic index', () => {
    const firstBuffer = Buffer.from('backup-one');
    const first = saveProjectAutoBackup(paths, {
      project: { id: 'proj-1', name: '源项目', slug: 'source-project' },
      buffer: firstBuffer,
      sha256: sha256Hex(firstBuffer),
      reason: 'manual',
      actor: { id: 'user-1', displayName: '管理员' },
      exportedAt: 1000,
      sourceAppVersion: '1.0.0',
      now: 5000,
    });
    expect(first).toMatchObject({
      kind: 'project',
      projectId: 'proj-1',
      projectName: '源项目',
      projectSlug: 'source-project',
      reason: 'manual',
      createdAt: 5000,
      size: firstBuffer.byteLength,
      sha256: sha256Hex(firstBuffer),
      triggeredBy: 'user-1',
      triggeredByName: '管理员',
      backupExportedAt: 1000,
      sourceAppVersion: '1.0.0',
      restoreCount: 0,
      lastRestoredAt: null,
    });
    const filePath = path.join(paths.autoBackupsDir, first.fileRelPath);
    expect(first.fileRelPath).toBe(`projects/proj-1/5000-${first.id}.rinova-project.zip`);
    expect(existsSync(filePath)).toBe(true);

    const secondBuffer = Buffer.from('backup-two');
    const second = saveProjectAutoBackup(paths, {
      project: { id: 'proj-1', name: '源项目', slug: 'source-project' },
      buffer: secondBuffer,
      sha256: sha256Hex(secondBuffer),
      reason: 'overwrite',
      actor: null,
      exportedAt: 2000,
      sourceAppVersion: '1.0.0',
      now: 6000,
    });

    const listed = listAutoBackupEntries(paths, { kind: 'project', projectId: 'proj-1' });
    expect(listed.map((entry) => entry.id)).toEqual([second.id, first.id]);
    expect(listAutoBackupEntries(paths, { projectId: 'proj-2' })).toEqual([]);
    expect(listAutoBackupEntries(paths, { kind: 'site' })).toEqual([]);
    expect(existsSync(autoBackupIndexPath(paths))).toBe(true);

    const updated = updateAutoBackupEntry(paths, first.id, {
      lastRestoredAt: 7000,
      restoreCount: 1,
    });
    expect(updated).toMatchObject({ id: first.id, lastRestoredAt: 7000, restoreCount: 1 });
    const stored = readAutoBackupIndex(paths).entries.find((entry) => entry.id === first.id);
    expect(stored).toMatchObject({ lastRestoredAt: 7000, restoreCount: 1 });
  });

  it('tolerates a corrupted index and leaves no partial backup on write failure', () => {
    const buffer = Buffer.from('backup-data');
    const entry = saveProjectAutoBackup(paths, {
      project: { id: 'proj-1', name: '源项目', slug: 'source-project' },
      buffer,
      sha256: sha256Hex(buffer),
      reason: 'overwrite',
      actor: null,
      exportedAt: 1000,
      sourceAppVersion: '1.0.0',
      now: 5000,
    });

    mkdirSync(paths.autoBackupProjectsDir, { recursive: true });
    writeFileSync(path.join(paths.autoBackupProjectsDir, 'proj-blocked'), 'block');
    expect(() =>
      saveProjectAutoBackup(paths, {
        project: { id: 'proj-blocked', name: '失败项目', slug: 'blocked' },
        buffer,
        sha256: sha256Hex(buffer),
        reason: 'overwrite',
        actor: null,
        exportedAt: 1000,
        sourceAppVersion: '1.0.0',
        now: 6000,
      }),
    ).toThrow();
    const afterFailure = readAutoBackupIndex(paths);
    expect(afterFailure.entries.map((item) => item.id)).toEqual([entry.id]);

    writeFileSync(autoBackupIndexPath(paths), '{broken-json');
    expect(readAutoBackupIndex(paths).entries).toEqual([]);
    expect(listAutoBackupEntries(paths)).toEqual([]);
  });
});
