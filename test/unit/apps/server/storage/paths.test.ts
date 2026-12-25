import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDataPaths, initDataDirs } from '@src/server/storage/paths.js';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-paths-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('getDataPaths', () => {
  it('maps the documented /data layout', () => {
    const paths = getDataPaths('/data');
    expect(paths.root).toBe('/data');
    expect(paths.dbFile).toBe('/data/db/rinova.db');
    expect(paths.avatarsDir).toBe('/data/storage/avatars');
    expect(paths.releasesDir).toBe('/data/storage/releases');
    expect(paths.sourcesDir).toBe('/data/storage/sources');
    expect(paths.autoBackupProjectsDir).toBe('/data/auto-backups/projects');
    expect(paths.autoBackupSiteDir).toBe('/data/auto-backups/site');
    expect(paths.tmpDir).toBe('/data/tmp');
  });
});

describe('initDataDirs', () => {
  it('creates all persistent directories', () => {
    const paths = initDataDirs(dataDir);
    const directories = [
      paths.dbDir,
      paths.storageDir,
      paths.avatarsDir,
      paths.releasesDir,
      paths.sourcesDir,
      paths.autoBackupsDir,
      paths.autoBackupProjectsDir,
      paths.autoBackupSiteDir,
      paths.tmpDir,
    ];

    for (const directory of directories) {
      expect(statSync(directory).isDirectory()).toBe(true);
    }
  });

  it('cleans leftover files in tmp on startup while keeping persistent files', () => {
    const paths = initDataDirs(dataDir);
    const leftover = path.join(paths.tmpDir, 'stale-build');
    const storedFile = path.join(paths.storageDir, 'keep.txt');
    writeFileSync(leftover, 'stale');
    writeFileSync(storedFile, 'keep');

    initDataDirs(dataDir);

    expect(existsSync(leftover)).toBe(false);
    expect(statSync(paths.tmpDir).isDirectory()).toBe(true);
    expect(existsSync(storedFile)).toBe(true);
  });
});
