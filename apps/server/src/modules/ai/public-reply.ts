import type { AiGenerationEvent } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';
import { leakedText } from './debug-output.js';
import { markdownBody, parseObject } from './output-format.js';
import { publicText } from './validator.js';

const protocolStart = /^\s*(?:```(?:json)?\s*)?\{\s*["'](?:action|reply|candidates|svg)["']\s*:/i;

// 原生正文只检查泄露，以及整段只有协议对象的情况。夹在说明里的动作或图形示例是正常内容。
export function replyViolation(raw: string, apiKey: string | null | undefined, system: string) {
  if (leakedText(raw, apiKey, system)) return 'private' as const;
  if (!protocolStart.test(raw)) return;
  try { parseObject(raw); } catch { return; }
  return 'embedded' as const;
}

// 实时片段和最终正文共用换行与遮盖规则，保证已显示的内容始终是最终正文的开头。
export function displayText(raw: string, apiKey: string | null | undefined) {
  return redactSecretFromText(raw.replace(/\r\n/g, '\n'), apiKey).trim();
}

// 原生正文流不解析协议。兼容旧渠道时只预览明确标为公开回复的内容。
export function publicReply(apiKey: string | null | undefined, emit?: (event: AiGenerationEvent) => void, nativeSystem?: string) {
  let raw = '';
  let published = '';
  function preview(interrupted: boolean) {
    if (!emit) return;
    let text = raw;
    if (nativeSystem) {
      // 以协议对象开头时要等整段结束，才能分清是示例还是模型没有写正文。
      if (leakedText(raw, apiKey, nativeSystem) || protocolStart.test(raw)) return;
    } else {
      const match = /^\s*\{\s*"action"\s*:\s*"reply"\s*,\s*"reply"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(raw);
      const body = markdownBody(raw);
      if (body === undefined && !match) return;
      try {
        text = body ?? JSON.parse('"' + match![1] + '"');
      } catch { return; }
      // 旧格式的完整正文仍按严格规则检查，出现标签或对象时不提前显示。
      if (/[{<]/.test(text) || !publicText(text)) return;
    }
    text = displayText(text, apiKey);
    // 暂留尾部，避免跨片段的标签、密钥或未完代理对提前显示。平台密钥可能更长，按实际重合长度保留。
    let hold = interrupted ? 0 : 24;
    const key = apiKey?.trim() ?? '';
    for (let n = Math.min(text.length, key.length - 1); n > hold; n--) {
      if (text.endsWith(key.slice(0, n))) hold = n;
    }
    text = text.slice(0, text.length - hold).replace(/[\uD800-\uDBFF]$/, '').trim();
    // 短正文在完整验证或明确中断后再显示。
    if (!interrupted && text.length < 32) return;
    if (!text || text === published || !text.startsWith(published)) return;
    published = text;
    emit({ type: 'reply', text });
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
