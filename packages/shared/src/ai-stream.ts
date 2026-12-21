import type { AiCandidate } from './ai.js';

export const designTags = ['线性', '实心', '几何', '圆角', '对称', '正面', '侧面', '负形', '轮廓', '极简'] as const;
export type DesignTag = typeof designTags[number];

export type AiGenerationEvent =
  | { type: 'started' }
  | { type: 'connected' }
  | { type: 'activity'; chunks: number }
  | { type: 'output'; characters: number }
  | { type: 'design'; tags: DesignTag[] }
  | { type: 'candidate'; candidate: AiCandidate }
  | { type: 'rejected' }
  | { type: 'done'; rejectedCount: number }
  | { type: 'error'; code: 'provider' | 'interrupted' | 'invalid' };

// SSE 以空行结束事件，Ollama 则每行一个 JSON 对象。只在完整帧上解析 JSON。
export async function* readAiFrames(
  body: ReadableStream<Uint8Array>,
  ndjson = false,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  let data = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split(/\r\n|\n|\r(?!$)/);
      pending = lines.pop() ?? '';
      if (pending.length > 1_048_576) throw new Error('响应帧过大');
      if (done && ndjson && pending.trim()) lines.push(pending);
      for (const line of lines) {
        if (line.length + data.length > 1_048_576) throw new Error('响应帧过大');
        if (ndjson) {
          if (line.trim()) yield line;
        } else if (line === '') {
          if (data) yield data.slice(0, -1);
          data = '';
        } else if (line.startsWith('data:')) {
          data += line.slice(5).replace(/^ /, '') + '\n';
        } else if (/^event:\s*error\s*$/.test(line)) {
          throw new Error('流式响应错误');
        }
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
