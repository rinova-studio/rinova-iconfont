import { z } from 'zod';
import { aiQuantitySchema } from './ai-intent.js';

// 诊断只允许有限枚举和非负整数，禁止自由文本、异常对象及模型原文进入消息流。
const n = z.number().int().nonnegative();
export const aiDebugStepSchema = z.object({
  at: n,
  phase: z.enum(['request', 'headers', 'first_text', 'parse', 'decision', 'validate', 'result']),
  task: z.enum(['chat', 'verify', 'edit', 'generate', 'test']).optional(),
  protocol: z.enum(['openai', 'openai-compatible', 'anthropic', 'ollama']).optional(),
  modelCalls: n, generationCalls: n, requested: n, accepted: n, rejected: n,
  frames: n, upstreamStatus: n.optional(), budget: n.optional(),
  inputTokens: n.optional(), outputTokens: n.optional(), reasoningTokens: n.optional(),
  stop: z.enum(['stop', 'end_turn', 'stop_sequence', 'length', 'max_tokens', 'other']).optional(),
  action: z.enum(['reply', 'clarify', 'unsupported', 'generate', 'edit', 'ask_count']).optional(),
  quantity: aiQuantitySchema.optional(), count: n.max(4).optional(),
  encoding: z.enum(['json', 'fenced_json', 'markdown']).optional(),
  issue: z.enum(['frame', 'empty', 'not_object', 'json_syntax', 'unclosed_fence', 'duplicate_key', 'schema',
    'unsafe_text', 'options', 'scope', 'count_evidence', 'count_disagreement', 'count_range', 'size', 'prefix',
    'candidate_shape', 'candidate_duplicate', 'svg_check', 'region', 'unchanged', 'network']).optional(),
  field: z.enum(['root', 'action', 'count', 'quantity', 'currentUserConfirmed', 'reply', 'summary', 'options', 'candidates', 'svg', 'name']).optional(),
  position: n.optional(), index: n.optional(),
}).strict();
export type AiDebugStep = z.infer<typeof aiDebugStepSchema>;
