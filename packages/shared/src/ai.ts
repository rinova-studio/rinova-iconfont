import { z } from 'zod';

export const aiServiceModeSchema = z.enum(['cloud', 'local', 'custom']);
export type AiServiceMode = z.infer<typeof aiServiceModeSchema>;

export const aiProviderSchema = z.enum(['openai', 'anthropic', 'ollama', 'openai-compatible']);
export type AiProvider = z.infer<typeof aiProviderSchema>;

export const aiTestStatusSchema = z.enum(['untested', 'passed', 'failed']);
export type AiTestStatus = z.infer<typeof aiTestStatusSchema>;

export const aiConfigUpdateSchema = z.object({
  mode: aiServiceModeSchema,
  provider: aiProviderSchema,
  baseUrl: z
    .string()
    .trim()
    .min(1, '请填写接口地址')
    .max(500, '接口地址不能超过 500 个字符')
    .refine(
      (value) => /^https?:\/\//i.test(value),
      '接口地址必须以 http:// 或 https:// 开头',
    ),
  model: z
    .string()
    .trim()
    .min(1, '请填写模型名称')
    .max(120, '模型名称不能超过 120 个字符'),
  apiKey: z.string().max(500, '密钥长度过长').optional(),
  clearApiKey: z.boolean().optional(),
});

export type AiConfigUpdateInput = z.infer<typeof aiConfigUpdateSchema>;

export const aiConfigToggleSchema = z.object({
  enabled: z.boolean(),
});

export type AiConfigToggleInput = z.infer<typeof aiConfigToggleSchema>;

export interface AiConfigSummary {
  enabled: boolean;
  mode: AiServiceMode;
  provider: AiProvider;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  lastTestStatus: AiTestStatus;
  lastTestedAt: number | null;
  lastTestMessage: string | null;
  updatedAt: number | null;
}

export interface AiTestResult {
  connected: boolean;
  svgCompliant: boolean;
  ok: boolean;
  message: string;
  sampleSvg?: string;
  testedAt: number;
}

export interface AiStatusResponse {
  enabled: boolean;
  mode: AiServiceMode;
  provider: AiProvider;
  model: string;
}

export const aiGenerateSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(2, '请描述要生成的图标用途和风格')
    .max(400, '图标描述不能超过 400 个字符'),
  style: z.string().trim().max(120, '风格说明不能超过 120 个字符').optional(),
  count: z.coerce.number().int().min(1).max(4).default(4),
  projectId: z.string().trim().min(1).optional(),
  referenceIconId: z.string().trim().min(1).optional(),
});

export type AiGenerateInput = z.infer<typeof aiGenerateSchema>;

export interface AiCandidate {
  id: string;
  name: string;
  suggestedSlug: string;
  svg: string;
  pathLength: number;
  repaired: boolean;
}

export interface AiGenerateResponse {
  candidates: AiCandidate[];
  requestedCount: number;
  rejectedCount: number;
  rejectedReasons: string[];
  usedReference: boolean;
}

export const aiRegionSelectionSchema = z.object({
  x: z.number().min(0).max(24),
  y: z.number().min(0).max(24),
  width: z.number().min(1).max(24),
  height: z.number().min(1).max(24),
});

export type AiRegionSelection = z.infer<typeof aiRegionSelectionSchema>;

export const aiEditRegionSchema = z.object({
  svg: z.string().min(1, '请提供当前画板 SVG').max(200_000, 'SVG 内容过大'),
  selection: aiRegionSelectionSchema,
  prompt: z
    .string()
    .trim()
    .min(2, '请描述选区内的修改要求')
    .max(400, '修改描述不能超过 400 个字符'),
});

export type AiEditRegionInput = z.infer<typeof aiEditRegionSchema>;

export interface AiEditRegionResponse {
  svg: string;
  repaired: boolean;
  summary: string;
}
