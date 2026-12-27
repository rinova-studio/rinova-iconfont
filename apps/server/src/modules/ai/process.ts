import { AI_THOUGHT_MAX, type AiProcess, type AiProcessDetail, type AiTool } from '@rinova/shared';
import type { GenerationMetrics } from '../../diagnostics.js';
import { AppError } from '../../errors.js';
import { redactSecretFromText } from './crypto.js';
import { AiStreamInterrupted } from './provider.js';

const MAX_REASONING_CHARS = 8000;
const THOUGHT_CUT = '\n\n（思考较长，后面的内容没有保留）';

export function scrubSecretText(text: string, apiKey: string | null | undefined): string {
  const redacted = redactSecretFromText(text, apiKey);
  if (apiKey && redacted.includes(apiKey)) return redacted.split(apiKey).join('[REDACTED]');
  return redacted;
}

// 累积渠道标明可公开的说明。结尾可能是半个密钥时先不交付。
export function publicReasoning(apiKey: string | null | undefined, publish?: (text: string) => void) {
  let raw = '';
  let lastPublished = '';
  return {
    push(delta: string) {
      if (!delta) return;
      if (raw.length < MAX_REASONING_CHARS) raw = (raw + delta).slice(0, MAX_REASONING_CHARS);
      const cleaned = scrubSecretText(raw.replace(/\r\n/g, '\n'), apiKey).trimStart();
      if (apiKey) {
        for (let n = Math.min(raw.length, apiKey.length - 1); n > 0; n--) {
          if (raw.endsWith(apiKey.slice(0, n))) return;
        }
      }
      if (!cleaned.trim() || cleaned === lastPublished) return;
      lastPublished = cleaned;
      publish?.(cleaned);
    },
    value(): string | undefined {
      return scrubSecretText(raw.replace(/\r\n/g, '\n'), apiKey).trim() || undefined;
    },
  };
}

// 只有面向用户任务的思考单独成条。复核和整理本身就是一条工具记录，不再重复。
const thoughts: Partial<Record<NonNullable<GenerationMetrics['task']>, string>> = {
  chat: '理解要求', recheck: '重新理解要求', reply: '组织回答', edit: '构思修改', generate: '构思图形',
};
const tools: Record<AiTool, string> = {
  action_guard: '动作与枚数复核',
  svg_generate_verify: '候选生成与图形校验',
  recover_missing: '缺项补齐',
  svg_verify: '修改结果安全与图形校验',
  context_compact: '历史对话整理',
  budget_preflight: '发送前容量核验',
};

