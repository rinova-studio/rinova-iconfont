import { estimateMessage, outputReserve, type ReasoningEffort } from '@rinova/shared';
import { z } from 'zod';
import type { AiCompletionRequest } from './provider.js';

const limitsSchema = z.record(z.string(), z.object({
  context: z.number().int().positive().optional(),
  output: z.number().int().positive().optional(),
  shared: z.boolean().optional(),
  reasoning: z.number().int().nonnegative().optional(),
}).strict());

// 私有端点可能对同名模型施加不同上限。未声明时仅记录估算，不冒充服务实测值。
export function modelLimits(req: Pick<AiCompletionRequest, 'provider' | 'model' | 'baseUrl'>, config = process.env.RINOVA_AI_LIMITS) {
  const rules = limitsSchema.parse(JSON.parse(config || '{}'));
  return rules[JSON.stringify([req.provider, req.baseUrl, req.model])]
    ?? rules[req.provider + ':' + req.model];
}

// 按档位为推理预留的空间。服务端预检和工作台展示用同一口径。
export function reasoningReserve(req: Pick<AiCompletionRequest, 'provider' | 'model' | 'baseUrl'>,
  effort: ReasoningEffort | 'default', limits = modelLimits(req)) {
  return effort === 'off' ? 0 : limits?.reasoning ??
    ({ low: 1024, medium: 4096, high: 8192, default: /^MiniMax-M4$/i.test(req.model) ? 7936 : 1792 })[effort];
}

export function planBudget(req: AiCompletionRequest, config = process.env.RINOVA_AI_LIMITS) {
  const limits = modelLimits(req, config);
  const task = req.task ?? (req.generationCount ? 'generate' : 'test');
  const messages = [req.systemPrompt, ...(req.messages ?? []).map(m => m.content), req.userPrompt];
  const estimatedInput = messages.reduce((n, s) => n + estimateMessage(s), 0);
  // 估算正文、结构收尾和推理分别占用的空间，保持模型配置可覆盖。
  const body = outputReserve(task, req.userPrompt, req.generationCount);
  const effort = req.reasoningEffort ?? 'default';
  const reasoning = reasoningReserve(req, effort, limits);
  const shared = limits?.shared ?? true;
  const expected = body + (shared ? reasoning : 0);
  const room = limits?.context === undefined ? Infinity :
    limits.context - estimatedInput - (shared ? 0 : reasoning);
  // 渠道不接受模型上限时退回的保守额度。实际请求见 outputCeiling，不抬高通过预检的最低要求。
  const preferred = ['generate', 'reply', 'edit'].includes(task) && effort === 'high' && shared && limits?.reasoning === undefined
    ? 16384 : task === 'scope' || task === 'topic' ? expected : task === 'summary' ? 768 : 4096;
  const baseline = Math.min(Math.max(preferred, expected), limits?.output ?? Infinity, room);
  const failure = room < expected ? 'context_limit' : baseline < expected ? 'output_limit' : undefined;
  if (req.metrics) Object.assign(req.metrics, {
    protocol: req.provider, effort, task, estimatedInput, estimatedBody: body,
    estimatedReasoning: reasoning, sharedBudget: shared, sharedAssumed: limits?.shared === undefined,
    limitSource: failure === 'context_limit' ? 'context_plan' : failure ? 'output_plan' : undefined,
    contextLimit: limits?.context, outputLimit: limits?.output, budget: undefined,
  });
  return { baseline, room, failure, estimatedInput, capacity: limits?.context, reserve: expected + (shared ? 0 : reasoning) } as const;
}
