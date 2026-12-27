import { z } from 'zod';

// 平台真实执行过的操作。模型没有外部工具，也没有命令行，不为展示编造命令。
export const aiToolSchema = z.enum([
  'action_guard', 'svg_generate_verify', 'recover_missing', 'svg_verify', 'context_compact', 'budget_preflight',
]);
export type AiTool = z.infer<typeof aiToolSchema>;

const detail = z.record(z.string().max(40), z.union([
  z.string().max(400), z.number(), z.boolean(), z.null(), z.array(z.string().max(200)).max(32),
]));
export type AiProcessDetail = z.infer<typeof detail>;

// 一段思考最多保留的字符数。
export const AI_THOUGHT_MAX = 50_000;

// 创作过程中的一条思考或工具记录。同一条记录始终用同一编号更新，出现的先后就是实际发生的先后。
// 思考的 text 是模型返回的原文或公开摘要，已脱敏。没有返回文字时只有状态和耗时，签名和加密内容不进入这里。
export const aiProcessSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(['thinking', 'tool']),
  state: z.enum(['running', 'done', 'failed', 'stopped']),
  title: z.string().min(1).max(40),
  tool: aiToolSchema.optional(),
  note: z.string().max(80).optional(),
  elapsed: z.number().int().nonnegative().optional(),
  text: z.string().max(AI_THOUGHT_MAX).optional(),
  input: detail.optional(),
  output: detail.optional(),
  failure: z.string().max(400).optional(),
}).strict();
export type AiProcess = z.infer<typeof aiProcessSchema>;
