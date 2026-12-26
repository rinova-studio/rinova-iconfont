import type { AiProcess, AiProcessDetail, AiTool } from '@rinova/shared';
import type { GenerationMetrics } from '../../diagnostics.js';
import { redactSecretFromText } from './crypto.js';

const MAX_REASONING_CHARS = 8000;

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

// 记录本轮真实发生的思考和平台操作，供工作台按发生顺序展示。参数、结果和说明都先脱敏。
export function createProcessLog(publish: (item: AiProcess) => void) {
  let count = 0;
  const running = new Set<{ end: (state: AiProcess['state'], change?: Partial<AiProcess>) => void; kind: AiProcess['kind'] }>();
  function open(base: Pick<AiProcess, 'kind' | 'title'> & Partial<AiProcess>) {
    const start = performance.now();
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
        Object.assign(item, change, { state, elapsed: Math.round(performance.now() - start) });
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
      const entry = open({ kind: 'thinking', title });
      const summary = publicReasoning(apiKey, text => entry.update({ text: mask(text, apiKey, MAX_REASONING_CHARS) }));
      return { explain: summary.push, end: () => entry.end('done') };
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
    // 请求异常结束时收尾，不留下一直进行中的记录。
    close(reason: string) {
      for (const entry of [...running]) {
        if (entry.kind === 'thinking') entry.end('stopped');
        else entry.end('failed', { failure: reason });
      }
    },
  };
}
export type ProcessLog = ReturnType<typeof createProcessLog>;
export type ProcessTool = ReturnType<ProcessLog['tool']>;
