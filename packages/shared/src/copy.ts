import { z } from 'zod';
import { iconSlugSchema, type IconItem, type IconMode, type SlugHistoryInfo } from './icons.js';

export const copySourceTypeSchema = z.enum(['draft', 'release']);
export type CopySourceType = z.infer<typeof copySourceTypeSchema>;

export const copyIconSourceItemSchema = z
  .object({
    clientKey: z.string().trim().min(1).max(160).optional(),
    sourceProjectId: z.string().trim().min(1, '请指定来源项目'),
    sourceType: copySourceTypeSchema,
    sourceReleaseId: z.string().trim().min(1).optional(),
    sourceIconId: z.string().trim().min(1, '请指定来源图标'),
    slug: iconSlugSchema.optional(),
    expectedSourceUpdatedAt: z.number().int().nonnegative().optional(),
    expectedSourceHash: z.string().trim().max(128).optional(),
  })
  .refine(
    (item) => item.sourceType !== 'release' || Boolean(item.sourceReleaseId),
    { message: '从已发布版本复制时必须指定版本号' },
  );

export type CopyIconSourceItem = z.infer<typeof copyIconSourceItemSchema>;

export const copyAnalyzeSchema = z.object({
  items: z
    .array(copyIconSourceItemSchema)
    .min(1, '至少选择一枚图标')
    .max(200, '单次最多复制 200 枚图标'),
});

export type CopyAnalyzeInput = z.infer<typeof copyAnalyzeSchema>;

export const copyCommitItemSchema = copyIconSourceItemSchema.extend({
  skip: z.boolean().optional(),
  allowDuplicateGraphic: z.boolean().optional(),
  confirmHistoryReuse: z.boolean().optional(),
});

export type CopyCommitItemInput = z.infer<typeof copyCommitItemSchema>;

export const copyCommitSchema = z.object({
  items: z
    .array(copyCommitItemSchema)
    .min(1, '至少选择一枚图标')
    .max(200, '单次最多复制 200 枚图标'),
});

export type CopyCommitInput = z.infer<typeof copyCommitSchema>;

export type CopyConflictKind =
  | 'ready'
  | 'same_project'
  | 'source_missing'
  | 'source_changed'
  | 'slug_conflict'
  | 'batch_slug_conflict'
  | 'history_slug'
  | 'duplicate_graphic'
  | 'unsafe_svg'
  | 'target_archived';

export interface CopyAnalyzeItemResult {
  index: number;
  clientKey?: string;
  sourceProjectId: string;
  sourceProjectName: string;
  sourceType: CopySourceType;
  sourceReleaseId: string | null;
  sourceReleaseVersion: string | null;
  sourceIconId: string;
  sourceSlug: string;
  targetSlug: string;
  displayName: string;
  mode: IconMode;
  previewSvg: string;
  preserveColor: boolean;
  sourceHash: string;
  sourceUpdatedAt: number;
  license: string;
  sourceName: string;
  status: CopyConflictKind;
  message: string;
  slugHistory?: SlugHistoryInfo;
  duplicateOf?: Array<{ id: string; slug: string; displayName: string }>;
}

export interface CopyAnalyzeResponse {
  targetProjectId: string;
  targetProjectName: string;
  targetArchived: boolean;
  readyCount: number;
  pendingCount: number;
  items: CopyAnalyzeItemResult[];
}

export interface CopyCommitItemResult {
  index: number;
  clientKey?: string;
  sourceProjectId: string;
  sourceIconId: string;
  targetSlug: string;
  status: 'created' | 'skipped' | 'failed';
  icon?: IconItem;
  code?: string;
  message?: string;
}

export interface CopyCommitResponse {
  targetProjectId: string;
  targetProjectName: string;
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  results: CopyCommitItemResult[];
}
