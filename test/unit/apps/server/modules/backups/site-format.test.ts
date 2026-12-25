import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  APP_VERSION,
  SITE_BACKUP_DB_PATH,
  SITE_BACKUP_FORMAT,
  SITE_BACKUP_MANIFEST_FILENAME,
  SITE_BACKUP_SCHEMA_VERSION,
} from '@rinova/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '@src/server/errors.js';
import { getDataPaths, initDataDirs, type DataPaths } from '@src/server/storage/paths.js';
import { sha256Hex } from '@src/server/modules/backups/format.js';
import { recoverInterruptedSiteRestore } from '@src/server/modules/backups/site-backup.js';
import {
  isSafeSiteArchivePath,
  packTar,
  parseSiteBackupArchive,
  SITE_BACKUP_MAX_ENTRY_BYTES,
  unpackTar,
} from '@src/server/modules/backups/site-format.js';

let dataDir: string;
let paths: DataPaths;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-site-format-'));
  paths = initDataDirs(dataDir);
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function rawTarHeader(name: string, size: number, typeFlag = '0'): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header.write(typeFlag, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'latin1');
  header.write('00', 263, 2, 'ascii');
  let checksum = 0;
  for (let index = 0; index < 512; index += 1) {
    checksum += header[index]!;
  }
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function rawTarFile(name: string, data: Buffer, typeFlag = '0'): Buffer {
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
  return Buffer.concat([rawTarHeader(name, data.length, typeFlag), data, padding]);
}

function makeManifest(
  files: Array<{ path: string; data: Buffer }>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    format: SITE_BACKUP_FORMAT,
    schemaVersion: SITE_BACKUP_SCHEMA_VERSION,
    exportedAt: 1797527000000,
    sourceAppVersion: APP_VERSION,
    files: files.map((file) => ({
      path: file.path,
      sha256: sha256Hex(file.data),
      size: file.data.byteLength,
    })),
    ...overrides,
  };
}

function buildSiteArchive(
  dbBytes: Buffer,
  extraFiles: Record<string, Buffer> = {},
  manifestOverrides: Record<string, unknown> = {},
): Buffer {
  const files = [
    { path: SITE_BACKUP_DB_PATH, data: dbBytes },
    ...Object.entries(extraFiles).map(([filePath, data]) => ({ path: filePath, data })),
  ];
  const manifest = makeManifest(files, manifestOverrides);
  const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
  const tar = packTar([
    { path: SITE_BACKUP_MANIFEST_FILENAME, data: manifestBytes },
    ...files,
  ]);
  return gzipSync(tar, { level: 6 });
}

function expectAppError(
  fn: () => unknown,
  statusCode: number,
  code: string,
): AppError {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  const appError = caught as AppError;
  expect(appError.statusCode).toBe(statusCode);
  expect(appError.code).toBe(code);
  return appError;
}

