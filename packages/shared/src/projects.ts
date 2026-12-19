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
  description: z.string().trim().max(300, '项目描述不能超过 300 个字符').optional(),
});

export const deleteProjectSchema = z.object({
  confirmName: z.string().trim().min(1, '请输入完整项目名称').max(60, '项目名称不能超过 60 个字符'),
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

export const fontNameSchema = z
  .string()
  .trim()
  .min(1, '请填写字体名称')
  .max(80, '字体名称不能超过 80 个字符')
  .regex(
    /^[^\u0000-\u001f"'\\;{}<>]+$/,
    '字体名称不能包含引号、反斜杠、分号、花括号或尖括号',
  );

export const baseClassSchema = z
  .string()
  .trim()
  .min(1, '请填写基础 Class')
  .max(64, '基础 Class 不能超过 64 个字符')
  .regex(/^[A-Za-z_][A-Za-z0-9_-]*$/, '基础 Class 仅支持字母、数字、下划线和连字符，且需以字母或下划线开头');

export const classPrefixSchema = z
  .string()
  .trim()
  .min(1, '请填写图标 Class 前缀')
  .max(64, '图标 Class 前缀不能超过 64 个字符')
  .regex(
    /^[A-Za-z_][A-Za-z0-9_-]*$/,
    '图标 Class 前缀仅支持字母、数字、下划线和连字符，且需以字母或下划线开头',
  );

export function normalizeFontDir(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return '';
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || trimmed.includes('\\')) {
    return null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null;
  }
  const segments = trimmed.split('/');
  if (segments[segments.length - 1] === '') {
    segments.pop();
  }
  if (segments.length === 0) {
    return null;
  }
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      return null;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment)) {
      return null;
    }
  }
  return `${segments.join('/')}/`;
}

export const fontDirSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeFontDir(value);
  if (normalized === null) {
    ctx.addIssue({
      code: 'custom',
      message: '字体目录仅支持包内相对路径（如 fonts/、assets/fonts/），不能包含绝对路径、外部地址、反斜杠或 ..',
    });
    return z.NEVER;
  }
  return normalized;
});

export const fontFileNameSchema = z
  .string()
  .trim()
  .min(1, '请填写字体文件名主体')
  .max(80, '字体文件名主体不能超过 80 个字符')
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    '字体文件名主体只能包含字母、数字、点、下划线和连字符，且需以字母或数字开头',
  );

export const fontFormatSchema = z.enum(['woff2', 'woff', 'ttf']);

const FONT_FORMAT_ORDER = ['woff2', 'woff', 'ttf'] as const;

export const fontConfigSchema = z.object({
  fontName: fontNameSchema,
  baseClass: baseClassSchema,
  prefix: classPrefixSchema,
  fontDir: fontDirSchema,
  fileName: fontFileNameSchema,
  formats: z
    .array(fontFormatSchema)
    .max(3, '输出字体格式数量不合法')
    .transform((formats) => FONT_FORMAT_ORDER.filter((format) => formats.includes(format))),
});

export type FontConfigInput = z.infer<typeof fontConfigSchema>;

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type DeleteProjectInput = z.infer<typeof deleteProjectSchema>;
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

export interface ProjectPreviewIcon {
  slug: string;
  displayName: string;
  svg: string;
  preserveColor: boolean;
}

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
  latestReleaseVersion?: string | null;
  latestReleasePublishedAt?: number | null;
  previewIcons?: ProjectPreviewIcon[];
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
