import type { AiGenerationEvent } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';
import { markdownBody } from './output-format.js';
import { publicText } from './validator.js';

// 只预览明确标为公开正文的 JSON 字符串。动作必须另行校验完整对象与结束帧。
export function publicReply(apiKey: string | null | undefined, emit?: (event: AiGenerationEvent) => void) {
  let raw = '';
  let published = '';
  function preview(interrupted: boolean) {
    if (!emit) return;
    const match = /^\s*\{\s*"action"\s*:\s*"reply"\s*,\s*"reply"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(raw);
    const body = markdownBody(raw);
    if (body === undefined && !match) return;
    let text: string;
    try {
      text = body ?? JSON.parse('"' + match![1] + '"');
    } catch { return; }
    // 留出跨片段标签与敏感前缀的检查空间。短正文在完整验证或明确中断后再显示。
    if (!interrupted && text.length < 32) return;
    if (/[{<]|\bBearer\s/i.test(text)) return;
    for (const key of [apiKey?.trim(), 'sk-', 'rin_', 'Bearer ']) {
      if (!key) continue;
      const at = text.indexOf(key);
      if (at >= 0) text = text.slice(0, at);
      for (let n = Math.min(text.length, key.length - 1); n > 0; n--) {
        if (text.endsWith(key.slice(0, n))) {
          text = text.slice(0, -n);
          break;
        }
      }
    }
    const safe = publicText(text);
    if (!safe || safe === published || !safe.startsWith(published) || redactSecretFromText(safe, apiKey) !== safe) return;
    published = safe;
    emit({ type: 'reply', text: safe });
  }
  return {
    push(delta: string) {
      if (!emit || raw.length > 16384) return;
      raw += delta;
      preview(false);
    },
    interrupted() { preview(true); },
  };
}
