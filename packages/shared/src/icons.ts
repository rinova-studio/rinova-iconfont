import { pinyin } from 'pinyin-pro';
import { z } from 'zod';
import zhIconDict from './dict/zh-icon-dict.json' with { type: 'json' };

export const iconSlugSchema = z
  .string()
  .trim()
  .min(1, '请填写英文标识')
  .max(64, '英文标识不能超过 64 个字符')
  .regex(
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,
    '英文标识必须以小写字母开头，仅包含小写字母、数字和单个连字符，且不能以连字符结尾',
  );

export const iconModeSchema = z.enum(['font', 'svg-only']);

export const iconKeywordsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, '关键词不能为空')
      .max(30, '单个关键词不能超过 30 个字符'),
  )
  .max(20, '关键词不能超过 20 个')
  .transform((keywords) => Array.from(new Set(keywords)))
  .optional();

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

export const importAnalyzeSchema = z.object({
  svg: z.string().min(1, '请提供 SVG 源码').max(2_000_000, 'SVG 内容过大'),
  fileName: z.string().trim().max(255, '文件名不能超过 255 个字符').optional(),
  slug: iconSlugSchema.optional(),
});

export const importCommitSchema = z.object({
  svg: z.string().min(1, '请提供 SVG 源码').max(2_000_000, 'SVG 内容过大'),
  slug: iconSlugSchema,
  displayName: z.preprocess(
    emptyToUndefined,
    z.string().trim().max(40, '显示名称不能超过 40 个字符').optional(),
  ),
  keywords: iconKeywordsSchema,
  groupId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  fileName: z.string().trim().max(255, '文件名不能超过 255 个字符').optional(),
  replaceExisting: z.boolean().optional(),
  confirmHistoryReuse: z.boolean().optional(),
  allowDuplicateGraphic: z.boolean().optional(),
});

export const batchImportAnalyzeSchema = z.object({
  items: z
    .array(importAnalyzeSchema)
    .min(1, '至少提供一项待分析内容')
    .max(500, '单次最多分析 500 项'),
});

export const importBatchItemSchema = importCommitSchema.extend({
  skip: z.boolean().optional(),
});

export const importBatchCommitSchema = z.object({
  items: z
    .array(importBatchItemSchema)
    .min(1, '至少提供一项导入内容')
    .max(500, '单次最多导入 500 项'),
});

export const monochromeConfirmSchema = z.object({
  expectedVersion: z.number().int().min(1, 'expectedVersion 必须为正整数'),
});

export const setIconModeSchema = z.object({
  mode: iconModeSchema,
  expectedVersion: z.number().int().min(1, 'expectedVersion 必须为正整数'),
});

export const listIconsQuerySchema = z.object({
  q: z.preprocess(
    emptyToUndefined,
    z.string().trim().max(100, '搜索关键词不能超过 100 个字符').optional(),
  ),
  groupId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  page: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1, '页码必须大于 0').default(1),
  ),
  pageSize: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1, '每页数量必须大于 0').max(100, '每页数量不能超过 100').default(24),
  ),
});

export type ImportAnalyzeInput = z.infer<typeof importAnalyzeSchema>;
export type ImportCommitInput = z.infer<typeof importCommitSchema>;
export type ImportBatchItemInput = z.infer<typeof importBatchItemSchema>;
export type ListIconsQuery = z.infer<typeof listIconsQuerySchema>;
export type MonochromeConfirmInput = z.infer<typeof monochromeConfirmSchema>;
export type SetIconModeInput = z.infer<typeof setIconModeSchema>;

export interface MonochromePreview {
  previewSvg: string;
  isMulticolor: boolean;
  monochromeStale: boolean;
}

export type IconMode = 'font' | 'svg-only';
export type IconSourceKind =
  | 'local_file'
  | 'paste'
  | 'iconify'
  | 'custom_url'
  | 'local_json'
  | 'local_zip';

export interface IconTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
}

export const DEFAULT_TRANSFORM: IconTransform = {
  scale: 100,
  offsetX: 0,
  offsetY: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
};

export interface IconSourceMeta {
  kind: IconSourceKind;
  sourceName: string;
  collectionName?: string;
  originalId?: string;
  author?: string;
  license: string;
  licenseUrl?: string;
  sourceUrl?: string;
}

export interface IconItem {
  id: string;
  projectId: string;
  groupId: string | null;
  slug: string;
  displayName: string;
  keywords: string[];
  mode: IconMode;
  unicode: number | null;
  isMulticolor: boolean;
  originalSvg: string;
  monochromeSvg: string | null;
  monochromeStale: boolean;
  transform: IconTransform;
  sourceMeta: IconSourceMeta;
  version: number;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedAt: number;
  createdAt: number;
}

