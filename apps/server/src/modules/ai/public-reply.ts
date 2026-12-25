import type { AiDecision, AiGenerationEvent } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';
import { parseAiTurnFromModelOutput } from './validator.js';

// 逐步展示安全的纯文字。混合协议、标签和密钥前缀均留给完整解析，绝不直接转发模型流。
export function publicReply(apiKey: string | null | undefined, emit?: (event: AiGenerationEvent) => void) {
  let raw = '';
  let published = '';
  function publish(text: string) {
    if (text && text !== published && text.startsWith(published)) {
      published = text;
      emit?.({ type: 'reply', text });
    }
  }
  return {
    push(delta: string) {
      if (!emit || raw.length > 16384) return;
      raw += delta;
      if (/^\s*["`[{<]|[{`<]|\b(?:sk-|rin_|Bearer\s)/i.test(raw)) return;
      let safe = raw.trimStart().replace(/\r\n/g, '\n');
      // 跨片段的密钥也不能先展示前半段。
      for (const key of [apiKey?.trim(), 'sk-', 'rin_', 'Bearer ']) {
        if (!key) continue;
        const at = safe.indexOf(key);
        if (at >= 0) safe = safe.slice(0, at);
        for (let n = Math.min(safe.length, key.length - 1); n > 0; n--) {
          if (safe.endsWith(key.slice(0, n))) {
            safe = safe.slice(0, -n);
            break;
          }
        }
      }
      const turn = parseAiTurnFromModelOutput(safe);
      if (turn?.mode === 'reply' && turn.reply) publish(turn.reply);
    },
    interrupted() {
      // 仅明确标为聊天的 JSON 可在传输中断时保留可读正文，不能补齐绘图或编辑对象。
      const match = /^\s*\{\s*"action"\s*:\s*"reply"\s*,\s*"reply"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(raw);
      if (!match) return;
      try {
        const turn = parseAiTurnFromModelOutput('"' + match[1] + '"');
        if (turn?.reply) publish(redactSecretFromText(turn.reply, apiKey));
      } catch { /* 不完整的转义序列不展示 */ }
    },
  };
}

export function discussionOptions(raw: string, key?: string | null): AiDecision | undefined {
  try {
    const { options, action } = JSON.parse(raw);
    if (action !== 'reply' || !Array.isArray(options) || options.length < 2 || options.length > 6 ||
        !options.every(s => typeof s === 'string' && /^[\p{L}\p{N} #·+、_-]{1,32}$/u.test(s) &&
          s.trim() && redactSecretFromText(s, key) === s)) return;
    const labels = options.map(s => s.trim());
    if (new Set(labels).size === labels.length) return { kind: 'discussion', options: labels };
  } catch { /* 纯文字无结构化选项 */ }
}
