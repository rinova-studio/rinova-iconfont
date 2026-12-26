import { z } from 'zod';

// 会话业务上下文不含调试原文。through 为已处理的完整问答数，保留的原话单独编号。
const n = z.number().int().nonnegative();
export const aiMemorySchema = z.object({
  through: n,
  summary: z.string().max(1600).optional(),
  pins: z.array(z.object({ turn: n.positive(), text: z.string().max(2000) }).strict()).max(12),
  fallback: z.boolean().optional(),
  limited: z.boolean().optional(),
}).strict();
export type AiMemory = z.infer<typeof aiMemorySchema>;
export const aiViewSchema = z.object({
  version: n.positive(), pending: z.boolean(), description: z.string().max(400),
  preview: z.string().max(400).optional(),
}).strict();
export type AiView = z.infer<typeof aiViewSchema>;
export const aiUsageSchema = z.object({
  task: z.enum(['summary', 'chat', 'recheck', 'verify', 'generate', 'edit']),
  call: n, estimatedInput: n, capacity: n.optional(), reserve: n,
  cacheRead: n.optional(), cacheWrite: n.optional(), noCache: n.optional(),
  input: n.optional(), output: n.optional(), terminal: z.boolean().optional(),
}).strict();
export type AiUsage = z.infer<typeof aiUsageSchema>;