export interface IconListResponse {
  icons: IconItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface SlugHistoryInfo {
  slug: string;
  lastUnicode: number | null;
  lastMode: IconMode;
  lastSvg: string;
  fate: 'deleted' | 'renamed';
  renamedToSlug: string | null;
  recordedByName: string;
  recordedAt: number;
}

export interface ImportDuplicateGraphicInfo {
  existingIcons: IconItem[];
  batchIndices: number[];
}

export interface ImportAnalysis {
  sanitizedSvg: string;
  viewBox: string;
  suggestedSlug: string | null;
  suggestedDisplayName: string | null;
  slugAvailable: boolean | null;
  isMulticolor: boolean;
  mode: IconMode;
  candidateSlug: string | null;
  slugConflict: { existingIcon: IconItem } | null;
  batchSlugConflict: { indices: number[]; count: number } | null;
  duplicateGraphic: ImportDuplicateGraphicInfo | null;
  historyReuse: SlugHistoryInfo | null;
}

export interface ImportBatchAnalysisItem {
  index: number;
  fileName: string | null;
  ok: boolean;
  error?: { code: string; message: string };
  analysis?: ImportAnalysis;
}

export type ImportSkipReason =
  | 'USER_SKIPPED'
  | 'SLUG_CONFLICT'
  | 'DUPLICATE_GRAPHIC'
  | 'HISTORY_REUSE_UNCONFIRMED';

export interface ImportDuplicateRef {
  id?: string;
  slug: string;
  displayName: string;
  scope: 'project' | 'batch';
}

export interface ImportBatchCommitResultItem {
  index: number;
  status: 'created' | 'replaced' | 'skipped';
  reason?: ImportSkipReason;
  message?: string;
  icon?: IconItem;
  existingIcon?: IconItem;
  history?: SlugHistoryInfo;
  duplicateOf?: ImportDuplicateRef[];
}

export interface ImportBatchCommitResponse {
  results: ImportBatchCommitResultItem[];
  icons: IconItem[];
}

function baseFileName(fileName: string): string {
  const segments = fileName.split(/[\\/]/);
  return (segments[segments.length - 1] ?? '').trim();
}

export function suggestDisplayNameFromFileName(fileName: string): string | null {
  const base = baseFileName(fileName).replace(/\.svg$/i, '').trim();
  if (!base) {
    return null;
  }
  return base.slice(0, 40);
}

const ICON_DICT = zhIconDict as Record<string, string>;
const ICON_DICT_ENTRIES = Object.entries(ICON_DICT).sort(
  (left, right) => right[0].length - left[0].length,
);

function isCjkCharacter(char: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(char);
}

function matchDictionaryAt(text: string, index: number): [string, string] | null {
  for (const entry of ICON_DICT_ENTRIES) {
    if (text.startsWith(entry[0], index)) {
      return entry;
    }
  }
  return null;
}

function normalizeSlugParts(value: string): string | null {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || !iconSlugSchema.safeParse(slug).success) {
    return null;
  }
  return slug;
}

function translateFileNameBase(base: string): string {
  const exact = ICON_DICT[base];
  if (exact) {
    return exact;
  }
  const tokens: string[] = [];
  let index = 0;
  while (index < base.length) {
    const dictMatch = matchDictionaryAt(base, index);
    if (dictMatch) {
      tokens.push(dictMatch[1]);
      index += dictMatch[0].length;
      continue;
    }
    const char = base[index]!;
    if (isCjkCharacter(char)) {
      let end = index + 1;
      while (
        end < base.length &&
        isCjkCharacter(base[end]!) &&
        !matchDictionaryAt(base, end)
      ) {
        end += 1;
      }
      const run = base.slice(index, end);
      tokens.push(pinyin(run, { toneType: 'none', separator: '-', type: 'string' }));
      index = end;
      continue;
    }
    if (/[a-zA-Z0-9]/.test(char)) {
      let end = index + 1;
      while (end < base.length && /[a-zA-Z0-9]/.test(base[end]!)) {
        end += 1;
      }
      tokens.push(base.slice(index, end).toLowerCase());
      index = end;
      continue;
    }
    index += 1;
  }
  return tokens.join('-');
}

export function suggestSlugFromFileName(fileName: string): string | null {
  const base = baseFileName(fileName)
    .replace(/\.svg$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!base) {
    return null;
  }
  return normalizeSlugParts(translateFileNameBase(base));
}
