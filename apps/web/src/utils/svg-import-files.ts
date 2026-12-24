export const MAX_IMPORT_BATCH_ITEMS = 500;

export interface FolderFileInput {
  file: File;
  relativePath?: string;
}

export interface CollectedSvgEntry {
  file: File;
  fileName: string;
  relativePath: string;
}

export interface FolderCollectResult {
  entries: CollectedSvgEntry[];
  folderName: string | null;
  totalSvgCount: number;
  skippedNonSvgCount: number;
  overflowCount: number;
}

export interface FolderSelectionNotice {
  tone: 'info' | 'warn';
  message: string;
}

export interface DroppedFilesResult {
  directFiles: File[];
  folderFiles: FolderFileInput[];
  hasDirectories: boolean;
}

const IGNORED_DIRECTORY_SEGMENTS = new Set(['__macosx', '.git', '.svn', '.hg']);
const IGNORED_SYSTEM_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

export function isSvgFileName(name: string): boolean {
  return name.trim().toLowerCase().endsWith('.svg');
}

export function normalizeRelativePath(rawPath: string | undefined, fallbackName: string): string {
  const normalized = (rawPath ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .trim();
  return normalized || fallbackName.trim();
}

export function isIgnoredSystemEntry(relativePath: string): boolean {
  const segments = relativePath.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return true;
  }
  const fileName = segments[segments.length - 1]!;
  const lowerFileName = fileName.toLowerCase();
  if (fileName.startsWith('._') || IGNORED_SYSTEM_FILES.has(lowerFileName)) {
    return true;
  }
  for (let index = 0; index < segments.length - 1; index += 1) {
    if (IGNORED_DIRECTORY_SEGMENTS.has(segments[index]!.toLowerCase())) {
      return true;
    }
  }
  return false;
}

export function extractCommonRootFolder(paths: readonly string[]): string | null {
  let root: string | null = null;
  for (const path of paths) {
    const slashIndex = path.indexOf('/');
    if (slashIndex <= 0) {
      return null;
    }
    const candidate = path.slice(0, slashIndex).trim();
    if (!candidate) {
      return null;
    }
    if (root === null) {
      root = candidate;
    } else if (root !== candidate) {
      return null;
    }
  }
  return root;
}

function getInputRelativePath(input: File | FolderFileInput): { file: File; relativePath: string } {
  if ('file' in input) {
    const raw =
      input.relativePath ??
      (input.file as File & { webkitRelativePath?: string }).webkitRelativePath;
    return {
      file: input.file,
      relativePath: normalizeRelativePath(raw, input.file.name),
    };
  }
  const raw = (input as File & { webkitRelativePath?: string }).webkitRelativePath;
  return {
    file: input,
    relativePath: normalizeRelativePath(raw, input.name),
  };
}