describe('tar helpers', () => {
  it('packs and unpacks nested, binary, empty and long paths', () => {
    const longPath = `storage/${'a'.repeat(80)}/${'b'.repeat(80)}/icon.svg`;
    const entries = [
      { path: 'backup-manifest.json', data: Buffer.from('{"a":1}', 'utf8') },
      { path: 'storage/avatars/avatar.png', data: Buffer.from([0, 1, 2, 255, 0]) },
      { path: 'storage/empty.txt', data: Buffer.alloc(0) },
      { path: longPath, data: Buffer.from('<svg/>', 'utf8') },
    ];
    const tar = packTar(entries);
    const unpacked = unpackTar(tar);
    expect([...unpacked.keys()]).toEqual(entries.map((entry) => entry.path));
    for (const entry of entries) {
      const restored = unpacked.get(entry.path)!;
      expect(restored.equals(entry.data)).toBe(true);
    }
  });

  it('rejects unsafe member paths, duplicate members and unsupported entry types', () => {
    const unsafeNames = ['../evil', 'storage/../../evil', '/etc/passwd', 'storage\\a', 'a//b'];
    for (const badName of unsafeNames) {
      expect(isSafeSiteArchivePath(badName)).toBe(false);
    }
    expect(isSafeSiteArchivePath('storage/avatars/a.png')).toBe(true);
    expect(() => packTar([{ path: '../evil', data: Buffer.from('x') }])).toThrow();

    for (const badName of unsafeNames) {
      const tar = Buffer.concat([rawTarFile(badName, Buffer.from('x')), Buffer.alloc(1024)]);
      expectAppError(() => unpackTar(tar), 400, 'BACKUP_CORRUPTED');
    }

    const duplicate = Buffer.concat([
      rawTarFile('storage/a.txt', Buffer.from('one')),
      rawTarFile('storage/a.txt', Buffer.from('two')),
      Buffer.alloc(1024),
    ]);
    expectAppError(() => unpackTar(duplicate), 400, 'BACKUP_CORRUPTED');

    const symlink = Buffer.concat([
      rawTarHeader('storage/link', 0, '2'),
      Buffer.alloc(1024),
    ]);
    expectAppError(() => unpackTar(symlink), 400, 'BACKUP_CORRUPTED');
  });

  it('rejects truncated, corrupt and oversized archives', () => {
    const valid = packTar([{ path: 'storage/a.txt', data: Buffer.from('hello') }]);
    expectAppError(() => unpackTar(valid.subarray(0, 300)), 400, 'BACKUP_CORRUPTED');
    expectAppError(
      () => unpackTar(valid.subarray(0, valid.length - 1024)),
      400,
      'BACKUP_CORRUPTED',
    );

    const corrupt = Buffer.from(valid);
    corrupt[0] = 'X'.charCodeAt(0);
    expectAppError(() => unpackTar(corrupt), 400, 'BACKUP_CORRUPTED');

    const oversized = Buffer.concat([
      rawTarHeader('storage/huge.bin', SITE_BACKUP_MAX_ENTRY_BYTES + 1),
      Buffer.alloc(1024),
    ]);
    expectAppError(() => unpackTar(oversized), 413, 'BACKUP_TOO_LARGE');
  });
});

