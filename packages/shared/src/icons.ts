import { z } from 'zod';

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
export type ListIconsQuery = z.infer<typeof listIconsQuerySchema>;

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

export interface ImportAnalysis {
  sanitizedSvg: string;
  viewBox: string;
  suggestedSlug: string | null;
  suggestedDisplayName: string | null;
  slugAvailable: boolean | null;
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

export function suggestSlugFromFileName(fileName: string): string | null {
  const base = baseFileName(fileName).replace(/\.svg$/i, '');
  const slug = base
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || !iconSlugSchema.safeParse(slug).success) {
    return null;
  }
  return slug;
}