function compareRelativePaths(left: string, right: string): number {
  const primary = left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
  if (primary !== 0) {
    return primary;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

export function collectFolderSvgFiles(
  inputs: readonly (File | FolderFileInput)[],
  options: { existingCount?: number; maxBatch?: number } = {},
): FolderCollectResult {
  const maxBatch = options.maxBatch ?? MAX_IMPORT_BATCH_ITEMS;
  const existingCount = Math.max(0, options.existingCount ?? 0);
  const allNonSystemPaths: string[] = [];
  const svgEntries: CollectedSvgEntry[] = [];
  let skippedNonSvgCount = 0;

  for (const input of inputs) {
    const { file, relativePath } = getInputRelativePath(input);
    if (isIgnoredSystemEntry(relativePath)) {
      continue;
    }
    allNonSystemPaths.push(relativePath);
    if (!isSvgFileName(file.name)) {
      skippedNonSvgCount += 1;
      continue;
    }
    svgEntries.push({
      file,
      fileName: file.name,
      relativePath,
    });
  }

  svgEntries.sort((left, right) => compareRelativePaths(left.relativePath, right.relativePath));

  const remaining = Math.max(0, maxBatch - existingCount);
  const entries = svgEntries.slice(0, remaining);
  const overflowCount = Math.max(0, svgEntries.length - entries.length);

  return {
    entries,
    folderName: extractCommonRootFolder(allNonSystemPaths),
    totalSvgCount: svgEntries.length,
    skippedNonSvgCount,
    overflowCount,
  };
}

export function formatFolderSelectionSummary(
  result: FolderCollectResult,
  maxBatch = MAX_IMPORT_BATCH_ITEMS,
): FolderSelectionNotice {
  if (result.totalSvgCount === 0) {
    return {
      tone: 'warn',
      message: result.folderName
        ? `文件夹「${result.folderName}」中未找到 .svg 文件`
        : '所选文件夹中未找到 .svg 文件',
    };
  }

  if (result.entries.length === 0 && result.overflowCount > 0) {
    return {
      tone: 'warn',
      message: `已达到单次导入上限（${maxBatch} 项），请先导入或移除部分待导入项`,
    };
  }

  const prefix = result.folderName
    ? `已从文件夹「${result.folderName}」载入 ${result.entries.length} 个 SVG 文件`
    : `已从文件夹载入 ${result.entries.length} 个 SVG 文件`;
  const details: string[] = [];
  if (result.skippedNonSvgCount > 0) {
    details.push(`已忽略 ${result.skippedNonSvgCount} 个非 SVG 文件`);
  }
  if (result.overflowCount > 0) {
    details.push(`超出单次 ${maxBatch} 项上限，未载入其余 ${result.overflowCount} 个`);
  }

  return {
    tone: result.overflowCount > 0 ? 'warn' : 'info',
    message: details.length > 0 ? `${prefix}（${details.join('；')}）` : prefix,
  };
}

interface DropEntryLike {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly name: string;
  readonly fullPath?: string;
}

interface DropFileEntryLike extends DropEntryLike {
  readonly isFile: true;
  file(
    successCallback: (file: File) => void,
    errorCallback?: (error: unknown) => void,
  ): void;
}

interface DropDirectoryReaderLike {
  readEntries(
    successCallback: (entries: DropEntryLike[]) => void,
    errorCallback?: (error: unknown) => void,
  ): void;
}

interface DropDirectoryEntryLike extends DropEntryLike {
  readonly isDirectory: true;
  createReader(): DropDirectoryReaderLike;
}

function readEntryFile(entry: DropFileEntryLike): Promise<File | null> {
  return new Promise((resolve) => {
    entry.file(
      (file) => resolve(file),
      () => resolve(null),
    );
  });
}

function readAllDirectoryEntries(reader: DropDirectoryReaderLike): Promise<DropEntryLike[]> {
  return new Promise((resolve) => {
    const collected: DropEntryLike[] = [];
    const readNext = (): void => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(collected);
            return;
          }
          collected.push(...batch);
          readNext();
        },
        () => resolve(collected),
      );
    };
    readNext();
  });
}

async function collectDirectoryFiles(
  entry: DropEntryLike,
  parentPath: string,
  output: FolderFileInput[],
): Promise<void> {
  const currentPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await readEntryFile(entry as DropFileEntryLike);
    if (file) {
      output.push({
        file,
        relativePath: normalizeRelativePath(entry.fullPath || currentPath, file.name),
      });
    }
    return;
  }
  if (entry.isDirectory) {
    if (IGNORED_DIRECTORY_SEGMENTS.has(entry.name.toLowerCase())) {
      return;
    }
    const children = await readAllDirectoryEntries((entry as DropDirectoryEntryLike).createReader());
    for (const child of children) {
      await collectDirectoryFiles(child, currentPath, output);
    }
  }
}

export async function extractDroppedEntries(
  dataTransfer: DataTransfer | null,
): Promise<DroppedFilesResult> {
  if (!dataTransfer) {
    return { directFiles: [], folderFiles: [], hasDirectories: false };
  }

  const items = Array.from(dataTransfer.items ?? []);
  const rawEntries: DropEntryLike[] = [];
  for (const item of items) {
    const getAsEntry = (item as DataTransferItem & { webkitGetAsEntry?: () => DropEntryLike | null })
      .webkitGetAsEntry;
    if (typeof getAsEntry === 'function') {
      const entry = getAsEntry.call(item);
      if (entry) {
        rawEntries.push(entry);
      }
    }
  }

  if (rawEntries.length === 0) {
    return {
      directFiles: Array.from(dataTransfer.files ?? []),
      folderFiles: [],
      hasDirectories: false,
    };
  }

  const directFiles: File[] = [];
  const folderFiles: FolderFileInput[] = [];
  let hasDirectories = false;

  for (const entry of rawEntries) {
    if (entry.isDirectory) {
      hasDirectories = true;
      await collectDirectoryFiles(entry, '', folderFiles);
    } else if (entry.isFile) {
      const file = await readEntryFile(entry as DropFileEntryLike);
      if (file) {
        directFiles.push(file);
      }
    }
  }

  return { directFiles, folderFiles, hasDirectories };
}
