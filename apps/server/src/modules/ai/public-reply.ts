import type { AiGenerationEvent } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';
import { protectedText } from './debug-output.js';
import { markdownBody } from './output-format.js';
import { publicText } from './validator.js';

// 原生正文流不解析协议。兼容旧渠道时只预览明确标为公开回复的内容。
export function publicReply(apiKey: string | null | undefined, emit?: (event: AiGenerationEvent) => void, nativeSystem?: string) {
  let raw = '';
  let published = '';
  function preview(interrupted: boolean) {
    if (!emit) return;
    let text: string;
    if (nativeSystem) {
      if (protectedText(raw, apiKey, nativeSystem)) return;
      // 暂留尾部，避免跨片段的协议标识、未完代理对或敏感前缀提前显示。
      text = interrupted ? raw : raw.slice(0, -24).replace(/[\uD800-\uDBFF]$/, '');
    } else {
      const match = /^\s*\{\s*"action"\s*:\s*"reply"\s*,\s*"reply"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(raw);
      const body = markdownBody(raw);
      if (body === undefined && !match) return;
      try {
        text = body ?? JSON.parse('"' + match![1] + '"');
      } catch { return; }
    }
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
