import { pinyin } from 'pinyin-pro';
import { z } from 'zod';
import zhIconDict from './dict/zh-icon-dict.json' with { type: 'json' };
import { iconTransformSchema } from './transform.js';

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

export const importSourceMetaSchema = z.object({
  kind: z.enum(['iconify', 'custom_url', 'local_json', 'local_zip', 'ai']),
  sourceName: z.string().trim().min(1, '来源名称不能为空').max(120, '来源名称不能超过 120 个字符'),
  collectionName: z.string().trim().max(120, '图标集名称不能超过 120 个字符').optional(),
  originalId: z.string().trim().min(1, '原始标识不能为空').max(200, '原始标识不能超过 200 个字符').optional(),
  author: z.string().trim().max(120, '作者不能超过 120 个字符').optional(),
  license: z.string().trim().min(1, '许可信息不能为空').max(120, '许可信息不能超过 120 个字符'),
  licenseUrl: z.string().trim().max(500, '许可地址过长').optional(),
  sourceUrl: z.string().trim().max(500, '来源地址过长').optional(),
});

export type ImportSourceMetaInput = z.infer<typeof importSourceMetaSchema>;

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
  sourceMeta: importSourceMetaSchema.optional(),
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

export const expectedVersionSchema = z.object({
  expectedVersion: z.number().int().min(1, 'expectedVersion 必须为正整数'),
});

export const monochromeConfirmSchema = expectedVersionSchema;

export const deleteIconQuerySchema = z.object({
  expectedVersion: z.coerce.number().int().min(1, 'expectedVersion 必须为正整数'),
});

export const updateIconSchema = z
  .object({
    adjustment: z.object({
      transform: iconTransformSchema,
      svg: z.string().min(1).max(200000).optional(),
    }).optional(),
    slug: iconSlugSchema.optional(),
    displayName: z.string().trim().max(40, '显示名称不能超过 40 个字符').optional(),
    keywords: iconKeywordsSchema,
    groupId: z.preprocess(
      (value) => (value === undefined ? undefined : value === null || value === '' ? null : value),
      z.string().min(1).nullable().optional(),
    ),
    confirmHistoryReuse: z.boolean().optional(),
    expectedVersion: expectedVersionSchema.shape.expectedVersion,
  })
  .refine(
    (data) =>
      data.adjustment !== undefined ||
      data.slug !== undefined ||
      data.displayName !== undefined ||
      data.keywords !== undefined ||
      data.groupId !== undefined,
    { message: '至少提供一个要修改的字段' },
  );

export const replaceIconSchema = z.object({
  svg: z.string().min(1, '请提供 SVG 源码').max(2_000_000, 'SVG 内容过大'),
  fileName: z.string().trim().max(255, '文件名不能超过 255 个字符').optional(),
  expectedVersion: expectedVersionSchema.shape.expectedVersion,
});

export const transformIconSchema = z.object({
  transform: iconTransformSchema,
  expectedVersion: expectedVersionSchema.shape.expectedVersion,
});

export const transformResetSchema = expectedVersionSchema;

export const downloadSvgQuerySchema = z.object({
  variant: z.enum(['adjusted', 'original']).default('adjusted'),
});

export const setIconModeSchema = z.object({
  mode: iconModeSchema,
  expectedVersion: z.number().int().min(1, 'expectedVersion 必须为正整数'),
});

export const iconFilterSchema = z.object({
  q: z.preprocess(
    emptyToUndefined,
    z.string().trim().max(100, '搜索关键词不能超过 100 个字符').optional(),
  ),
  groupId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
});

export const listIconsQuerySchema = iconFilterSchema.extend({
  page: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1, '页码必须大于 0').default(1),
  ),
  pageSize: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1, '每页数量必须大于 0').max(500, '每页数量不能超过 500').default(24),
  ),
});

const batchIconIdSchema = z.string().min(1, '图标 ID 不能为空');
const MAX_BATCH_SELECTION = 10_000;

