import type { IconifyCatalogItem } from './types.js';
import { AppError } from '../../errors.js';
import { SOURCE_ERROR_CODES } from './adapter.js';

export interface IconifyCollectionMetadataInput {
  prefix?: unknown;
  name?: unknown;
  total?: unknown;
  author?: { name?: unknown; url?: unknown } | null;
  license?: { title?: unknown; spdx?: unknown; url?: unknown } | null;
  samples?: unknown;
  height?: unknown;
  category?: unknown;
  tags?: unknown;
  palette?: unknown;
}

export interface NormalizedIconifyCollection {
  prefix: string;
  name: string;
  total: number | null;
  authorName: string;
  authorUrl: string | null;
  licenseTitle: string;
  licenseSpdx: string | null;
  licenseUrl: string | null;
  category: string | null;
  tags: string[];
  samples: string[];
  height: number | null;
  palette: boolean | null;
}

function readString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => readString(item))
    .filter((item): item is string => item !== null);
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

export function collectIconifyMetadataIssues(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return ['collection'];
  }
  const data = raw as IconifyCollectionMetadataInput;
  const issues: string[] = [];
  if (!readString(data.name)) {
    issues.push('name');
  }
  const author = data.author && typeof data.author === 'object' ? data.author : null;
  if (!author || !readString(author.name)) {
    issues.push('author.name');
  }
  const license = data.license && typeof data.license === 'object' ? data.license : null;
  if (!license || !readString(license.title)) {
    issues.push('license.title');
  }
  return issues;
}

export function normalizeIconifyCollection(
  prefix: string,
  raw: unknown,
): NormalizedIconifyCollection {
  const normalizedPrefix = readString(prefix);
  if (!normalizedPrefix) {
    throw new AppError(400, SOURCE_ERROR_CODES.SOURCE_INVALID_METADATA, 'Iconify 图标集前缀不能为空', {
      missingFields: ['prefix'],
    });
  }
  const issues = collectIconifyMetadataIssues(raw);
  if (issues.length > 0) {
    throw new AppError(
      400,
      SOURCE_ERROR_CODES.SOURCE_INVALID_METADATA,
      `Iconify 图标集 ${normalizedPrefix} 缺少必要元信息：${issues.join('、')}`,
      { missingFields: issues },
    );
  }
  const data = raw as IconifyCollectionMetadataInput;
  const author = data.author as { name?: unknown; url?: unknown };
  const license = data.license as { title?: unknown; spdx?: unknown; url?: unknown };
  return {
    prefix: normalizedPrefix,
    name: readString(data.name) as string,
    total: readNumber(data.total),
    authorName: readString(author.name) as string,
    authorUrl: readString(author.url),
    licenseTitle: readString(license.title) as string,
    licenseSpdx: readString(license.spdx),
    licenseUrl: readString(license.url),
    category: readString(data.category),
    tags: readStringArray(data.tags),
    samples: readStringArray(data.samples),
    height: readNumber(data.height),
    palette: readBoolean(data.palette),
  };
}

export function mapIconifyCatalogItem(
  prefix: string,
  raw: IconifyCollectionMetadataInput | null | undefined,
  source?: {
    id: string;
    enabled: boolean;
    localSynced: boolean;
    activeSnapshotVer: number;
  } | null,
): IconifyCatalogItem {
  const data = raw ?? {};
  const author =
    data.author && typeof data.author === 'object' ? data.author : null;
  const license =
    data.license && typeof data.license === 'object' ? data.license : null;
  const total = readNumber(data.total);
  return {
    prefix,
    name: readString(data.name) ?? prefix,
    total: total !== null ? Math.max(0, Math.trunc(total)) : 0,
    authorName: readString(author?.name) ?? '',
    authorUrl: readString(author?.url),
    licenseTitle: readString(license?.title),
    licenseSpdx: readString(license?.spdx),
    licenseUrl: readString(license?.url),
    category: readString(data.category),
    tags: readStringArray(data.tags),
    samples: readStringArray(data.samples),
    height: readNumber(data.height),
    palette: readBoolean(data.palette),
    sourceId: source?.id ?? null,
    enabled: source?.enabled ?? false,
    localSynced: source?.localSynced ?? false,
    activeSnapshotVer: source?.activeSnapshotVer ?? 0,
  };
}

export function assertIconifyMetadata(raw: unknown): void {
  const issues = collectIconifyMetadataIssues(raw);
  if (issues.length > 0) {
    throw new AppError(400, SOURCE_ERROR_CODES.SOURCE_INVALID_METADATA, 'Iconify 图标集元信息不完整', {
      missingFields: issues,
    });
  }
}
