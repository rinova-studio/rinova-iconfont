import { z } from 'zod';
import type { IconMode, ProjectPreviewIcon, ProjectStatus } from './index.js';

export const homeGalleryQuerySchema = z.object({
  q: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(100, '搜索关键词不能超过 100 个字符').optional(),
  ),
  status: z.enum(['all', 'active', 'archived']).optional().default('all'),
});

export type HomeGalleryQuery = z.infer<typeof homeGalleryQuerySchema>;

export interface HomeGalleryIconPreview extends ProjectPreviewIcon {
  id: string;
  mode: IconMode;
  unicode: number | null;
  matched?: boolean;
}

export interface HomeGalleryProjectItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: ProjectStatus;
  latestReleaseId: string;
  latestReleaseVersion: string;
  latestReleasePublishedAt: number;
  releaseCount: number;
  iconCount: number;
  fontIconCount: number;
  svgOnlyCount: number;
  prefix: string;
  baseClass: string;
  previewIcons: HomeGalleryIconPreview[];
  matchedIcons: HomeGalleryIconPreview[];
  matchedByProject: boolean;
}

export interface HomeGalleryResponse {
  projects: HomeGalleryProjectItem[];
  stats: {
    publishedProjectCount: number;
    activeProjectCount: number;
    archivedProjectCount: number;
    totalPublishedIcons: number;
  };
}
