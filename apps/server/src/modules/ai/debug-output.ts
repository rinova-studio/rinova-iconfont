import { aiDebugOutputSchema, aiDebugRequestSchema, type AiDebugRequest, type AiDebugOutput } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';

type Available = Extract<AiDebugOutput, { state: 'available' }>;
type Syntax = NonNullable<Available['syntax']>;

// 仅取错误类别。V8 错误消息本身可能带有模型片段，不能传输或记录。
function syntaxReason(message: string): Syntax {
  if (message.startsWith('Bad control character')) return 'control';
  if (message.startsWith('Bad escaped character') || message.startsWith('Unterminated escape')) return 'escape';
  if (message.startsWith('Bad Unicode escape')) return 'unicode';
  if (message.startsWith('Unterminated string')) return 'string';
  if (message.startsWith('Expected property') || message.startsWith('Expected double-quoted')) return 'key';
  if (message.startsWith("Expected ':'")) return 'colon';
  if (message.startsWith("Expected ','")) return 'separator';
  if (message.startsWith('Unexpected non-whitespace')) return 'extra';
  if (message.startsWith('Unexpected end')) return 'end';
  if (/^(No number|Missing digits|Unterminated fractional)/.test(message)) return 'number';
  return 'token';
}

const protocolMark = /RINOVA_(?:ACTION|REPLY|SCOPE|TOPIC|VERIFY|RECHECK|ICONS|SUMMARY)_V1/i;
// 系统指令只比对较长的整行。短句和格式示例可能正常出现在回答里。
function quotesSystem(text: string, system: string) {
  return system.split('\n').some(line => line.length >= 24 && !line.startsWith('{') && text.includes(line));
}

// 正文必须整段原样传送或整段拒绝。合并后再检查跨分片和 JSON 转义的敏感标记。
export function protectedText(raw: string, key: string | null | undefined, system: string) {
  const decoded = raw.replace(/\\u([\da-f]{4})|\\(["\\/nrt])/gi, (_, hex, char) =>
    hex ? String.fromCharCode(parseInt(hex, 16)) : char === 'n' || char === 'r' || char === 't' ? ' ' : char);
  return [raw, decoded].some(text =>
    (key?.trim() && text.includes(key.trim())) || redactSecretFromText(text) !== text ||
    /<\/?(?:think|thinking|reasoning|analysis|redacted_thinking|system)\b|["'](?:thinking|reasoning(?:_content)?|analysis|redacted_thinking|encrypted_content|signature|system|api[_-]?key|authorization)["']\s*:|\b(?:authorization|x-api-key|cookie)\s*:/i.test(text) ||
    protocolMark.test(text) || quotesSystem(text, system));
}

// 聊天正文只当文字显示，不解析也不执行。图形、网页标签、JSON 和请求头都可以正常讨论，
// 这里只拦平台密钥、系统指令和思考内容。
export function leakedText(text: string, key: string | null | undefined, system: string) {
  return (!!key?.trim() && text.includes(key.trim())) ||
    /<\/?(?:think|thinking|reasoning|analysis|redacted_thinking)\b|["'](?:thinking|reasoning_content|redacted_thinking|encrypted_content)["']\s*:/i.test(text) ||
    protocolMark.test(text) || quotesSystem(text, system);
}

// 只绑定一次 HTTP 请求。只消费 Core 的公开 text-delta，不读取渠道原始事件或推理字段。
export function createOutputInspector(send: (value: AiDebugOutput) => void,
  request: (value: AiDebugRequest) => void) {
  let active: Available | undefined;
  let guard: ((raw: string) => boolean) | undefined;
  let size = 0;
  return {
    start(call: number, task: Available['task'], key: string | null | undefined, system: string) {
      active = { state: 'available', task, call, chunks: [] };
      guard = text => protectedText(text, key, system);
      size = 0;
    },
    request(body: Record<string, unknown>) {
      if (!active) return;
      // 只投影实际发出的业务消息，排除 system、请求地址、请求头和渠道特有的隐藏配置。
      const messages = (body.messages as { role: string; content: string }[])
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .map(({ role, content }) => ({ role, content }));
      const outputField = body.options ? 'options.num_predict' : 'max_completion_tokens' in body ? 'max_completion_tokens'
        : 'max_tokens' in body ? 'max_tokens' : undefined;
      const effortField = body.thinking ? 'thinking.type' : body.output_config ? 'output_config.effort'
        : 'think' in body ? 'think' : 'reasoning_effort' in body ? 'reasoning_effort' : undefined;
      const result = aiDebugRequestSchema.safeParse({
        call: active.call, task: active.task, model: guard?.(String(body.model)) ? '—' : body.model,
        messages: messages.some(m => guard?.(m.content)) ? undefined : messages,
        includeUsage: (body.stream_options as { include_usage?: boolean })?.include_usage,
        stream: body.stream, format: body.format, outputField,
        budget: (body.options as { num_predict?: number })?.num_predict ?? (outputField && body[outputField]),
        effortField, effort: (body.thinking as { type?: string })?.type ??
          (body.output_config as { effort?: string })?.effort ?? body.think ?? body.reasoning_effort,
      });
      if (result.success) request(result.data);
    },
    push(delta: string) {
      if (!active || !delta) return;
      size += delta.length;
      if (size <= 2097152) active.chunks.push(delta);
    },
    input(kind: NonNullable<Available['input']>['kind'], start: number, length: number) {
      if (active) active.input = { kind, start, end: start + length };
    },
    syntax(message: string, position: number | undefined) {
      if (!active) return;
      active.syntax = syntaxReason(message);
      active.position = position ?? (active.syntax === 'end' && active.input
        ? active.input.end - active.input.start : undefined);
    },
    flush(position?: number) {
      if (!active) return;
      const value = active;
      active = undefined;
      const { task, call } = value;
      if (position !== undefined && value.input) value.position = position;
      const candidate = size > 2097152 ? { task, call, state: 'oversize' }
        : guard?.(value.chunks.join('')) ? { task, call, state: 'protected' } : value;
      guard = undefined;
      const result = aiDebugOutputSchema.safeParse(candidate);
      if (result.success) send(result.data);
    },
  };
}
