import { z } from 'zod';
import { aiQuantitySchema, aiTopicSchema } from './ai-intent.js';

// 阶段诊断只允许有限枚举和非负整数，不混入自由文本、异常对象及模型原文。
const n = z.number().int().nonnegative();
const issue = z.enum(['frame', 'empty', 'not_object', 'json_syntax', 'unclosed_fence', 'duplicate_key', 'schema',
    'unsafe_text', 'options', 'scope', 'count_evidence', 'count_disagreement', 'count_range', 'size', 'prefix',
    'candidate_shape', 'candidate_duplicate', 'svg_check', 'region', 'unchanged', 'network']);
export const aiDebugStepSchema = z.object({
  at: n,
  phase: z.enum(['request', 'headers', 'first_text', 'parse', 'decision', 'validate', 'recheck', 'summary', 'result']),
  task: z.enum(['summary', 'reply', 'chat', 'recheck', 'scope', 'topic', 'source', 'verify', 'edit', 'generate', 'test']).optional(),
  protocol: z.enum(['openai', 'openai-compatible', 'anthropic', 'ollama']).optional(),
  modelCalls: n, generationCalls: n, requested: n, accepted: n, rejected: n,
  estimatedInput: n.optional(), estimatedBody: n.optional(), estimatedReasoning: n.optional(),
  outputLimit: n.optional(), contextLimit: n.optional(), sharedBudget: z.boolean().optional(),
  sharedAssumed: z.boolean().optional(), retained: n.optional(), firstTextMs: n.optional(),
  idleLimit: n.optional(), progressCount: n.optional(), lastProgress: n.optional(),
  cost: z.number().nonnegative().optional(), currency: z.enum(['USD', 'CNY', 'EUR']).optional(),
  summaryFailure: z.enum(['format', 'interrupted', 'invalid', 'provider', 'safety', 'effort_incompatible', 'capability',
    'rate_limit', 'balance', 'context_limit', 'output_limit', 'idle_timeout', 'refused']).optional(),
  compression: z.enum(['summary', 'fallback']).optional(), through: n.optional(),
  recovery: z.enum(['reply_lines', 'reply_tail', 'plain_reply']).optional(),
  duration: n.optional(), target: n.optional(),
  limitSource: z.enum(['context_plan', 'output_plan', 'provider', 'finish', 'first_text', 'idle']).optional(),
  textOffset: n.optional(),
  evidence: z.enum(['trailing', 'mixed_candidates', 'markup', 'private', 'embedded', 'empty']).optional(),
  callFrames: n.optional(), publicFrames: n.optional(), publicChars: n.optional(), terminal: z.boolean().optional(),
  frames: n, upstreamStatus: n.optional(), budget: n.optional(),
  cacheRead: n.optional(), cacheWrite: n.optional(), noCache: n.optional(),
  inputTokens: n.optional(), outputTokens: n.optional(), reasoningTokens: n.optional(),
  stop: z.enum(['stop', 'end_turn', 'stop_sequence', 'length', 'max_tokens', 'refusal', 'content_filter', 'other']).optional(),
  action: z.enum(['respond', 'reply', 'clarify', 'unsupported', 'generate', 'edit', 'ask_count']).optional(),
  topicReview: z.enum(['missing', 'conflict']).optional(),
  sourceReview: z.enum(['missing', 'namesake', 'answer']).optional(),
  topic: aiTopicSchema.optional(), quantity: aiQuantitySchema.optional(), count: n.max(4).optional(),
  encoding: z.enum(['json', 'fenced_json', 'text', 'markdown']).optional(),
  firstIssue: issue.optional(),
  issue: issue.optional(),
  field: z.enum(['root', 'historyTurns', 'action', 'source', 'count', 'quantity', 'currentUserConfirmed', 'reply', 'summary', 'options', 'candidates', 'svg', 'name']).optional(),
  position: n.optional(), index: n.optional(),
}).strict();
export type AiDebugStep = z.infer<typeof aiDebugStepSchema>;