export const iconSelectionSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('ids'),
    ids: z
      .array(batchIconIdSchema)
      .min(1, '至少选择一个图标')
      .max(MAX_BATCH_SELECTION, `单次最多选择 ${MAX_BATCH_SELECTION} 个图标`)
      .transform((ids) => Array.from(new Set(ids))),
  }),
  z.object({
    mode: z.literal('complement'),
    filter: iconFilterSchema.optional(),
    excludeIds: z
      .array(batchIconIdSchema)
      .max(MAX_BATCH_SELECTION, `排除的图标不能超过 ${MAX_BATCH_SELECTION} 个`)
      .optional()
      .transform((ids) => Array.from(new Set(ids ?? []))),
  }),
]);

const nullableGroupIdSchema = z.preprocess(
  (value) => (value === undefined ? undefined : value === null || value === '' ? null : value),
  z.string().min(1, '分组 ID 不能为空').nullable(),
);

export const batchMoveGroupSchema = z.object({
  selection: iconSelectionSchema,
  groupId: nullableGroupIdSchema,
});

export const batchAddKeywordsSchema = z.object({
  selection: iconSelectionSchema,
  keywords: z
    .array(
      z
        .string()
        .trim()
        .min(1, '关键词不能为空')
        .max(30, '单个关键词不能超过 30 个字符'),
    )
    .min(1, '至少提供一个关键词')
    .max(20, '单次最多添加 20 个关键词')
    .transform((keywords) => Array.from(new Set(keywords))),
});

export const batchDeleteSchema = z.object({
  selection: iconSelectionSchema,
});

export const batchMonochromePreviewSchema = batchDeleteSchema;

export const batchMonochromeConfirmSchema = batchDeleteSchema;

export const draftSvgExportSchema = z.object({
  selection: iconSelectionSchema,
  variant: z.enum(['adjusted', 'original']).default('adjusted'),
});

export type ImportAnalyzeInput = z.infer<typeof importAnalyzeSchema>;
export type ImportCommitInput = z.infer<typeof importCommitSchema>;
export type ImportBatchItemInput = z.infer<typeof importBatchItemSchema>;
export type ListIconsQuery = z.infer<typeof listIconsQuerySchema>;
export type MonochromeConfirmInput = z.infer<typeof monochromeConfirmSchema>;
export type UpdateIconInput = z.infer<typeof updateIconSchema>;
export type ReplaceIconInput = z.infer<typeof replaceIconSchema>;
export type TransformIconInput = z.infer<typeof transformIconSchema>;
export type DownloadSvgVariant = z.infer<typeof downloadSvgQuerySchema>['variant'];
export type SetIconModeInput = z.infer<typeof setIconModeSchema>;
export type IconFilter = z.infer<typeof iconFilterSchema>;
export type IconSelection = z.infer<typeof iconSelectionSchema>;
export type BatchMoveGroupInput = z.infer<typeof batchMoveGroupSchema>;
export type BatchAddKeywordsInput = z.infer<typeof batchAddKeywordsSchema>;
export type BatchSelectionInput = z.infer<typeof batchDeleteSchema>;
export type DraftSvgExportInput = z.infer<typeof draftSvgExportSchema>;

export interface BatchMoveResult {
  total: number;
  updated: number;
  unchanged: number;
}

export interface BatchDeleteResult {
  total: number;
  deleted: number;
}

export interface BatchIconSummary {
  id: string;
  slug: string;
  displayName: string;
  groupId: string | null;
  mode: IconMode;
  unicode: number | null;
  className: string | null;
  isMulticolor: boolean;
  monochromeStale: boolean;
  version: number;
}

export interface BatchInvalidReference {
  iconId: string;
  slug: string;
  displayName: string;
  className: string;
  unicode: number | null;
  unicodeLabel: string | null;
}

export interface BatchDeletePreview {
  total: number;
  icons: BatchIconSummary[];
  invalidReferences: BatchInvalidReference[];
}

export interface BatchMonochromePreviewReadyItem {
  iconId: string;
  slug: string;
  displayName: string;
  status: 'ready';
  previewSvg: string;
  monochromeStale: boolean;
  hasMonochrome: boolean;
}

