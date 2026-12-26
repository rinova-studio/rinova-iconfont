import type { AiCandidate } from './ai.js';
import type { AiConversationSync } from './ai-conversation.js';

export type AiGenerationError =
  | 'safety'
  | 'empty_output'
  | 'candidate_action'
  | 'refused'
  | 'idle_timeout'
  | 'first_text_timeout'
  | 'capability'
  | 'context_limit'
  | 'rate_limit'
  | 'balance'
  | 'incomplete'
  | 'effort_incompatible'
  | 'provider'
  | 'interrupted'
  | 'invalid'
  | 'output_limit'
  | 'format'
  | 'region_violation';

export type AiGenerationEvent =
  // 对话中已经落库的变化，只在带 conversationId 的请求中出现。
  | ({ type: 'sync' } & AiConversationSync)
  | { type: 'usage'; usage: import('./ai-context.js').AiUsage }
  | { type: 'compressing' }
  | { type: 'memory'; memory: import('./ai-context.js').AiMemory; drop: number }
  | { type: 'progress'; elapsed: number; writing?: boolean }
  | { type: 'process'; process: import('./ai-process.js').AiProcess }
  | { type: 'debug-output'; output: import('./ai-debug.js').AiDebugOutput }
  | { type: 'debug-request'; request: import('./ai-debug.js').AiDebugRequest }
  | { type: 'debug-check'; check: import('./ai-debug.js').AiSvgCheck }
  | { type: 'rechecking' }
  | { type: 'debug'; step: import('./ai-debug.js').AiDebugStep }
  | { type: 'started'; context?: 'new'; target?: number; historyTurns?: number }
  | { type: 'decision'; decision: import('./ai-intent.js').AiDecision }
  | { type: 'connected' }
  | { type: 'activity' }
  | { type: 'reasoning'; text: string }
  | { type: 'reply'; text: string }
  | { type: 'concept'; text: string }
  | { type: 'candidates' }
  | { type: 'candidate'; candidate: AiCandidate }
  | { type: 'proposal'; svg: string; summary: string; repaired: boolean }
  | { type: 'rejected'; rule?: import('./ai-debug.js').SvgRule }
  | { type: 'done'; rejectedCount: number; mode?: 'generate' | 'edit' | 'reply' }
  | { type: 'error'; code: AiGenerationError };

export class AiFrameError extends Error {
  constructor(readonly reason: 'interrupted' | 'format' | 'provider') {
    super('无法读取生成流');
  }
}

// SSE 以空行结束事件，Ollama 则每行一个 JSON 对象。只在完整帧上解析 JSON。
export async function* readAiFrames(
  body: ReadableStream<Uint8Array>,
  ndjson = false,
  onErrorFrame?: (data: string) => void,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  let data = '';
  let errorEvent = false;
  try {
    while (true) {
      const { value, done } = await reader.read().catch(() => {
        throw new AiFrameError('interrupted');
      });
      try {
        pending += decoder.decode(value, { stream: !done });
      } catch {
        throw new AiFrameError(done ? 'interrupted' : 'format');
      }
      const lines = pending.split(/\r\n|\n|\r(?!$)/);
      pending = lines.pop() ?? '';
      if (pending.length > 1_048_576) throw new AiFrameError('format');
      if (done && ndjson && pending.trim()) lines.push(pending);
      for (const line of lines) {
        if (line.length + data.length > 1_048_576) throw new AiFrameError('format');
        if (ndjson) {
          if (line.trim()) yield line;
        } else if (line === '') {
          if (errorEvent) {
            onErrorFrame?.(data);
            throw new AiFrameError('provider');
          }
          if (data) yield data.slice(0, -1);
          data = '';
        } else if (line.startsWith('data:')) {
          data += line.slice(5).replace(/^ /, '') + '\n';
        } else if (/^event:\s*error\s*$/.test(line)) {
          errorEvent = true;
        }
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
