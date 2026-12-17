import { z } from 'zod';

export const projectNameSchema = z
  .string()
  .trim()
  .min(1, '请填写项目名称')
  .max(60, '项目名称不能超过 60 个字符');

export const projectSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, '请填写项目标识')
  .max(48, '项目标识不能超过 48 个字符')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    '项目标识仅支持小写字母、数字和单个连字符，首尾不能为连字符',
  );

export const createProjectSchema = z.object({
  name: projectNameSchema,
  slug: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    projectSlugSchema.optional(),
  ),
  description: z.string().trim().max(300, '项目描述不能超过 300 个字符').optional(),
});

export const updateProjectSchema = z.object({
  name: projectNameSchema,
});

export const listProjectsQuerySchema = z.object({
  q: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(100, '搜索关键词不能超过 100 个字符').optional(),
  ),
  status: z.enum(['active', 'archived']).optional(),
});

export const groupNameSchema = z
  .string()
  .trim()
  .min(1, '请填写分组名称')
  .max(30, '分组名称不能超过 30 个字符');

export const createGroupSchema = z.object({
  name: groupNameSchema,
});

export const updateGroupSchema = z.object({
  name: groupNameSchema,
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

export type ProjectStatus = 'active' | 'archived';
export type DraftStatus = 'empty' | 'unreleased' | 'synced' | 'changed';
export type FontFormat = 'woff2' | 'woff' | 'ttf';

export interface FontConfig {
  fontName: string;
  baseClass: string;
  prefix: string;
  fontDir: string;
  fileName: string;
  formats: FontFormat[];
}

export const DEFAULT_FONT_CONFIG: FontConfig = {
  fontName: 'iconfont',
  baseClass: 'iconfont',
  prefix: 'icon-',
  fontDir: 'fonts/',
  fileName: 'iconfont',
  formats: ['woff2', 'woff', 'ttf'],
};

export interface ProjectSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  creatorId: string | null;
  creatorName: string;
  status: ProjectStatus;
  isPublishing: boolean;
  draftRevision: number;
  iconCount: number;
  latestReleaseId: string | null;
  releaseCount: number;
  draftStatus: DraftStatus;
  fontConfig: FontConfig;
  createdAt: number;
  updatedAt: number;
}

export type ProjectDetail = ProjectSummary;

export interface GroupItem {
  id: string;
  projectId: string;
  name: string;
  sortOrder: number;
  iconCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface GroupsResponse {
  groups: GroupItem[];
  ungroupedCount: number;
}
