import { describe, expect, it } from 'vitest';
import {
  collectFolderSvgFiles,
  extractCommonRootFolder,
  extractDroppedEntries,
  formatFolderSelectionSummary,
  isIgnoredSystemEntry,
  isSvgFileName,
  normalizeRelativePath,
} from '@src/web/utils/svg-import-files';

function makeFile(name: string, content = '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>', relativePath?: string): File {
  const file = new File([content], name, { type: name.endsWith('.svg') ? 'image/svg+xml' : 'text/plain' });
  if (relativePath !== undefined) {
    Object.defineProperty(file, 'webkitRelativePath', {
      value: relativePath,
      configurable: true,
    });
  }
  return file;
}

describe('svg-import-files', () => {
  it('recognizes .svg extensions case-insensitively and normalizes relative paths', () => {
    expect(isSvgFileName('home.svg')).toBe(true);
    expect(isSvgFileName('Arrow.SVG')).toBe(true);
    expect(isSvgFileName('icon.png')).toBe(false);

    expect(normalizeRelativePath('\\icons\\sub\\home.svg', 'home.svg')).toBe('icons/sub/home.svg');
    expect(normalizeRelativePath('./icons//a.svg', 'a.svg')).toBe('icons/a.svg');
    expect(normalizeRelativePath('', 'fallback.svg')).toBe('fallback.svg');
  });

  it('ignores OS junk files and metadata directories', () => {
    expect(isIgnoredSystemEntry('icons/.DS_Store')).toBe(true);
    expect(isIgnoredSystemEntry('icons/Thumbs.db')).toBe(true);
    expect(isIgnoredSystemEntry('icons/._home.svg')).toBe(true);
    expect(isIgnoredSystemEntry('__MACOSX/icons/home.svg')).toBe(true);
    expect(isIgnoredSystemEntry('icons/.git/objects/a.svg')).toBe(true);
    expect(isIgnoredSystemEntry('icons/outline/home.svg')).toBe(false);
  });

  it('extracts a common root folder only when every path shares the same root', () => {
    expect(extractCommonRootFolder(['pack/a.svg', 'pack/sub/b.svg'])).toBe('pack');
    expect(extractCommonRootFolder(['pack-a/a.svg', 'pack-b/b.svg'])).toBeNull();
    expect(extractCommonRootFolder(['a.svg'])).toBeNull();
  });

  it('collects nested SVG files deterministically, ignores system files, and counts non-SVG files', () => {
    const files = [
      makeFile('icon-10.svg', '<svg/>', 'brand-icons/icon-10.svg'),
      makeFile('.DS_Store', '', 'brand-icons/.DS_Store'),
      makeFile('._icon-2.svg', 'binary', 'brand-icons/._icon-2.svg'),
      makeFile('README.md', '# icons', 'brand-icons/README.md'),
      makeFile('home.SVG', '<svg/>', 'brand-icons/outline/home.SVG'),
      makeFile('icon-2.svg', '<svg/>', 'brand-icons/icon-2.svg'),
      makeFile('home.svg', '<svg/>', 'brand-icons/solid/home.svg'),
      makeFile('preview.png', 'png', 'brand-icons/preview.png'),
      makeFile('ghost.svg', '<svg/>', 'brand-icons/.git/ghost.svg'),
    ];

    const result = collectFolderSvgFiles(files);
    expect(result.folderName).toBe('brand-icons');
    expect(result.totalSvgCount).toBe(4);
    expect(result.skippedNonSvgCount).toBe(2);
    expect(result.overflowCount).toBe(0);
    expect(result.entries.map((entry) => entry.relativePath)).toEqual([
      'brand-icons/icon-2.svg',
      'brand-icons/icon-10.svg',
      'brand-icons/outline/home.SVG',
      'brand-icons/solid/home.svg',
    ]);
    expect(formatFolderSelectionSummary(result)).toEqual({
      tone: 'info',
      message: '已从文件夹「brand-icons」载入 4 个 SVG 文件（已忽略 2 个非 SVG 文件）',
    });
  });

  it('reports warning summary when a folder contains no SVG files', () => {
    const result = collectFolderSvgFiles([
      makeFile('notes.txt', 'hi', 'docs/notes.txt'),
      makeFile('.DS_Store', '', 'docs/.DS_Store'),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.folderName).toBe('docs');
    expect(result.totalSvgCount).toBe(0);
    expect(result.skippedNonSvgCount).toBe(1);
    expect(formatFolderSelectionSummary(result)).toEqual({
      tone: 'warn',
      message: '文件夹「docs」中未找到 .svg 文件',
    });
  });

  it('caps collected SVG files to remaining batch capacity and reports overflow', () => {
    const files = [
      makeFile('a.svg', '<svg/>', 'set/a.svg'),
      makeFile('b.svg', '<svg/>', 'set/b.svg'),
      makeFile('c.svg', '<svg/>', 'set/c.svg'),
    ];

    const partial = collectFolderSvgFiles(files, { existingCount: 498, maxBatch: 500 });
    expect(partial.entries.map((entry) => entry.fileName)).toEqual(['a.svg', 'b.svg']);
    expect(partial.overflowCount).toBe(1);
    expect(formatFolderSelectionSummary(partial, 500)).toEqual({
      tone: 'warn',
      message: '已从文件夹「set」载入 2 个 SVG 文件（超出单次 500 项上限，未载入其余 1 个）',
    });

    const full = collectFolderSvgFiles(files, { existingCount: 500, maxBatch: 500 });
    expect(full.entries).toEqual([]);
    expect(full.overflowCount).toBe(3);
    expect(formatFolderSelectionSummary(full, 500)).toEqual({
      tone: 'warn',
      message: '已达到单次导入上限（500 项），请先导入或移除部分待导入项',
    });
  });

  it('recursively reads dropped directories including multi-chunk readEntries batches', async () => {
    const fileA = makeFile('a.svg');
    const fileB = makeFile('b.svg');
    const directFile = makeFile('direct.svg');

    let rootCalls = 0;
    const subDirEntry = {
      isFile: false,
      isDirectory: true,
      name: 'nested',
      createReader() {
        let called = false;
        return {
          readEntries(cb: (entries: unknown[]) => void) {
            if (!called) {
              called = true;
              cb([
                {
                  isFile: true,
                  isDirectory: false,
                  name: 'b.svg',
                  fullPath: '/pack/nested/b.svg',
                  file(done: (f: File) => void) {
                    done(fileB);
                  },
                },
              ]);
              return;
            }
            cb([]);
          },
        };
      },
    };

    const rootDirEntry = {
      isFile: false,
      isDirectory: true,
      name: 'pack',
      createReader() {
        return {
          readEntries(cb: (entries: unknown[]) => void) {
            rootCalls += 1;
            if (rootCalls === 1) {
              cb([
                {
                  isFile: true,
                  isDirectory: false,
                  name: 'a.svg',
                  fullPath: '/pack/a.svg',
                  file(done: (f: File) => void) {
                    done(fileA);
                  },
                },
              ]);
              return;
            }
            if (rootCalls === 2) {
              cb([subDirEntry]);
              return;
            }
            cb([]);
          },
        };
      },
    };

    const directFileEntry = {
      isFile: true,
      isDirectory: false,
      name: 'direct.svg',
      fullPath: '/direct.svg',
      file(done: (f: File) => void) {
        done(directFile);
      },
    };

    const fakeDataTransfer = {
      items: [
        { webkitGetAsEntry: () => rootDirEntry },
        { webkitGetAsEntry: () => directFileEntry },
      ],
      files: [],
    } as unknown as DataTransfer;

    const extracted = await extractDroppedEntries(fakeDataTransfer);
    expect(extracted.hasDirectories).toBe(true);
    expect(extracted.directFiles).toEqual([directFile]);
    expect(extracted.folderFiles).toEqual([
      { file: fileA, relativePath: 'pack/a.svg' },
      { file: fileB, relativePath: 'pack/nested/b.svg' },
    ]);
  });

  it('falls back to dataTransfer.files when webkitGetAsEntry is unavailable', async () => {
    const direct = makeFile('plain.svg');
    const fakeDataTransfer = {
      items: [],
      files: [direct],
    } as unknown as DataTransfer;

    const extracted = await extractDroppedEntries(fakeDataTransfer);
    expect(extracted.hasDirectories).toBe(false);
    expect(extracted.directFiles).toEqual([direct]);
    expect(extracted.folderFiles).toEqual([]);
  });
});
