import { z } from 'zod';
import type { FontConfig, IconMode, ProjectStatus } from './index.js';
import type {
  InvalidReferenceItem,
  ReleaseChangeItem,
  ReleaseConfigChangeItem,
} from './releases.js';

export const createApiTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, '请填写令牌名称')
    .max(60, '令牌名称不能超过 60 个字符'),
  expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
});

export type CreateApiTokenInput = z.infer<typeof createApiTokenSchema>;

export interface ApiTokenItem {
  id: string;
  name: string;
  tokenPrefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  expiresAt: number | null;
}

export interface CreateApiTokenResponse {
  token: ApiTokenItem;
  plainToken: string;
}

export const mcpListLibrariesInputSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'active', 'archived']).optional().default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type McpListLibrariesInput = z.infer<typeof mcpListLibrariesInputSchema>;

export interface McpLibraryItem {
  projectId: string;
  name: string;
  slug: string;
  description: string;
  status: ProjectStatus;
  latestReleaseId: string;
  latestVersion: string;
  latestPublishedAt: number;
  iconCount: number;
  fontIconCount: number;
  svgOnlyCount: number;
}

export interface McpListLibrariesOutput {
  libraries: McpLibraryItem[];
  page: number;
  pageSize: number;
  total: number;
  hasNextPage: boolean;
}

export const mcpListReleasesInputSchema = z.object({
  library: z.string().trim().min(1, '请指定图标库 ID 或标识'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type McpListReleasesInput = z.infer<typeof mcpListReleasesInputSchema>;

export interface McpReleaseListItem {
  releaseId: string;
  version: string;
  seqNo: number;
  publishedAt: number;
  publisherName: string;
  notes: string | null;
  iconCount: number;
  fontIconCount: number;
  svgOnlyCount: number;
}

export interface McpListReleasesOutput {
  projectId: string;
  librarySlug: string;
  libraryName: string;
  status: ProjectStatus;
  releases: McpReleaseListItem[];
  page: number;
  pageSize: number;
  total: number;
  hasNextPage: boolean;
}

export const mcpGetReleaseInputSchema = z.object({
  library: z.string().trim().min(1, '请指定图标库 ID 或标识'),
  version: z.string().trim().min(1, '请指定发布版本 ID 或版本号'),
});

export type McpGetReleaseInput = z.infer<typeof mcpGetReleaseInputSchema>;

export interface McpGetReleaseOutput {
  projectId: string;
  librarySlug: string;
  libraryName: string;
  status: ProjectStatus;
  releaseId: string;
  version: string;
  seqNo: number;
  publishedAt: number;
  publisherName: string;
  notes: string | null;
  baseVersion: string | null;
  baseReleaseId: string | null;
  iconCount: number;
  fontIconCount: number;
  svgOnlyCount: number;
  fontConfig: FontConfig | null;
  hasFontArtifacts: boolean;
  usageGuide: {
    cssFile: string | null;
    fontFiles: string[];
    svgDir: string;
    sampleHtml: string | null;
    sampleSvgPath: string | null;
  };
  changes: {
    added: ReleaseChangeItem[];
    modified: ReleaseChangeItem[];
    deleted: ReleaseChangeItem[];
    configChanges: ReleaseConfigChangeItem[];
  };
  invalidReferences: InvalidReferenceItem[];
}

export const mcpSearchIconsInputSchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    library: z.string().trim().min(1).optional(),
    version: z.string().trim().min(1).optional(),
    status: z.enum(['all', 'active', 'archived']).optional().default('all'),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine(
    (data) => !data.version || Boolean(data.library),
    { message: '指定历史版本时必须同时指定图标库' },
  )
  .refine(
    (data) => Boolean(data.library) || Boolean(data.q && data.q.length > 0),
    { message: '跨库搜索时请提供关键词，或指定目标图标库后浏览' },
  );

export type McpSearchIconsInput = z.infer<typeof mcpSearchIconsInputSchema>;

export interface McpSearchIconItem {
  projectId: string;
  librarySlug: string;
  libraryName: string;
  libraryStatus: ProjectStatus;
  releaseId: string;
  version: string;
  iconId: string;
  slug: string;
  displayName: string;
  mode: IconMode;
  unicode: string | null;
  formats: Array<'font' | 'svg'>;
}

export interface McpSearchIconsOutput {
  icons: McpSearchIconItem[];
  page: number;
  pageSize: number;
  total: number;
  hasNextPage: boolean;
}

export const mcpGetIconsInputSchema = z.object({
  library: z.string().trim().min(1, '请指定图标库 ID 或标识'),
  version: z.string().trim().min(1, '请指定确切版本 ID 或版本号'),
  icons: z
    .array(z.string().trim().min(1))
    .min(1, '至少指定一枚图标标识')
    .max(50, '单次最多获取 50 枚图标'),
  variant: z.enum(['adjusted', 'original']).optional().default('adjusted'),
});

export type McpGetIconsInput = z.infer<typeof mcpGetIconsInputSchema>;

export interface McpIconDetailResult {
  requested: string;
  found: boolean;
  error?: string;
  icon?: {
    iconId: string;
    slug: string;
    displayName: string;
    mode: IconMode;
    svg: string;
    svgPath: string;
    className: string | null;
    htmlSnippet: string | null;
    unicode: string | null;
    source: {
      kind: string;
      sourceName: string;
      collectionName: string | null;
      originalId: string | null;
      author: string | null;
      license: string;
      licenseKnown: boolean;
      licenseUrl: string | null;
    };
  };
}

export interface McpGetIconsOutput {
  projectId: string;
  librarySlug: string;
  libraryName: string;
  libraryStatus: ProjectStatus;
  releaseId: string;
  version: string;
  variant: 'adjusted' | 'original';
  results: McpIconDetailResult[];
  missing: string[];
}

export const mcpDownloadReleaseInputSchema = z.object({
  library: z.string().trim().min(1, '请指定图标库 ID 或标识'),
  version: z.string().trim().min(1, '请指定确切版本 ID 或版本号'),
  includeBase64: z.boolean().optional().default(false),
});

export type McpDownloadReleaseInput = z.infer<typeof mcpDownloadReleaseInputSchema>;

export interface McpDownloadReleaseOutput {
  projectId: string;
  librarySlug: string;
  libraryName: string;
  releaseId: string;
  version: string;
  filename: string;
  size: number;
  sha256: string;
  downloadPath: string;
  downloadUrl: string | null;
  requiresAuth: true;
  savedToDisk: false;
  contentBase64?: string;
}
