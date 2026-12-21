import { z } from 'zod';

export const aiServiceModeSchema = z.enum(['cloud', 'local', 'custom']);
export type AiServiceMode = z.infer<typeof aiServiceModeSchema>;

export const aiProviderSchema = z.enum(['openai', 'anthropic', 'ollama', 'openai-compatible']);
export type AiProvider = z.infer<typeof aiProviderSchema>;

export const aiTestStatusSchema = z.enum(['untested', 'passed', 'failed']);
export type AiTestStatus = z.infer<typeof aiTestStatusSchema>;

export interface AiEndpointPreset {
  id: string;
  label: string;
  mode: AiServiceMode;
  provider: AiProvider;
  baseUrl: string;
  requiresApiKey: boolean;
}

export const AI_ENDPOINT_PRESETS: readonly AiEndpointPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI 官方',
    mode: 'cloud',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude) 官方',
    mode: 'cloud',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    requiresApiKey: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini (OpenAI 兼容)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresApiKey: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek (深度求索)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresApiKey: true,
  },
  {
    id: 'dashscope',
    label: '阿里云百炼 / 通义千问 (DashScope)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    requiresApiKey: true,
  },
  {
    id: 'zhipu',
    label: '智谱 AI (BigModel / GLM)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    requiresApiKey: true,
  },
  {
    id: 'moonshot',
    label: 'Moonshot / Kimi (月之暗面)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    requiresApiKey: true,
  },
  {
    id: 'volcengine',
    label: '火山引擎方舟 (豆包 Ark)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    requiresApiKey: true,
  },
  {
    id: 'siliconflow',
    label: '硅基流动 (SiliconFlow)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    requiresApiKey: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
    requiresApiKey: true,
  },
  {
    id: 'groq',
    label: 'Groq',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresApiKey: true,
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    requiresApiKey: true,
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.minimax.chat/v1',
    requiresApiKey: true,
  },
  {
    id: 'ollama',
    label: 'Ollama 本机',
    mode: 'local',
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    requiresApiKey: false,
  },
  {
    id: 'lmstudio',
    label: 'LM Studio 本机',
    mode: 'local',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:1234/v1',
    requiresApiKey: false,
  },
  {
    id: 'vllm',
    label: 'vLLM 本机',
    mode: 'local',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:8000/v1',
    requiresApiKey: false,
  },
  {
    id: 'localai',
    label: 'LocalAI 本机',
    mode: 'local',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:8080/v1',
    requiresApiKey: false,
  },
] as const;

export const aiListModelsSchema = z.object({
  mode: aiServiceModeSchema,
  provider: aiProviderSchema,
  baseUrl: z
    .string()
    .trim()
    .min(1, '请填写服务地址')
    .max(500, '服务地址不能超过 500 个字符')
    .refine(
      (value) => /^https?:\/\//i.test(value),
      '服务地址必须以 http:// 或 https:// 开头',
    ),
  apiKey: z.string().max(500, '密钥长度过长').optional(),
  clearApiKey: z.boolean().optional(),
});

export type AiListModelsInput = z.infer<typeof aiListModelsSchema>;

export interface AiModelOption {
  id: string;
  name?: string;
  ownedBy?: string;
}

export interface AiListModelsResponse {
  models: AiModelOption[];
  fetchedAt: number;
}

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

const reasoningEffortSchema = z.enum(['low', 'medium', 'high']);
export type ReasoningEffort = z.infer<typeof reasoningEffortSchema>;

export interface AiStatusResponse {
  reasoningEfforts?: ReasoningEffort[];
  enabled: boolean;
  mode: AiServiceMode;
  provider: AiProvider;
  model: string;
}

export const aiGenerateSchema = z.object({
  reasoningEffort: reasoningEffortSchema.optional(),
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
