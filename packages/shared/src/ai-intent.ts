import { z } from 'zod';

const labels = z.array(z.string().trim().min(1).max(32)).min(2).max(6);
const historyTurns = z.number().int().nonnegative().transform(n => Math.min(8, n)).optional();
export const aiTopicSchema = z.enum(['new', 'continue', 'refine', 'unclear']);
const counts = ['1 个', '2 个', '3 个', '4 个'] as const;

export const aiDecisionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count'), historyTurns, context: z.enum(['new', 'latest', 'continue', 'refine']).optional(), options: z.tuple([
    z.literal(counts[0]), z.literal(counts[1]), z.literal(counts[2]), z.literal(counts[3]),
  ]) }),
  z.object({ kind: z.literal('discussion'), options: labels }),
]);
export type AiDecision = z.infer<typeof aiDecisionSchema>;

export function quantityQuestion(count?: number | null, context?: 'new' | 'latest' | 'continue' | 'refine', historyTurns?: number): { reply: string; decision: AiDecision } {
  return {
    reply: count == null ? '这一轮画几个？'
      : count > 4 ? '单轮最多画 4 个，请调整数量后继续：'
      : '请选 1–4 个，或直接回复一个数量。',
    decision: { kind: 'count', ...(historyTurns != null ? { historyTurns } : {}), ...(context ? { context } : {}), options: [...counts] },
  };
}

// 动作只描述本轮模型输出，平台操作与补缺不属于模型协议。
const reply = z.string().trim().min(1).max(524288);
const discussion = { reply, options: labels.optional() };

export const aiQuantitySchema = z.enum(['explicit_candidates', 'subjects', 'dimensions', 'colors',
  'history', 'recommendation', 'default', 'ambiguous', 'conflict', 'unspecified', 'other']);
const countEvidence = z.object({
  quantity: aiQuantitySchema,
  count: z.number().finite().nullable(),
  currentUserConfirmed: z.boolean(),
}).strict();
// selfContained 表示只看最新消息就知道要画什么。为 false 时出图必须带上前文。
export const aiCountReviewSchema = countEvidence.extend({ selfContained: z.boolean().optional() }).strict();
// 以哪张图为起点。source 填图标编号、none 或 unclear，unclear 时用 targets 列出候选编号。
const origin = {
  source: z.string().trim().min(1).max(80).optional(),
  targets: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
};
export const aiSourceReviewSchema = z.object({
  ...origin,
  source: z.string().trim().min(1).max(80),
  // 正在回答「改哪一张」时，这条消息和原要求的关系。
  relation: z.enum(['answer', 'refine', 'new']).optional(),
}).strict();
export type AiSourceReview = z.infer<typeof aiSourceReviewSchema>;
export const aiActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('respond') }).strict(),
  z.object({ action: z.literal('reply'), ...discussion }).strict(),
  z.object({ action: z.literal('clarify'), ...discussion }).strict(),
  z.object({ action: z.literal('unsupported'), reply: reply.optional() }).strict(),
  z.object({ action: z.literal('ask_count'), historyTurns, context: aiTopicSchema.optional(), quantity: aiQuantitySchema.optional(), reply: reply.optional(), ...origin }).strict(),
  countEvidence.partial().extend({ action: z.literal('generate'), historyTurns, context: aiTopicSchema.optional(), ...origin }).strict(),
  z.object({ action: z.literal('edit'), svg: z.string().trim().min(1).max(65536),
    reply: reply.optional(), summary: reply.optional() }).strict(),
]);
export type AiAction = z.infer<typeof aiActionSchema>;
