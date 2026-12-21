import { designTags, type AiGenerationEvent } from '@rinova/shared';
import { AiStreamInterrupted } from './provider.js';
import { parseCandidatesFromModelOutput, type RawAiCandidate } from './validator.js';

export function candidateStream(
  count: number,
  emit: (event: AiGenerationEvent) => void,
  accept: (raw: RawAiCandidate) => void,
) {
  let text = '';
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let chunks = 0;
  let characters = 0;
  let delivered = 0;
  let boundaries = 0;
  let designSeen = false;

  function publish(json: string) {
    const parsed = parseCandidatesFromModelOutput(json).slice(0, count);
    for (const raw of parsed.slice(delivered)) {
      accept(raw);
      delivered++;
    }
  }

  function push(delta: string) {
    chunks++;
    if (chunks === 1 || (!text && chunks % 8 === 0)) {
      emit({ type: 'activity', chunks });
    }
    if (!delta) return;
    if (text.length + delta.length > 524288) throw new AiStreamInterrupted();
    const start = text.length;
    text += delta;
    if (!characters || text.length - characters >= 32) {
      characters = text.length;
      emit({ type: 'output', characters });
    }

    // 只在外层数组内的对象闭合时尝试解析完整前缀。字符串中的大括号和转义引号不参与计数。
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') quoted = false;
        continue;
      }
      if (c === '"') quoted = true;
      else if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 1 && c === ']' && !designSeen) {
          designSeen = true;
          const match = /^\s*\{\s*"design"\s*:\s*(\[[^\]]{1,160}\])$/.exec(text.slice(0, i + 1));
          if (match) {
            const values: unknown = JSON.parse(match[1]!);
            if (Array.isArray(values)) {
              const tags = designTags.filter(tag => values.includes(tag)).slice(0, 3);
              if (tags.length) emit({ type: 'design', tags });
            }
          }
        }
        if (c === '}' && depth === 2 && ++boundaries <= count) {
          const prefix = text.slice(0, i + 1).trimStart().replace(/^```(?:json)?\s*/i, '');
          if (/^\{\s*(?:"design"\s*:\s*\[[^\]]*\]\s*,\s*)?"candidates"\s*:\s*\[/.test(prefix)) {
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
    }
  }

  function finish() {
    const json = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
    try {
      JSON.parse(json);
    } catch {
      throw new AiStreamInterrupted();
    }
    publish(json);
    return delivered;
  }

  return { push, finish };
}
