import type { AiDebugOutput } from '@rinova/shared';

type Available = Extract<AiDebugOutput, { state: 'available' }>;

export const syntaxReasons: Record<NonNullable<Available['syntax']>, string> = {
  control: '字符串含未转义的换行或控制字符',
  escape: '反斜杠转义无效或未完成',
  unicode: 'Unicode 转义无效',
  string: '字符串未闭合',
  key: '缺少双引号包裹的字段名',
  colon: '字段名后缺少冒号',
  separator: '值后缺少逗号或闭合符',
  extra: '对象结束后仍有额外内容',
  end: 'JSON 意外结束',
  number: '数字格式错误',
  token: '意外的 JSON 符号',
};

function location(text: string, offset: number) {
  const lines = text.slice(0, offset).split(/\r\n|\n|\r/);
  return { offset, line: lines.length, column: lines.at(-1)!.length + 1 };
}

// V8 对某些非法值只报告 Unexpected token。仅辅助查看首个异常词法位置，不参与业务解析。
function suspectOffset(body: string) {
  const token = /"(?:[^"\\]|\\.)*"|[ \t\r\n]+|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]/y;
  let previous = '';
  for (let at = 0; at < body.length;) {
    token.lastIndex = at;
    const value = token.exec(body)?.[0];
    if (!value) {
      const literal = ['true', 'false', 'null'].find(word => word[0] === body[at]);
      if (literal) for (const char of literal) {
        if (body[at] !== char) break;
        at++;
      }
      return at;
    }
    if (value.trim()) {
      if ([':', ',', '['].includes(previous) && [',', ':', '}', ']'].includes(value) &&
          !(previous === '[' && value === ']')) return at;
      previous = value;
    }
    at = token.lastIndex;
  }
}

export function inspectOutput(output: Available) {
  const { chunks, input } = output;
  const raw = chunks.join('');
  const body = input && raw.slice(input.start, input.end);
  const position = output.position ?? (body && output.syntax === 'token' ? suspectOffset(body) : undefined);
  if (!input || body === undefined || position === undefined) return { raw, body };
  const at = input.start + position;
  let chunk = 0, start = 0;
  while (chunk < chunks.length - 1 && start + chunks[chunk]!.length <= at) {
    start += chunks[chunk++]!.length;
  }
  const point = body.codePointAt(position);
  const error = {
    estimated: output.position === undefined,
    raw: location(raw, at), body: location(body, position), chunk, within: at - start,
    symbol: point === undefined ? '输入末尾' : JSON.stringify(String.fromCodePoint(point)),
    context: JSON.stringify(body.slice(Math.max(0, position - 28), position + 29)),
  };
  return { raw, body, error };
}
