import type { AiDebugStep } from '@rinova/shared';
import type { GenerationMetrics } from '../../diagnostics.js';
import { AiStreamInterrupted } from './provider.js';

export function formatFailure(
  metrics: GenerationMetrics | undefined,
  issue: NonNullable<AiDebugStep['issue']>,
  field: AiDebugStep['field'] = 'root',
  position?: number,
  index?: number,
): never {
  if (metrics) Object.assign(metrics, { issue, field, position, index });
  throw new AiStreamInterrupted('format');
}

// 字段名来自不可信对象，只能返回白名单常量，不能传播 Zod 的原始 path 或 message。
export function knownField(value: unknown): NonNullable<AiDebugStep['field']> {
  switch (value) {
    case 'historyTurns': case 'action': case 'count': case 'quantity': case 'currentUserConfirmed': case 'reply': case 'summary':
    case 'options': case 'candidates': case 'svg': case 'name': return value;
    default: return 'root';
  }
}

// 只接受包裹整个对象的完整围栏，不能从说明、碎片或多个对象中截取动作。
export function parseObject(raw: string, metrics?: GenerationMetrics): unknown {
  const text = raw.trim();
  const offset = raw.length - raw.trimStart().length;
  metrics?.inspect?.input('wrapper', offset, text.length);
  if (!text) return formatFailure(metrics, 'empty');
  const wrapped = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(text);
  if (text.startsWith('```') && !wrapped) return formatFailure(metrics, 'unclosed_fence');
  const body = wrapped?.[1] ?? text;
  metrics?.inspect?.input(wrapped ? 'fenced_json' : 'json', offset + (wrapped ? text.indexOf('\n') + 1 : 0), body.length);
  if (!body.trimStart().startsWith('{')) return formatFailure(metrics, 'not_object');
  if (metrics) metrics.encoding = wrapped ? 'fenced_json' : 'json';
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (error) {
    const match = error instanceof SyntaxError && /\bat position (\d+)(?: \(line \d+ column \d+\))?$/.exec(error.message);
    const position = match ? Number(match[1]) : undefined;
    if (error instanceof SyntaxError) {
      metrics?.inspect?.syntax(error.message, position);
      if (metrics && error.message.startsWith('Unexpected non-whitespace')) metrics.evidence = 'trailing';
    }
    return formatFailure(metrics, 'json_syntax', 'root', position);
  }
  // 解析成功后按对象作用域检查重复键，避免后项覆盖动作、数量或候选字段。
  const stack: Set<string>[] = [];
  for (const match of body.matchAll(/[{}]|"(?:[^"\\]|\\.)*"\s*:?/gs)) {
    const token = match[0];
    if (token === '{') stack.push(new Set());
    else if (token === '}') stack.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1));
      const keys = stack.at(-1);
      if (keys?.has(key)) return formatFailure(metrics, 'duplicate_key', knownField(key), match.index);
      keys?.add(key);
    }
  }
  return value;
}

// 独立的正文帧避免长段 Markdown 在 JSON 字符串中二次转义。只允许公开回复。
export const markdownHeader = '{"action":"reply","format":"markdown"}';
export function markdownBody(raw: string): string | undefined {
  const newline = raw.indexOf('\n');
  if (newline < 0 || newline > 128) return;
  const header = raw.slice(0, newline).trim();
  if (/^\{\s*"action"\s*:\s*"reply"\s*,\s*"format"\s*:\s*"markdown"\s*\}$/.test(header)) {
    return raw.slice(newline + 1);
  }
}

// 仅在协议正常结束、原始 JSON 解析异常时使用。整个输入必须匹配固定的双字段公开回复。
// 不从任意文本抽取对象，不修补引号、动作、选项、代码围栏或嵌套结构。
export function recoverPublicReply(raw: string) {
  if (raw.length > 65536) return;
  const match = /^\s*\{\s*"action"\s*:\s*"reply"\s*,\s*"reply"\s*:\s*"((?:[^"\\]|\\[^\r\n])*)"\s*\}(?:[ \t]*\r?\n+([\s\S]+))?\s*$/.exec(raw);
  if (!match) return;
  const body = match[1]!;
  const tail = match[2]?.trim();
  if (tail && /[{}<>]|^\[|```/.test(tail)) return;
  if (!tail && !/[\r\n]/.test(body)) return;
  try {
    const first: string = JSON.parse('"' + body.replace(/\r\n?|\n/g, '\\n') + '"');
    const lead = first.trim();
    const text = tail ? (!lead || tail.startsWith(lead) ? tail : lead + '\n\n' + tail) : lead;
    if (text) return { text, kind: tail ? 'reply_tail' as const : 'reply_lines' as const };
  } catch { /* 其他非法转义仍按原异常终止 */ }
}
