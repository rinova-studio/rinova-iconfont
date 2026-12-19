import { z } from 'zod';
import type { IconMode, IconSourceMeta, IconTransform } from './icons.js';
import type { FontConfig, FontFormat } from './projects.js';
import {
  releaseVersionSchema,
  type InvalidReferenceItem,
  type RecommendedVersion,
  type ReleaseChangeItem,
  type ReleaseConfigChangeItem,
  type ReleaseDiffResult,
} from './releases.js';

export const publishReleaseSchema = z.object({
  expectedDraftRevision: z.number().int().min(0, 'expectedDraftRevision 必须为非负整数'),
  version: releaseVersionSchema,
  notes: z.string().trim().max(1000, '更新说明不能超过 1000 个字符').optional(),
  confirmedBreaking: z.boolean().optional(),
});

export type PublishReleaseInput = z.infer<typeof publishReleaseSchema>;

export const releaseDetailQuerySchema = z.object({
  q: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(100, '搜索关键词不能超过 100 个字符').optional(),
  ),
  page: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().int().min(1, '页码必须大于 0').default(1),
  ),
  pageSize: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().int().min(1, '每页数量必须大于 0').max(500, '每页数量不能超过 500').default(24),
  ),
});

export type ReleaseDetailQuery = z.infer<typeof releaseDetailQuerySchema>;

const releaseIconIdSchema = z.string().min(1, '版本图标 ID 不能为空');
const MAX_RELEASE_SELECTION = 10_000;

export const releaseIconSelectionSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('ids'),
    ids: z
      .array(releaseIconIdSchema)
      .min(1, '至少选择一个图标')
      .max(MAX_RELEASE_SELECTION, `单次最多选择 ${MAX_RELEASE_SELECTION} 个图标`)
      .transform((ids) => Array.from(new Set(ids))),
  }),
  z.object({
    mode: z.literal('complement'),
    filter: z
      .object({
        q: z.preprocess(
          (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
          z.string().trim().max(100, '搜索关键词不能超过 100 个字符').optional(),
        ),
        groupName: z.preprocess(
          (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
          z.string().trim().min(1).max(30).optional(),
        ),
      })
      .optional(),
    excludeIds: z
      .array(releaseIconIdSchema)
      .max(MAX_RELEASE_SELECTION, `排除的图标不能超过 ${MAX_RELEASE_SELECTION} 个`)
      .optional()
      .transform((ids) => Array.from(new Set(ids ?? []))),
  }),
]);

export type ReleaseIconSelection = z.infer<typeof releaseIconSelectionSchema>;

export const releaseSvgExportSchema = z.object({
  selection: releaseIconSelectionSchema,
  variant: z.enum(['adjusted', 'original']).default('adjusted'),
});

export type ReleaseSvgExportInput = z.infer<typeof releaseSvgExportSchema>;

export interface ReleaseSummary {
  id: string;
  projectId: string;
  version: string;
  seqNo: number;
  notes: string;
  publisherId: string | null;
  publisherName: string;
  publishedAt: number;
  fontConfig: FontConfig;
  fontFormats: FontFormat[];
  iconCount: number;
  fontIconCount: number;
  svgOnlyCount: number;
  zipFileName: string;
  zipSha256: string;
  zipSize: number;
}

export interface ReleaseDetail extends ReleaseSummary {
  changes: ReleaseChangeItem[];
  configChanges: ReleaseConfigChangeItem[];
  breakingChanges: InvalidReferenceItem[];
}

export interface ReleaseIconItem {
  id: string;
  releaseId: string;
  draftIconId: string;
  slug: string;
  displayName: string;
  keywords: string[];
  groupName: string | null;
  mode: IconMode;
  unicode: number | null;
  unicodeLabel: string | null;
  className: string | null;
  isMulticolor: boolean;
  originalSvg: string;
  monochromeSvg: string | null;
  transform: IconTransform;
  sourceMeta: IconSourceMeta;
  lastModifiedByName: string | null;
  lastModifiedAt: number;
}

export interface ReleasePreviewResponse {
  draftRevision: number;
  recommendedVersion: RecommendedVersion;
  latestRelease: ReleaseSummary | null;
  diff: ReleaseDiffResult;
}

export interface ReleaseListResponse {
  releases: ReleaseSummary[];
}

export interface ReleaseDetailResponse {
  release: ReleaseDetail;
  icons: ReleaseIconItem[];
  iconsTotal: number;
  iconsPage: number;
  iconsPageSize: number;
  iconsTotalPages: number;
}

export interface ReleasePublishResponse {
  release: ReleaseDetail;
}
