import type { AiGenerationEvent } from '@rinova/shared';
import { AiStreamInterrupted } from './provider.js';
import {
  parseAiTurnFromModelOutput,
  type ParsedAiTurn,
  type RawAiCandidate,
} from './validator.js';

export interface CandidateStreamOptions {
  allowCandidates?: boolean;
}

export function candidateStream(
  count: number,
  emit: (event: AiGenerationEvent) => void,
  accept: (raw: RawAiCandidate) => boolean | void,
  options: CandidateStreamOptions = {},
) {
  const allowCandidates = options.allowCandidates !== false;
  let text = '';
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let responding = false;
  let conceptStart = -1;
  let published = '';
  let receivingCandidates = false;
  let delivered = 0;
  let inspected = 0;
  let boundaries = 0;
  let turn: ParsedAiTurn | undefined;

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

  function publish(parsed: ParsedAiTurn) {
    if (!allowCandidates || parsed.mode === 'reply') return;
    for (const raw of parsed.candidates.slice(inspected, 32)) {
      if (delivered >= count) break;
      inspected++;
      if (accept(raw) !== false) delivered++;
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
          conceptStart = -1;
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
      } else if (c === '{' || c === '[') {
        if (
          allowCandidates &&
          c === '[' &&
          depth === 1 &&
          !receivingCandidates &&
          /"candidates"\s*:\s*$/.test(text.slice(Math.max(0, i - 64), i))
        ) {
          // 只对已声明生成或旧版以构思/候选开头的结构逐枚推送。其余顺序等完整判定。
          const prefix = text.slice(0, i).trimStart().replace(/^```(?:json)?\s*/i, '');
          try {
            const head = JSON.parse(prefix + '[]}');
            const kind = head.action ?? head.mode ?? head.type;
            receivingCandidates = kind === 'generate' ||
              (kind == null && Object.keys(head).every(key => key === 'concept' || key === 'candidates'));
            if (receivingCandidates) emit({ type: 'candidates' });
          } catch {
            // 由 finish 统一判定格式。
          }
        }
        depth++;
      } else if (c === '}' || c === ']') {
        depth--;
        if (receivingCandidates && c === '}' && depth === 2 && delivered < count && ++boundaries <= 32) {
          const prefix = text.slice(0, i + 1).trimStart().replace(/^```(?:json)?\s*/i, '');
          const partial = parseAiTurnFromModelOutput(prefix + ']}');
          if (partial?.mode === 'generate') publish(partial);
        }
      }
    }
    sendConcept(text.length);
  }

  function finish() {
    // 回复只能来自正常结束、完整解析的一轮，不能直接向下游转发上游字符串前缀。
    turn = parseAiTurnFromModelOutput(text);
    if (!turn || (turn.mode === 'reply' && delivered)) throw new AiStreamInterrupted('format');
    publish(turn);
    return delivered;
  }

  return { push, finish, state: () => turn };
}