describe('parseSiteBackupArchive', () => {
  it('extracts a valid site archive into staging with storage files', () => {
    const dbBytes = Buffer.from('snapshot-bytes');
    const archive = buildSiteArchive(dbBytes, {
      'storage/avatars/avatar.png': Buffer.from('avatar'),
      'storage/releases/p1/r1.zip': Buffer.from('zip'),
    });
    const extracted = parseSiteBackupArchive(archive, paths);
    try {
      expect(extracted.manifest.format).toBe(SITE_BACKUP_FORMAT);
      expect(extracted.manifest.schemaVersion).toBe(SITE_BACKUP_SCHEMA_VERSION);
      expect(extracted.manifest.sourceAppVersion).toBe(APP_VERSION);
      expect(extracted.storageFiles).toBe(2);
      expect(readFileSync(extracted.dbFile).equals(dbBytes)).toBe(true);
      expect(readFileSync(path.join(extracted.storageDir, 'avatars', 'avatar.png'), 'utf8')).toBe(
        'avatar',
      );
      expect(existsSync(path.join(paths.tmpDir, path.basename(extracted.stagingDir)))).toBe(true);
    } finally {
      rmSync(extracted.stagingDir, { recursive: true, force: true });
    }
  });

  it('rejects wrong formats, unsupported schema and truncation', () => {
    expectAppError(
      () => parseSiteBackupArchive(Buffer.from('PK\x03\x04not-a-tar'), paths),
      400,
      'INVALID_BACKUP_FORMAT',
    );
    expectAppError(() => parseSiteBackupArchive(Buffer.alloc(0), paths), 400, 'BACKUP_CORRUPTED');
    const gzipOnly = gzipSync(Buffer.from('not-a-tar'));
    expectAppError(
      () => parseSiteBackupArchive(gzipOnly, paths),
      400,
      'BACKUP_CORRUPTED',
    );

    const truncated = buildSiteArchive(Buffer.from('db')).subarray(0, 18);
    expectAppError(
      () => parseSiteBackupArchive(truncated, paths),
      400,
      'BACKUP_CORRUPTED',
    );

    const projectFormat = buildSiteArchive(Buffer.from('db'), {}, {
      format: 'rinova-project-backup',
    });
    expectAppError(
      () => parseSiteBackupArchive(projectFormat, paths),
      400,
      'INVALID_BACKUP_FORMAT',
    );

    const unsupported = buildSiteArchive(Buffer.from('db'), {}, { schemaVersion: 2 });
    const error = expectAppError(
      () => parseSiteBackupArchive(unsupported, paths),
      400,
      'BACKUP_UNSUPPORTED_SCHEMA',
    );
    expect(error.details).toMatchObject({ schemaVersion: 2 });

    const noManifestTar = packTar([{ path: SITE_BACKUP_DB_PATH, data: Buffer.from('db') }]);
    expectAppError(
      () => parseSiteBackupArchive(gzipSync(noManifestTar), paths),
      400,
      'INVALID_BACKUP_FORMAT',
    );
  });

  it('rejects tampered hashes, missing files, extra files and unsafe manifest paths', () => {
    const dbBytes = Buffer.from('snapshot-bytes');
    const original = buildSiteArchive(dbBytes, { 'storage/a.txt': Buffer.from('a') });
    const entries = unpackTar(gunzipSync(original));
    const manifest = JSON.parse(
      entries.get(SITE_BACKUP_MANIFEST_FILENAME)!.toString('utf8'),
    ) as { files: Array<{ path: string; sha256: string; size: number }> };

    const tamperedEntries = new Map(entries);
    const tamperedManifest = {
      ...manifest,
      files: manifest.files.map((file) =>
        file.path === SITE_BACKUP_DB_PATH ? { ...file, sha256: '0'.repeat(64) } : file,
      ),
    };
    tamperedEntries.set(
      SITE_BACKUP_MANIFEST_FILENAME,
      Buffer.from(JSON.stringify(tamperedManifest), 'utf8'),
    );
    const tamperedTar = packTar(
      [...tamperedEntries.entries()].map(([entryPath, data]) => ({
        path: entryPath,
        data: data as Buffer,
      })),
    );
    expectAppError(
      () => parseSiteBackupArchive(gzipSync(tamperedTar), paths),
      400,
      'BACKUP_CORRUPTED',
    );

    const missingFileEntries = [...entries.entries()].filter(
      ([entryPath]) => entryPath !== 'storage/a.txt',
    );
    const missingTar = packTar(
      missingFileEntries.map(([entryPath, data]) => ({
        path: entryPath,
        data: data as Buffer,
      })),
    );
    expectAppError(
      () => parseSiteBackupArchive(gzipSync(missingTar), paths),
      400,
      'BACKUP_CORRUPTED',
    );

    const extraManifest = {
      ...manifest,
      files: manifest.files.map((file) =>
        file.path === 'storage/a.txt'
          ? { ...file, path: 'storage/../evil' }
          : file,
      ),
    };
    const extraEntries = new Map(entries);
    extraEntries.set(
      SITE_BACKUP_MANIFEST_FILENAME,
      Buffer.from(JSON.stringify(extraManifest), 'utf8'),
    );
    const extraTar = packTar(
      [...extraEntries.entries()].map(([entryPath, data]) => ({
        path: entryPath,
        data: data as Buffer,
      })),
    );
    expectAppError(
      () => parseSiteBackupArchive(gzipSync(extraTar), paths),
      400,
      'BACKUP_CORRUPTED',
    );

    const unregisteredEntries = new Map(entries);
    unregisteredEntries.set('storage/extra.txt', Buffer.from('extra'));
    const unregisteredTar = packTar(
      [...unregisteredEntries.entries()].map(([entryPath, data]) => ({
        path: entryPath,
        data: data as Buffer,
      })),
    );
    expectAppError(
      () => parseSiteBackupArchive(gzipSync(unregisteredTar), paths),
      400,
      'BACKUP_CORRUPTED',
    );
  });

  it('rejects a manifest missing db/rinova.db', () => {
    const files = [{ path: 'storage/a.txt', data: Buffer.from('a') }];
    const manifest = makeManifest(files);
    const tar = packTar([
      {
        path: SITE_BACKUP_MANIFEST_FILENAME,
        data: Buffer.from(JSON.stringify(manifest), 'utf8'),
      },
      ...files,
    ]);
    expectAppError(
      () => parseSiteBackupArchive(gzipSync(tar), paths),
      400,
      'BACKUP_CORRUPTED',
    );
  });
});

