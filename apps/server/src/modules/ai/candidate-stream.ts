import type { AiGenerationEvent } from '@rinova/shared';
import { AiStreamInterrupted } from './provider.js';
import {
  parseAiTurnFromModelOutput,
  parseCandidatesFromModelOutput,
  sanitizePublicReplyText,
  type RawAiCandidate,
} from './validator.js';

export interface CandidateStreamOptions {
  allowCandidates?: boolean;
}

export function candidateStream(
  count: number,
  emit: (event: AiGenerationEvent) => void,
  accept: (raw: RawAiCandidate) => void,
  options: CandidateStreamOptions = {},
) {
  const allowCandidates = options.allowCandidates !== false;
  let text = '';
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let responding = false;
  let conceptStart = -1;
  let replyStart = -1;
  let published = '';
  let publishedReply = '';
  let receivingCandidates = false;
  let delivered = 0;
  let boundaries = 0;
  let finalMode: 'generate' | 'reply' = 'generate';

  // 只读取公开答复的首字段构思。临时闭合字符串，让 JSON 解析器处理跨帧的转义字符。
  function sendConcept(end: number) {
    if (conceptStart < 0 || end === conceptStart + 1) return;
    let value = '';
    if (end - conceptStart <= 768) {
      try {
        value = JSON.parse(text.slice(conceptStart, end) + '"');
      } catch {
        return;
      }
    }
    if (!/^[\p{Script=Han}0-9 ，。！？、；：“”‘’（）《》「」—…·×]{1,120}$/u.test(value)) {
      conceptStart = -1;
      value = '';
    }
    if (published !== value) {
      published = value;
      emit({ type: 'concept', text: value });
    }
  }

  function sendReply(end: number) {
    if (replyStart < 0 || end === replyStart + 1) return;
    if (end - replyStart > 8192) {
      replyStart = -1;
      return;
    }
    let decoded = '';
    try {
      decoded = JSON.parse(text.slice(replyStart, end) + '"');
    } catch {
      return;
    }
    const clean = sanitizePublicReplyText(decoded);
    if (!clean) {
      if (decoded.trim().length > 0) {
        replyStart = -1;
        if (publishedReply) {
          publishedReply = '';
          emit({ type: 'reply', text: '' });
        }
      }
      return;
    }
    if (publishedReply !== clean) {
      publishedReply = clean;
      emit({ type: 'reply', text: clean });
    }
  }

  function sendPlainTextReply() {
    const trimmed = text.trimStart();
    if (!trimmed || trimmed.length < 4) return;
    if (/^(?:```|`|\{|\[)/.test(trimmed)) return;
    const clean = sanitizePublicReplyText(trimmed);
    if (clean && publishedReply !== clean) {
      publishedReply = clean;
      emit({ type: 'reply', text: clean });
    }
  }

  function publish(json: string) {
    if (!allowCandidates) return;
    const parsed = parseCandidatesFromModelOutput(json, true).slice(0, count);
    for (const raw of parsed.slice(delivered)) {
      accept(raw);
      delivered++;
    }
  }

  function push(delta: string) {
    if (!responding) {
      responding = true;
      emit({ type: 'activity' });
    }
    if (!delta) return;
    if (text.length + delta.length > 524288) throw new AiStreamInterrupted('format');
    const start = text.length;
    text += delta;
    // 只在外层数组内的对象闭合时尝试解析完整前缀。字符串中的大括号和转义引号不参与计数。
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') {
          sendConcept(i);
          sendReply(i);
          conceptStart = -1;
          replyStart = -1;
          quoted = false;
        }
        continue;
      }
      if (c === '"') {
        quoted = true;
        if (
          depth === 1 &&
          i < 128 &&
          /^\s*(?:```(?:json)?\s*)?\{\s*"concept"\s*:\s*$/i.test(text.slice(0, i))
        ) {
          conceptStart = i;
        }
        if (
          depth === 1 &&
          /"(?:reply|message)"\s*:\s*$/i.test(text.slice(Math.max(0, i - 48), i))
        ) {
          replyStart = i;
        }
      } else if (c === '{' || c === '[') {
        if (
          allowCandidates &&
          c === '[' &&
          depth === 1 &&
          !receivingCandidates &&
          /"candidates"\s*:\s*$/.test(text.slice(Math.max(0, i - 64), i))
        ) {
          receivingCandidates = true;
          emit({ type: 'candidates' });
        }
        depth++;
      } else if (c === '}' || c === ']') {
        depth--;
        if (allowCandidates && c === '}' && depth === 2 && ++boundaries <= count) {
          const prefix = text.slice(0, i + 1).trimStart().replace(/^```(?:json)?\s*/i, '');
          const complete = prefix + ']}';
          try {
            JSON.parse(complete);
          } catch {
            continue;
          }
          publish(complete);
        }
      }
    }
    sendConcept(text.length);
    sendReply(text.length);
    sendPlainTextReply();
  }

  function finish() {
    const turn = parseAiTurnFromModelOutput(text, true);
    if (turn.mode === 'reply' && turn.reply) {
      finalMode = 'reply';
      if (publishedReply !== turn.reply) {
        publishedReply = turn.reply;
        emit({ type: 'reply', text: turn.reply });
      }
      return 0;
    }
    const json = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
    try {
      JSON.parse(json);
    } catch {
      throw new AiStreamInterrupted('format');
    }
    publish(json);
    if (!allowCandidates) {
      finalMode = 'reply';
      return 0;
    }
    if (!delivered) throw new AiStreamInterrupted('format');
    finalMode = 'generate';
    return delivered;
  }

  function state() {
    return { mode: finalMode, reply: publishedReply || undefined, delivered };
  }

  return { push, finish, state };
}
