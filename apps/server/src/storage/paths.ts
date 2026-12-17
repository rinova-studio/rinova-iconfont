import fs from 'node:fs';
import path from 'node:path';

export interface DataPaths {
  root: string;
  dbDir: string;
  dbFile: string;
  storageDir: string;
  avatarsDir: string;
  releasesDir: string;
  sourcesDir: string;
  autoBackupsDir: string;
  autoBackupProjectsDir: string;
  autoBackupSiteDir: string;
  tmpDir: string;
}

export function getDataPaths(dataDir: string): DataPaths {
  const root = path.resolve(dataDir);
  const dbDir = path.join(root, 'db');
  const storageDir = path.join(root, 'storage');
  const autoBackupsDir = path.join(root, 'auto-backups');

  return {
    root,
    dbDir,
    dbFile: path.join(dbDir, 'rinova.db'),
    storageDir,
    avatarsDir: path.join(storageDir, 'avatars'),
    releasesDir: path.join(storageDir, 'releases'),
    sourcesDir: path.join(storageDir, 'sources'),
    autoBackupsDir,
    autoBackupProjectsDir: path.join(autoBackupsDir, 'projects'),
    autoBackupSiteDir: path.join(autoBackupsDir, 'site'),
    tmpDir: path.join(root, 'tmp'),
  };
}

export function initDataDirs(dataDir: string): DataPaths {
  const paths = getDataPaths(dataDir);
  const directories = [
    paths.root,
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
    fs.mkdirSync(directory, { recursive: true });
  }

  fs.rmSync(paths.tmpDir, { recursive: true, force: true });
  fs.mkdirSync(paths.tmpDir, { recursive: true });

  return paths;
}