function mask(value: string, apiKey: string | null | undefined, max: number) {
  const text = scrubSecretText(value, apiKey).replace(/\[(?:已隐藏密钥|REDACTED)\]/g, '***');
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

// 累积模型返回的思考文字。每次更新都带完整内容，所以越长更新得越慢，避免反复传输同一段文字。
function thoughtText(apiKey: string | null | undefined, publish: (text: string) => void) {
  const room = AI_THOUGHT_MAX - THOUGHT_CUT.length;
  let raw = '';
  let cut = false;
  let next = 0;
  function value(): string | undefined {
    let text = raw;
    // 结尾可能是半个密钥时先不显示。
    for (let n = Math.min(text.length, (apiKey?.length ?? 0) - 1); n > 3; n--) {
      if (text.endsWith(apiKey!.slice(0, n))) {
        text = text.slice(0, -n);
        break;
      }
    }
    text = mask(text.replace(/\r\n/g, '\n').replace(/[\uD800-\uDBFF]$/, ''), apiKey, room).trim();
    return text ? text + (cut ? THOUGHT_CUT : '') : undefined;
  }
  return {
    value,
    push(delta: string) {
      if (cut) return;
      cut = raw.length + delta.length > room;
      raw = (raw + delta).slice(0, room);
      const now = performance.now();
      if (now < next) return;
      next = now + 200 + raw.length / 10;
      const text = value();
      if (text) publish(text);
    },
  };
}

// 记录本轮真实发生的思考和平台操作，供工作台按发生顺序展示。参数、结果和思考文字都先脱敏。
// 补缺会接着写在同一条回复里，start 让编号从已有记录之后继续。
export function createProcessLog(publish: (item: AiProcess) => void, start = 0) {
  let count = start;
  const running = new Set<{ end: (state: AiProcess['state'], change?: Partial<AiProcess>) => void; kind: AiProcess['kind'] }>();
  // 不论怎样结束，都先补上 last 给出的最新内容。
  function open(base: Pick<AiProcess, 'kind' | 'title'> & Partial<AiProcess>, last?: () => Partial<AiProcess>) {
    const began = performance.now();
    const item: AiProcess = { id: 'p' + ++count, state: 'running', ...base };
    const entry = {
      kind: item.kind,
      update(change: Partial<AiProcess>) {
        if (item.state !== 'running') return;
        Object.assign(item, change);
        publish({ ...item });
      },
      end(state: AiProcess['state'], change: Partial<AiProcess> = {}) {
        if (!running.delete(entry)) return;
        Object.assign(item, last?.(), change, { state, elapsed: Math.round(performance.now() - began) });
        publish({ ...item });
      },
    };
    running.add(entry);
    publish({ ...item });
    return entry;
  }
  return {
    think(task: GenerationMetrics['task'], apiKey: string | null | undefined) {
      const title = task && thoughts[task];
      if (!title) return;
      const text = thoughtText(apiKey, value => entry.update({ text: value }));
      const entry = open({ kind: 'thinking', title }, () => ({ text: text.value() }));
      return { add: text.push, end: () => entry.end('done') };
    },
    tool(name: AiTool, input: AiProcessDetail, apiKey: string | null | undefined, title = tools[name]) {
      const clean = (detail: AiProcessDetail) => Object.fromEntries(Object.entries(detail).map(([key, value]) =>
        [key, typeof value === 'string' ? mask(value, apiKey, 400)
          : Array.isArray(value) ? value.slice(0, 32).map(text => mask(text, apiKey, 200)) : value]));
      const entry = open({ kind: 'tool', tool: name, title, input: clean(input) });
      return {
        update: (note: string) => entry.update({ note }),
        done: (output: AiProcessDetail, note?: string) => entry.end('done', { output: clean(output), note }),
        fail: (reason: string, note?: string, output?: AiProcessDetail) => entry.end('failed',
          { failure: mask(reason, apiKey, 400), note, ...(output ? { output: clean(output) } : {}) }),
      };
    },
    // 请求异常结束时收尾，不留下一直进行中的记录。没有原因表示用户主动停止。
    close(reason?: string) {
      for (const entry of [...running]) {
        if (entry.kind === 'thinking' || !reason) entry.end('stopped');
        else entry.end('failed', { failure: reason });
      }
    },
  };
}
export type ProcessLog = ReturnType<typeof createProcessLog>;
export type ProcessTool = ReturnType<ProcessLog['tool']>;

// 请求没有正常结束时的收尾。超出上下文容量的在发送前就被拦下，单独记一条核验结果。没有错误表示用户主动停止。
export function closeProcess(metrics: GenerationMetrics, error?: unknown) {
  if (!metrics.process) return;
  if (error === undefined) return metrics.process.close();
  const reason = error instanceof AppError ? error.message : '本次请求未完成';
  if (error instanceof AiStreamInterrupted && error.reason === 'context_limit' && metrics.limitSource === 'context_plan') {
    metrics.process.tool('budget_preflight', {
      estimatedInput: metrics.estimatedInput ?? null,
      reserve: (metrics.estimatedBody ?? 0) + (metrics.estimatedReasoning ?? 0),
      capacity: metrics.contextLimit ?? null,
    }, null).fail(reason, '已阻断');
  }
  metrics.process.close(reason);
}
