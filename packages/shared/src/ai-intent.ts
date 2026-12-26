import { z } from 'zod';

const labels = z.array(z.string().trim().min(1).max(32)).min(2).max(6);
const historyTurns = z.number().int().nonnegative().transform(n => Math.min(8, n)).optional();
export const aiTopicSchema = z.enum(['new', 'continue', 'refine', 'unclear']);
const counts = ['1 枚', '2 枚', '3 枚', '4 枚'] as const;
const replace = ['确认生成', '取消'] as const;

export const aiDecisionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count'), historyTurns, context: z.enum(['new', 'latest', 'continue', 'refine']).optional(), options: z.tuple([
    z.literal(counts[0]), z.literal(counts[1]), z.literal(counts[2]), z.literal(counts[3]),
  ]) }),
  z.object({ kind: z.literal('discussion'), options: labels }),
  z.object({ kind: z.literal('replace'), historyTurns, context: z.literal('new').optional(), count: z.number().int().min(1).max(4),
    options: z.tuple([z.literal(replace[0]), z.literal(replace[1])]) }),
]);
export type AiDecision = z.infer<typeof aiDecisionSchema>;

export function quantityQuestion(count?: number | null, context?: 'new' | 'latest' | 'continue' | 'refine', historyTurns?: number): { reply: string; decision: AiDecision } {
  return {
    reply: count == null ? '这次想生成几枚图标？'
      : count > 4 ? '每轮最多生成 4 枚，请调整数量。这次想生成几枚图标？'
      : '请选 1–4 枚，或直接回复一个数量。',
    decision: { kind: 'count', ...(historyTurns != null ? { historyTurns } : {}), ...(context ? { context } : {}), options: [...counts] },
  };
}

export function replacementQuestion(count: number, historyTurns?: number, context?: 'new'): { reply: string; decision: AiDecision } {
  return {
    reply: '确认生成 ' + count + ' 枚？首枚新方案通过校验后，将替换上批对话、分支和手调。已加入的草稿会保留。',
    decision: { kind: 'replace', count, ...(context ? { context } : {}), ...(historyTurns != null ? { historyTurns } : {}), options: [...replace] },
  };
}

// 动作只描述本轮模型输出，平台操作、替换授权与补缺不属于模型协议。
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
export const aiActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('respond') }).strict(),
  z.object({ action: z.literal('reply'), ...discussion }).strict(),
  z.object({ action: z.literal('clarify'), ...discussion }).strict(),
  z.object({ action: z.literal('unsupported'), reply: reply.optional() }).strict(),
  z.object({ action: z.literal('ask_count'), historyTurns, context: aiTopicSchema.optional(), quantity: aiQuantitySchema.optional(), reply: reply.optional() }).strict(),
  countEvidence.partial().extend({ action: z.literal('generate'), historyTurns, context: aiTopicSchema.optional() }).strict(),
  z.object({ action: z.literal('edit'), svg: z.string().trim().min(1).max(65536),
    reply: reply.optional(), summary: reply.optional() }).strict(),
]);
export type AiAction = z.infer<typeof aiActionSchema>;
