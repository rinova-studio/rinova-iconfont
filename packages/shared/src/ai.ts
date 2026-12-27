import { aiMemorySchema, aiViewSchema } from './ai-context.js';
import { svgRuleSchema } from './ai-debug.js';
import { AI_PROVIDER_CATALOG, type AiProviderCatalogEntry } from './ai-provider-catalog.js';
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

// 全量导出 Models.dev 目录中已兼容且含固定默认地址的服务商预设（不再限制 6 家）。
export const AI_CLOUD_PRESETS: readonly AiEndpointPreset[] = AI_PROVIDER_CATALOG.filter(
  (
    entry,
  ): entry is AiProviderCatalogEntry & {
    mode: AiServiceMode;
    provider: AiProvider;
    baseUrl: string;
    requiresApiKey: boolean;
  } =>
    entry.supported &&
    Boolean(entry.mode && entry.provider && entry.baseUrl) &&
    typeof entry.requiresApiKey === 'boolean',
).map((entry) => ({
  id: entry.id,
  label: entry.label,
  mode: entry.mode,
  provider: entry.provider,
  baseUrl: entry.baseUrl,
  requiresApiKey: entry.requiresApiKey,
}));

export const aiListModelsSchema = z.object({
  connectionId: z.string().min(1).optional(),
  mode: aiServiceModeSchema,
  provider: aiProviderSchema,
  baseUrl: z
    .string()
    .trim()
    .min(1, '请填写服务地址')
    .max(500, '服务地址不能超过 500 个字符')
    .refine((value) => /^https?:\/\//i.test(value), '服务地址必须以 http:// 或 https:// 开头'),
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
    .refine((value) => /^https?:\/\//i.test(value), '接口地址必须以 http:// 或 https:// 开头'),
  model: z.string().trim().min(1, '请填写模型名称').max(120, '模型名称不能超过 120 个字符'),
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

// 检测说明的固定开头，后台据此区分没连上、图标不合格和对话不可用。
export const AI_CHAT_TEST_FAILED = '对话检测未通过，';
export interface AiTestResult {
  connected: boolean;
  svgCompliant: boolean;
  // 图标合格后才检测对话，未检测时省略。
  chatCompliant?: boolean;
  ok: boolean;
  message: string;
  sampleSvg?: string;
  testedAt: number;
}

export const reasoningEffortSchema = z.enum(['off', 'low', 'medium', 'high']);
export type ReasoningEffort = z.infer<typeof reasoningEffortSchema>;

export interface AiStatusResponse {
  debugEnabled?: boolean;
  models?: AiChoice[];
  defaultKey?: string | null;
  connectionId?: string;
  reasoningEfforts?: ReasoningEffort[];
  enabled: boolean;
  mode: AiServiceMode;
  provider: AiProvider;
  model: string;
}

// 助手回复可能是长文，单独放宽。用户原话会原样保留到摘要中，仍沿用较短的上限。
export const AI_USER_MESSAGE_MAX = 2000;
export const AI_REPLY_MESSAGE_MAX = 8000;
export const aiChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z
    .string()
    .trim()
    .min(1, '对话内容不能为空')
    .max(AI_REPLY_MESSAGE_MAX, '单条对话内容不能超过 8000 个字符'),
}).refine(m => m.role === 'assistant' || m.content.length <= AI_USER_MESSAGE_MAX, {
  path: ['content'], message: '单条用户消息不能超过 2000 个字符',
});
export type AiChatMessage = z.infer<typeof aiChatMessageSchema>;

export const aiGenerateSchema = z.object({
  memory: aiMemorySchema.optional(),
  process: z.boolean().optional(),
  debug: z.boolean().optional(),
  debugOutput: z.boolean().optional(),
  modelKey: z.string().min(1).optional(),
  reasoningEffort: reasoningEffortSchema.optional(),
  prompt: z
    .string()
    .trim()
    .min(1, '请输入对话内容或图标描述')
    .max(400, '图标描述不能超过 400 个字符'),
  style: z.string().trim().max(120, '风格说明不能超过 120 个字符').optional(),
  count: z.number().int().min(1).max(4).optional(),
  repairRules: z.array(svgRuleSchema).max(32).optional(),
  singleRecovery: z.literal(true).optional(),
  command: z.enum(['choose-count', 'recover']).optional(),
  boundTurns: z.number().int().min(0).max(8).optional(),
  answer: z.string().trim().min(1).max(400).optional(),
  retained: z.array(z.string().min(1).max(65536)).max(3).optional(),
  chatOnly: z.boolean().optional(),
  projectId: z.string().trim().min(1).optional(),
  referenceIconId: z.string().trim().min(1).optional(),
  messages: z.array(aiChatMessageSchema).max(16, '上下文对话轮次过多').optional(),
}).refine(input => {
  if (input.command && (!input.count || input.chatOnly)) return false;
  return input.command === 'recover'
    ? !!input.retained && input.retained.length < input.count!
    : input.retained === undefined && !input.repairRules && !input.singleRecovery;
}, '确认或补缺参数无效');

export type AiGenerateInput = z.infer<typeof aiGenerateSchema>;

export interface AiCandidate {
  id: string;
  name: string;
  suggestedSlug: string;
  svg: string;
  feature?: string;
  pathLength: number;
  repaired: boolean;
}

export interface AiGenerateResponse {
  mode?: 'generate' | 'reply';
  decision?: import('./ai-intent.js').AiDecision;
  missingCount?: number;
  reply?: string;
  reasoning?: string;
  candidates: AiCandidate[];
  requestedCount: number;
  rejectedCount: number;
  rejectedReasons: string[];
  usedReference: boolean;
}

export const aiRegionSelectionSchema = z
  .object({
    x: z.number().min(0).max(24),
    y: z.number().min(0).max(24),
    width: z.number().min(1).max(24),
    height: z.number().min(1).max(24),
  })
  .refine((r) => r.x + r.width <= 24 && r.y + r.height <= 24, '选区超出画板');

export type AiRegionSelection = z.infer<typeof aiRegionSelectionSchema>;

export const aiEditRegionSchema = z.object({
  view: aiViewSchema.optional(),
  memory: aiMemorySchema.optional(),
  process: z.boolean().optional(),
  debug: z.boolean().optional(),
  debugOutput: z.boolean().optional(),
  chatOnly: z.boolean().optional(),
  modelKey: z.string().min(1).optional(),
  reasoningEffort: reasoningEffortSchema.optional(),
  svg: z.string().min(1, '请提供当前画板 SVG').max(200_000, 'SVG 内容过大'),
  selection: aiRegionSelectionSchema,
  prompt: z
    .string()
    .trim()
    .min(1, '请输入对话内容或图标修改要求')
    .max(400, '修改描述不能超过 400 个字符'),
  messages: z.array(aiChatMessageSchema).max(16, '上下文对话轮次过多').optional(),
});

export const aiEditIconSchema = aiEditRegionSchema.omit({ selection: true }).strict();
export type AiEditIconInput = z.infer<typeof aiEditIconSchema>;
export type AiEditRegionInput = z.infer<typeof aiEditRegionSchema>;

export interface AiEditRegionResponse {
  decision?: import('./ai-intent.js').AiDecision;
  mode?: 'edit' | 'reply';
  reply?: string;
  reasoning?: string;
  svg: string;
  repaired: boolean;
  summary: string;
}

export function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export const OPENAI_VERSIONED_PREFIX_RE = /(?:\/v\d+(?:alpha|beta)?(?:\/openai)?|\/openai)$/i;

export function resolveChatEndpoint(provider: AiProvider, baseUrl: string): string {
  const base = trimTrailingSlash(baseUrl);
  if (provider === 'anthropic') {
    if (base.endsWith('/messages')) {
      return base;
    }
    return /\/v\d+$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
  }
  if (provider === 'ollama') {
    return base.endsWith('/api/chat') ? base : `${base}/api/chat`;
  }
  if (base.endsWith('/chat/completions')) {
    return base;
  }
  return OPENAI_VERSIONED_PREFIX_RE.test(base)
    ? `${base}/chat/completions`
    : `${base}/v1/chat/completions`;
}

export interface AiChoice {
  instructionTokens?: Record<'create' | 'timeline' | 'canvas' | 'region' | 'discussion' | 'canvasDiscussion' | 'regionDiscussion', number>;
  reasoningReserve?: Record<ReasoningEffort | 'default', number>;
  contextLimit?: number;
  contextReference?: {
    provider: string; context: number; output?: number; updated?: string;
    match: 'endpoint' | 'publisher'; version: string;
  };
  key: string;
  connectionId: string;
  connectionName: string;
  displayName: string;
  model: string;
  mode: AiServiceMode;
  provider: AiProvider;
  reasoningEfforts: ReasoningEffort[];
  initial: ReasoningEffort | null;
}
export interface AiManagedModel {
  key: string;
  model: string;
  displayName: string;
  initial: ReasoningEffort | null;
  enabled: boolean;
  lastTestStatus: AiTestStatus;
  lastTestMessage: string | null;
  lastTestedAt: number | null;
}
export interface AiConnection {
  id: string;
  name: string;
  baseUrl: string;
  mode: AiServiceMode;
  provider: AiProvider;
  hasApiKey: boolean;
  models: AiManagedModel[];
}
export interface AiCatalog {
  revision: number;
  enabled: boolean;
  defaultKey: string | null;
  connections: AiConnection[];
}
const label = z.string().trim().min(1).max(120);
export const aiChangeSchema = z.discriminatedUnion('action', [
  aiListModelsSchema.extend({
    action: z.literal('connection'),
    name: label,
    confirmedKeyOrigin: z.string().optional(),
  }),
  z.object({
    action: z.literal('add'),
    connectionId: label,
    model: label,
    displayName: z.string().trim().max(120).optional(),
    initial: reasoningEffortSchema.nullable(),
  }),
  z.object({
    action: z.literal('edit'),
    key: label,
    displayName: label,
    initial: reasoningEffortSchema.nullable(),
  }),
  z.object({ action: z.literal('delete_model'), key: label }),
  z.object({ action: z.literal('delete_connection'), connectionId: label }),
  z.object({ action: z.literal('test'), key: label }),
  z.object({
    action: z.literal('enable'),
    key: label,
    enabled: z.boolean(),
    makeDefault: z.boolean().optional(),
  }),
  z.object({ action: z.literal('default'), key: label }),
  z.object({ action: z.literal('service'), enabled: z.boolean() }),
]);
export type AiChange = z.infer<typeof aiChangeSchema>;
export const aiMutationSchema = z.object({
  revision: z.number().int().nonnegative(),
  change: aiChangeSchema,
});
export function availableModels(catalog: AiCatalog): AiChoice[] {
  if (!catalog.enabled) return [];
  return catalog.connections.flatMap((c) =>
    c.models
      .filter(
        (m) => m.enabled && m.lastTestStatus === 'passed' && (c.hasApiKey || c.mode === 'local'),
      )
      .map((m) => ({
        key: m.key,
        model: m.model,
        displayName: m.displayName,
        initial: m.initial,
        connectionId: c.id,
        connectionName: c.name,
        mode: c.mode,
        provider: c.provider,
        reasoningEfforts: [...reasoningEffortSchema.options],
      })),
  );
}
