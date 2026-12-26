import { reasoningEffortSchema, type AiChoice } from '@rinova/shared';
import snapshot from './model-specs.json' with { type: 'json' };
import { modelLimits, reasoningReserve } from './budget.js';
import type { AiCompletionRequest } from './provider.js';

type Connection = Pick<AiCompletionRequest, 'provider' | 'model' | 'baseUrl'>;
type Row = [string, string, [number, number | null, string | null, string[]][]];
type Spec = { provider: string; context: number; output?: number; updated?: string };
const hosts = new Map<string, Map<string, Spec | null>>();
const originals = new Map<string, Spec | null>();
// 私有中转无法从协议识别原厂。只以明确列出的原厂目录中的唯一同名 ID 作参考。
const publishers = new Map<string, string[]>([
  ['deepseek', ['deepseek-']], ['openai', ['gpt-', 'o1-', 'o3-', 'o4-']], ['anthropic', ['claude-']],
  ['moonshotai', ['kimi-', 'moonshot-']], ['minimax', ['MiniMax-']], ['alibaba', ['qwen']], ['zhipuai', ['glm-']],
]);
const endpoint = (s: string) => s.replace(/\/+$/, '').replace(/\/(?:messages|chat\/completions)$/, '').replace(/\/v1$/, '');
// 普通与套餐渠道会在同一端点重复登记同一模型。容量一致时沿用先登记的记录，一旦冲突就始终留空。
function index(table: Map<string, Spec | null>, id: string, spec: Spec) {
  const prev = table.get(id);
  if (prev === undefined) table.set(id, spec);
  else if (prev?.context !== spec.context) table.set(id, null);
}
for (const [provider, url, groups] of snapshot.providers as Row[]) {
  const key = endpoint(url);
  const models = hosts.get(key) ?? new Map<string, Spec | null>();
  hosts.set(key, models);
  for (const [context, output, updated, ids] of groups) {
    const spec = { provider, context, output: output ?? undefined, updated: updated ?? undefined };
    for (const id of ids) {
      index(models, id, spec);
      if (publishers.get(provider)?.some(prefix => id.startsWith(prefix))) index(originals, id, spec);
    }
  }
}

export function reasoningReserves(req: Connection): AiChoice['reasoningReserve'] {
  const limits = modelLimits(req);
  return Object.fromEntries((['default', ...reasoningEffortSchema.options] as const)
    .map(effort => [effort, reasoningReserve(req, effort, limits)])) as NonNullable<AiChoice['reasoningReserve']>;
}

// 目录不能改变渠道硬限额、出站参数或价格。配置的窗口始终优先。
export function contextSpec(req: Connection, config = process.env.RINOVA_AI_LIMITS):
  Pick<AiChoice, 'contextLimit' | 'contextReference'> {
  const contextLimit = modelLimits(req, config)?.context;
  if (contextLimit) return { contextLimit };
  const host = hosts.get(endpoint(req.baseUrl));
  const spec = (host ?? originals).get(req.model);
  if (!spec) return {};
  return { contextReference: {
    ...spec, match: host ? 'endpoint' : 'publisher', version: snapshot.sha256.slice(0, 12),
  } };
}