export interface BatchMonochromePreviewSkippedItem {
  iconId: string;
  slug: string;
  displayName: string;
  status: 'skipped';
  reason: 'NOT_MULTICOLOR';
  message: string;
}

export interface BatchMonochromePreviewFailedItem {
  iconId: string;
  slug: string;
  displayName: string;
  status: 'failed';
  reason: 'MONOCHROME_CONVERSION_FAILED';
  message: string;
}

export type BatchMonochromePreviewItem =
  | BatchMonochromePreviewReadyItem
  | BatchMonochromePreviewSkippedItem
  | BatchMonochromePreviewFailedItem;

export interface BatchMonochromePreviewResult {
  total: number;
  convertible: number;
  skipped: number;
  failed: number;
  items: BatchMonochromePreviewItem[];
}

export interface BatchMonochromeConfirmConfirmedItem {
  iconId: string;
  slug: string;
  displayName: string;
  status: 'confirmed';
  icon: IconItem;
}

export interface BatchMonochromeConfirmSkippedItem {
  iconId: string;
  slug: string;
  displayName: string;
  status: 'skipped';
  reason: 'NOT_MULTICOLOR';
  message: string;
}

export interface BatchMonochromeConfirmFailedItem {
  iconId: string;
  slug: string;
  displayName: string;
  status: 'failed';
  reason: 'MONOCHROME_CONVERSION_FAILED';
  message: string;
}

export type BatchMonochromeConfirmResultItem =
  | BatchMonochromeConfirmConfirmedItem
  | BatchMonochromeConfirmSkippedItem
  | BatchMonochromeConfirmFailedItem;

export interface BatchMonochromeConfirmResult {
  total: number;
  confirmed: number;
  skipped: number;
  failed: number;
  results: BatchMonochromeConfirmResultItem[];
}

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
  | 'local_zip'
  | 'ai';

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

// AI 候选的标识只用英文。优先采用模型给出的英文名，它其实是拼音或不合规时再查图标词典。
// 词典没有完全覆盖名称时返回 null，不拿拼音拼凑。
export function suggestEnglishSlug(name: string, proposed?: string): string | null {
  const given = proposed?.trim().toLowerCase() ?? '';
  const spelled = pinyin(name, { toneType: 'none', separator: '', type: 'string' }).toLowerCase().replace(/[^a-z0-9]/g, '');
  const isPinyin = [...name].some(isCjkCharacter) && given.replace(/-/g, '') === spelled;
  if (given.length <= 40 && !isPinyin && iconSlugSchema.safeParse(given).success) return given;
  const base = name.trim();
  for (let index = 0; index < base.length;) {
    const match = matchDictionaryAt(base, index);
    if (!match && isCjkCharacter(base[index]!)) return null;
    index += match?.[0].length ?? 1;
  }
  return normalizeSlugParts(translateFileNameBase(base));
}

const UNICODE_PREFIXED_PATTERN = /^(?:u\+|0x|\\u|\\x|\\|&#x)([0-9a-f]{4,6});?$/i;
const UNICODE_BARE_HEX_PATTERN = /^[0-9a-f]{4,6}$/i;
const UNICODE_BARE_DECIMAL_PATTERN = /^\d{4,7}$/;
const UNICODE_DECIMAL_ENTITY_PATTERN = /^&#(\d+);$/;

export function parseUnicodeQuery(value: string): number[] {
  const query = value.trim();
  if (!query) {
    return [];
  }
  const results = new Set<number>();
  const add = (code: number): void => {
    if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
      results.add(code);
    }
  };
  const prefixed = UNICODE_PREFIXED_PATTERN.exec(query);
  if (prefixed) {
    add(Number.parseInt(prefixed[1]!, 16));
    return Array.from(results);
  }
  const entity = UNICODE_DECIMAL_ENTITY_PATTERN.exec(query);
  if (entity) {
    add(Number(entity[1]));
    return Array.from(results);
  }
  if (UNICODE_BARE_HEX_PATTERN.test(query)) {
    add(Number.parseInt(query, 16));
  }
  if (UNICODE_BARE_DECIMAL_PATTERN.test(query)) {
    add(Number(query));
  }
  return Array.from(results);
}