describe('recoverInterruptedSiteRestore', () => {
  it('rolls back db/storage from .prev when marker phase is swapping', () => {
    const dirs = getDataPaths(mkdtempSync(path.join(tmpdir(), 'rinova-recover-')));
    try {
      initDataDirs(dirs.root);
      mkdirSync(path.join(dirs.root, 'db.prev'), { recursive: true });
      mkdirSync(path.join(dirs.root, 'storage.prev'), { recursive: true });
      writeFileSync(path.join(dirs.root, 'db.prev', 'rinova.db'), 'old-db');
      writeFileSync(path.join(dirs.root, 'storage.prev', 'old.txt'), 'old-storage');
      writeFileSync(path.join(dirs.dbDir, 'rinova.db'), 'new-db');
      writeFileSync(path.join(dirs.storageDir, 'new.txt'), 'new-storage');
      writeFileSync(
        path.join(dirs.root, '.restore-state.json'),
        JSON.stringify({ phase: 'swapping', at: 1 }),
      );

      recoverInterruptedSiteRestore(dirs);

      expect(readFileSync(path.join(dirs.dbDir, 'rinova.db'), 'utf8')).toBe('old-db');
      expect(readFileSync(path.join(dirs.storageDir, 'old.txt'), 'utf8')).toBe('old-storage');
      expect(existsSync(path.join(dirs.root, 'db.prev'))).toBe(false);
      expect(existsSync(path.join(dirs.root, 'storage.prev'))).toBe(false);
      expect(existsSync(path.join(dirs.root, '.restore-state.json'))).toBe(false);
    } finally {
      rmSync(dirs.root, { recursive: true, force: true });
    }
  });

  it('keeps the new directories and removes .prev when marker phase is swapped', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'rinova-recover-'));
    const dirs = getDataPaths(root);
    try {
      initDataDirs(root);
      mkdirSync(path.join(root, 'db.prev'), { recursive: true });
      writeFileSync(path.join(root, 'db.prev', 'rinova.db'), 'old-db');
      writeFileSync(path.join(dirs.dbDir, 'rinova.db'), 'new-db');
      writeFileSync(
        path.join(root, '.restore-state.json'),
        JSON.stringify({ phase: 'swapped', at: 1 }),
      );

      recoverInterruptedSiteRestore(dirs);

      expect(readFileSync(path.join(dirs.dbDir, 'rinova.db'), 'utf8')).toBe('new-db');
      expect(existsSync(path.join(root, 'db.prev'))).toBe(false);
      expect(existsSync(path.join(root, '.restore-state.json'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('restores db from db.prev when db directory is missing without a marker', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'rinova-recover-'));
    const dirs = getDataPaths(root);
    try {
      initDataDirs(root);
      rmSync(dirs.dbDir, { recursive: true, force: true });
      mkdirSync(path.join(root, 'db.prev'), { recursive: true });
      writeFileSync(path.join(root, 'db.prev', 'rinova.db'), 'old-db');

      recoverInterruptedSiteRestore(dirs);

      expect(readFileSync(path.join(dirs.dbFile), 'utf8')).toBe('old-db');
      expect(existsSync(path.join(root, 'db.prev'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