// 与常规诊断分离，仅限当前显式请求公开输出的瞬时流。范围均以 UTF-16 代码单元计。
const call = {
  call: n.min(1).max(8),
  task: z.enum(['summary', 'reply', 'chat', 'recheck', 'scope', 'topic', 'source', 'verify', 'generate', 'edit']),
};
export const aiDebugOutputSchema = z.discriminatedUnion('state', [
  z.object({ ...call, state: z.enum(['protected', 'oversize']) }).strict(),
  z.object({
    ...call, state: z.literal('available'),
    chunks: z.array(z.string().min(1)).max(2097152),
    input: z.object({
      kind: z.enum(['json', 'fenced_json', 'text', 'markdown', 'wrapper']),
      start: n, end: n,
    }).strict().optional(),
    position: n.optional(),
    syntax: z.enum(['control', 'escape', 'unicode', 'string', 'key', 'colon', 'separator',
      'extra', 'end', 'number', 'token']).optional(),
  }).strict(),
]).refine(output => {
  if (output.state !== 'available') return true;
  const length = output.chunks.reduce((n, s) => n + s.length, 0);
  const { input, position } = output;
  return length <= 2097152 && (!input || (input.start <= input.end && input.end <= length)) &&
    (position === undefined || (!!input && position <= input.end - input.start));
});
export type AiDebugOutput = z.infer<typeof aiDebugOutputSchema>;

export const svgRuleSchema = z.enum([
  'accepted', 'missing_svg', 'missing_name', 'unclosed', 'secret', 'bytes', 'unsafe',
  'SVG_PARSE_ERROR', 'MULTIPLE_SVGS_NOT_ALLOWED', 'UNSAFE_SVG_CONTENT', 'EMPTY_SVG_CANVAS',
  'viewbox', 'empty_geometry', 'primitives', 'path_length', 'outline', 'path',
  'outline_element', 'outline_attribute', 'outline_style', 'outline_reference', 'outline_dimension',
  'outline_transform', 'outline_path', 'outline_stroke', 'outline_empty',
  'bounds', 'non_finite', 'empty_outline', 'duplicate', 'unchanged', 'region', 'unknown',
]);
export const svgElementSchema = z.enum(['svg', 'g', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect',
  'use', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'filter', 'other']);
export const svgAttributeSchema = z.enum(['stroke-dasharray', 'stroke-dashoffset', 'stroke-width', 'vector-effect',
  'stroke', 'fill', 'class', 'style', 'transform', 'd', 'x', 'y', 'cx', 'cy', 'rx', 'ry', 'r', 'width', 'height',
  'x1', 'x2', 'y1', 'y2', 'clip-rule', 'clip-path', 'filter', 'mask', 'href', 'xlink:href', 'other']);
export const aiSvgCheckSchema = z.object({
  call: n, index: n, source: z.enum(['candidate', 'canvas', 'edit', 'retained']),
  rule: svgRuleSchema, repaired: z.boolean().optional(),
  actual: z.union([z.number(), z.array(z.number()).max(4)]).optional(),
  min: z.number().optional(), max: z.number().optional(),
  tag: svgElementSchema.optional(), attribute: svgAttributeSchema.optional(), element: n.optional(), pathOffset: n.optional(),
  offset: n.optional(), path: n.optional(), point: n.optional(), axis: z.enum(['x', 'y']).optional(),
}).strict();
export type AiSvgCheck = z.infer<typeof aiSvgCheckSchema>;
export type SvgRule = AiSvgCheck['rule'];

export const aiDebugRequestSchema = z.object({
  ...call, model: z.string().max(512),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(1048576) }).strict()).max(17).optional(),
  outputField: z.enum(['max_tokens', 'max_completion_tokens', 'options.num_predict']).optional(),
  budget: n.optional(), stream: z.literal(true), includeUsage: z.literal(true).optional(), format: z.literal('json').optional(),
  effortField: z.enum(['thinking.type', 'output_config.effort', 'think', 'reasoning_effort']).optional(),
  effort: z.union([z.enum(['low', 'medium', 'high', 'disabled', 'none']), z.literal(false)]).optional(),
}).strict();
export type AiDebugRequest = z.infer<typeof aiDebugRequestSchema>;
