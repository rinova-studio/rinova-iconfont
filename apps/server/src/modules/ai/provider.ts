import {
  ERROR_CODES,
  resolveChatEndpoint,
  trimTrailingSlash,
  OPENAI_VERSIONED_PREFIX_RE,
  readAiFrames,
  type AiChatMessage,
  type AiModelOption,
  type AiProvider,
  type ReasoningEffort,
} from '@rinova/shared';
import type { GenerationMetrics } from '../../diagnostics.js';
import { AppError } from '../../errors.js';
import { redactSecretFromText } from './crypto.js';

export interface AiCompletionRequest {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  systemPrompt: string;
  userPrompt: string;
  messages?: AiChatMessage[];
  generationCount?: number;
  metrics?: GenerationMetrics;
  reasoningEffort?: ReasoningEffort;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AiCompletionResult {
  text: string;
  reasoning?: string;
}

export interface AiListModelsRequest {
  provider: AiProvider;
  baseUrl: string;
  apiKey?: string | null;
  timeoutMs?: number;
}

export type AiFetchFn = (
  url: string,
  init: RequestInit,
) => Promise<{
  ok: boolean;
  status: number;
  headers?: Pick<Headers, 'get'>;
  body?: ReadableStream<Uint8Array> | null;
  text: () => Promise<string>;
}>;

export { resolveChatEndpoint };

export function resolveModelsEndpoint(provider: AiProvider, baseUrl: string): string {
  const base = trimTrailingSlash(baseUrl);
  if (provider === 'anthropic') {
    const root = base.replace(/\/messages$/i, '');
    return /\/v\d+$/i.test(root) ? `${root}/models` : `${root}/v1/models`;
  }
  if (provider === 'ollama') {
    if (base.endsWith('/api/tags')) {
      return base;
    }
    const root = base.replace(/\/api\/chat$/i, '').replace(/\/v1$/i, '');
    return `${root}/api/tags`;
  }
  const root = base.replace(/\/chat\/completions$/i, '');
  if (root.endsWith('/models')) {
    return root;
  }
  return OPENAI_VERSIONED_PREFIX_RE.test(root) ? `${root}/models` : `${root}/v1/models`;
}

function effortParams({ provider, reasoningEffort: effort }: AiCompletionRequest) {
  if (!effort) return {};
  if (provider === 'anthropic') {
    return effort === 'off' ? { thinking: { type: 'disabled' } } : { output_config: { effort } };
  }
  if (provider === 'ollama') return { think: effort === 'off' ? false : effort };
  return { reasoning_effort: effort === 'off' ? 'none' : effort };
}

// 只对本次确实发送的字段归因，禁止透传上游消息或根据 HTTP 状态猜测。
function checkEffortError(req: AiCompletionRequest, payload: unknown) {
  if (!req.reasoningEffort) return;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { /* 部分服务只返回纯文本 */ }
  }
  const outer = payload as { error?: unknown } | null;
  const error = outer?.error ?? payload;
  const detail = error as { param?: unknown; message?: unknown; code?: unknown } | null;
  const message = typeof error === 'string' ? error : detail?.message;
  const field = req.provider === 'anthropic'
    ? req.reasoningEffort === 'off' ? /\bthinking(?:\.type)?\b/i : /\b(?:output_config(?:\.effort)?|effort)\b/i
    : req.provider === 'ollama' ? /\bthink(?:ing)?\b/i : /\breasoning_effort\b/i;
  const rejection = /unsupported|not (?:supported|allowed|permitted|recognized|a valid)|does not support|unknown (?:parameter|field|argument)|invalid (?:value|parameter|type|effort|reasoning_effort|think)|must be|cannot (?:be )?(?:disabled|turned off|unmarshal)|extra inputs|不支持|不允许|无效|无法关闭|不能关闭/i;
  const param = typeof detail?.param === 'string' ? detail.param : '';
  const code = typeof detail?.code === 'string' ? detail.code : '';
  const text = typeof message === 'string' ? message.slice(0, 2048) : '';
  if (param && !field.test(param)) return;
  if ((field.test(param) && (/^(unsupported|invalid|unknown)_(parameter|value)$/.test(code) || rejection.test(text))) ||
      text.split(/[。;\n]/).some(line => field.test(line) && rejection.test(line))) {
    throw new AiStreamInterrupted('effort_incompatible');
  }
}

function buildAnthropicMessages(
  history: AiChatMessage[] | undefined,
  userPrompt: string,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!history?.length) {
    return [{ role: 'user', content: userPrompt }];
  }
  const normalized: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const item of history) {
    const content = item.content.trim();
    if (!content) continue;
    if (normalized.length === 0 && item.role !== 'user') continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === item.role) {
      prev.content += `\n\n${content}`;
    } else {
      normalized.push({ role: item.role, content });
    }
  }
  const last = normalized[normalized.length - 1];
  if (last && last.role === 'user') {
    last.content += `\n\n${userPrompt}`;
  } else {
    normalized.push({ role: 'user', content: userPrompt });
  }
  return normalized;
}

function buildStandardMessages(
  systemPrompt: string,
  history: AiChatMessage[] | undefined,
  userPrompt: string,
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const turns = (history ?? [])
    .filter((item) => item.content.trim().length > 0)
    .map((item) => ({ role: item.role, content: item.content }));
  return [
    { role: 'system', content: systemPrompt },
    ...turns,
    { role: 'user', content: userPrompt },
  ];
}

function extractSummaryItems(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    const parts: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        parts.push(item);
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (
        obj.type === 'reasoning.encrypted' ||
        obj.type === 'redacted_thinking' ||
        'encrypted_content' in obj
      ) {
        continue;
      }
      if (typeof obj.summary === 'string') parts.push(obj.summary);
      else if (typeof obj.text === 'string') parts.push(obj.text);
    }
    return parts.join('');
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (
      obj.type === 'reasoning.encrypted' ||
      obj.type === 'redacted_thinking' ||
      'encrypted_content' in obj
    ) {
      return '';
    }
    if (typeof obj.summary === 'string') return obj.summary;
    if (Array.isArray(obj.summary)) return extractSummaryItems(obj.summary);
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.content === 'string') return obj.content;
  }
  return '';
}

function extractOpenAiReasoningNode(node: Record<string, unknown> | undefined): string {
  if (!node) return '';
  if (node.reasoning_summary !== undefined) {
    const summary = extractSummaryItems(node.reasoning_summary);
    if (summary) return summary;
  }
  if (node.summary !== undefined) {
    const summary = extractSummaryItems(node.summary);
    if (summary) return summary;
  }
  if (Array.isArray(node.reasoning_details)) {
    const parts: string[] = [];
    for (const entry of node.reasoning_details) {
      if (!entry || typeof entry !== 'object') continue;
      const detail = entry as Record<string, unknown>;
      if (detail.type === 'reasoning.summary' && typeof detail.summary === 'string') {
        parts.push(detail.summary);
      } else if (detail.type === 'reasoning.text' && typeof detail.text === 'string') {
        parts.push(detail.text);
      }
    }
    if (parts.length > 0) return parts.join('');
    // 若仅包含 encrypted 等不可公开条目，则不回退暴露任何隐藏数据
    if (
      node.reasoning_details.some(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          (entry as Record<string, unknown>).type === 'reasoning.encrypted',
      ) &&
      typeof node.reasoning_content !== 'string' &&
      typeof node.reasoning !== 'string'
    ) {
      return '';
    }
  }
  if (typeof node.reasoning_content === 'string') return node.reasoning_content;
  if (typeof node.reasoning === 'string') return node.reasoning;
  if (node.reasoning && typeof node.reasoning === 'object') {
    return extractSummaryItems(node.reasoning);
  }
  return '';
}

export function extractPublicReasoningDelta(
  provider: AiProvider,
  part: Record<string, unknown>,
): string {
  if (provider === 'ollama') {
    const message = part.message as Record<string, unknown> | undefined;
    return typeof message?.thinking === 'string' ? message.thinking : '';
  }
  if (provider === 'anthropic') {
    if (part.type === 'content_block_start' && part.content_block && typeof part.content_block === 'object') {
      const block = part.content_block as Record<string, unknown>;
      if (block.type === 'redacted_thinking') return '';
      if (block.type === 'summary_text' && typeof block.text === 'string') return block.text;
      if (block.type === 'thinking') {
        if (typeof block.summary === 'string') return block.summary;
        if (typeof block.thinking === 'string') return block.thinking;
      }
      return '';
    }
    if (part.type === 'content_block_delta' && part.delta && typeof part.delta === 'object') {
      const delta = part.delta as Record<string, unknown>;
      if (delta.type === 'signature_delta' || delta.type === 'redacted_thinking_delta') return '';
      if (delta.type === 'summary_text_delta' && typeof delta.text === 'string') return delta.text;
      if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return delta.thinking;
      }
    }
    return '';
  }
  if (part.type === 'response.reasoning_summary_text.delta' && typeof part.delta === 'string') {
    return part.delta;
  }
  const choices = Array.isArray(part.choices) ? part.choices : [];
  const first = choices[0] as { delta?: Record<string, unknown> } | undefined;
  return extractOpenAiReasoningNode(first?.delta);
}

function extractPublicReasoningFromParsed(
  provider: AiProvider,
  parsed: Record<string, unknown>,
): string {
  if (provider === 'ollama') {
    const message = parsed.message as Record<string, unknown> | undefined;
    return typeof message?.thinking === 'string' ? message.thinking.trim() : '';
  }
  if (provider === 'anthropic') {
    const content = Array.isArray(parsed.content) ? parsed.content : [];
    const parts: string[] = [];
    for (const item of content) {
      if (!item || typeof item !== 'object') continue;
      const block = item as Record<string, unknown>;
      if (block.type === 'redacted_thinking') continue;
      if (block.type === 'thinking') {
        if (typeof block.summary === 'string' && block.summary) parts.push(block.summary);
        else if (typeof block.thinking === 'string' && block.thinking) parts.push(block.thinking);
      } else if (block.type === 'summary_text' && typeof block.text === 'string' && block.text) {
        parts.push(block.text);
      }
    }
    return parts.join('\n').trim();
  }
  const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
  const first = choices[0] as { message?: Record<string, unknown> } | undefined;
  return extractOpenAiReasoningNode(first?.message).trim();
}

function chatRequest(req: AiCompletionRequest, stream: boolean) {
  const url = resolveChatEndpoint(req.provider, req.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let body: Record<string, unknown>;

  if (req.provider === 'anthropic') {
    if (req.apiKey) {
      headers['x-api-key'] = req.apiKey;
    }
    headers['anthropic-version'] = '2023-06-01';
    body = {
      model: req.model,
      // M4 思考与正文共享额度。仅四案创作增加预算，连接检查和局部调整保持原值。
      max_tokens: req.generationCount === 4 && /^MiniMax-M4$/i.test(req.model) ? 16384 : 4096,
      system: req.systemPrompt,
      messages: buildAnthropicMessages(req.messages, req.userPrompt),
    };
  } else if (req.provider === 'ollama') {
    if (req.apiKey) {
      headers.Authorization = `Bearer ${req.apiKey}`;
    }
    body = {
      model: req.model,
      stream,
      format: 'json',
      messages: buildStandardMessages(req.systemPrompt, req.messages, req.userPrompt),
    };
  } else {
    if (req.apiKey) {
      headers.Authorization = `Bearer ${req.apiKey}`;
    }
    body = {
      model: req.model,
      messages: buildStandardMessages(req.systemPrompt, req.messages, req.userPrompt),
    };
  }

  Object.assign(body, effortParams(req));
  if (req.metrics) {
    req.metrics.phase = 'connect';
    req.metrics.protocol = req.provider;
    req.metrics.effort = req.reasoningEffort ?? 'default';
    if (typeof body.max_tokens === 'number') req.metrics.budget = body.max_tokens;
  }
  if (stream) body.stream = true;
  return { url, headers, body };
}

// 兼容协议可能将公开正文拆成多个文本块。不能把推理、工具调用或整个对象拼成答复。
function chatContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(block => (block?.type === 'text' || block?.type === 'output_text') && typeof block.text === 'string')
    .map(block => block.text)
    .join('');
}

export async function callAiProvider(
  req: AiCompletionRequest,
  fetchFn: AiFetchFn = fetch,
): Promise<AiCompletionResult> {
  const { url, headers, body } = chatRequest(req, false);
  const controller = new AbortController();
  const timer = req.signal
    ? undefined
    : setTimeout(() => controller.abort(), req.timeoutMs ?? 45_000);

  try {
    const response = await fetchFn(url, {
      redirect: 'error',
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: req.signal ?? controller.signal,
    });
    if (req.metrics) req.metrics.upstreamStatus = response.status;
    const rawText = await response.text();
    if (!response.ok) {
      if ([400, 422].includes(response.status)) checkEffortError(req, rawText);
      const safeSnippet = redactSecretFromText(rawText.slice(0, 200), req.apiKey);
      throw new Error(`上游 AI 服务返回 HTTP ${response.status}：${safeSnippet || '请求失败'}`);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (req.generationCount) throw new AiStreamInterrupted('format');
      throw new Error('上游 AI 服务返回了非 JSON 响应');
    }

    if (parsed?.error != null || parsed?.type === 'error') {
      checkEffortError(req, parsed);
      throw new AiStreamInterrupted('provider');
    }
    if (req.generationCount) {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new AiStreamInterrupted('format');
      if (req.provider === 'ollama' && parsed.done === false) throw new AiStreamInterrupted();
      const first = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
      const usage = parsed.usage as { output_tokens?: unknown; completion_tokens?: unknown } | undefined;
      checkStop(req, req.provider === 'anthropic' ? parsed.stop_reason
        : req.provider === 'ollama' ? parsed.done_reason : first?.finish_reason,
        usage?.output_tokens ?? usage?.completion_tokens ?? parsed.eval_count);
    }

    const reasoning = extractPublicReasoningFromParsed(req.provider, parsed) || undefined;

    if (req.provider === 'anthropic') {
      const content = Array.isArray(parsed.content) ? parsed.content : [];
      const textParts = content
        .filter((item): item is { type: string; text?: string } =>
          item?.type === 'text' && typeof item.text === 'string',
        )
        .map((item) => item.text ?? '')
        .join('')
        .trim();
      return { text: textParts, ...(reasoning ? { reasoning } : {}) };
    }

    if (req.provider === 'ollama') {
      const message = parsed.message as { content?: unknown } | undefined;
      const text = typeof message?.content === 'string' ? message.content : '';
      return { text, ...(reasoning ? { reasoning } : {}) };
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    const text = chatContent(first?.message?.content);
    return { text, ...(reasoning ? { reasoning } : {}) };
  } catch (err) {
    if (err instanceof AiStreamInterrupted) throw err;
    if (req.generationCount && err instanceof TypeError) throw new AiStreamInterrupted();
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('AI 服务请求超时，请检查网络或模型响应速度');
    }
    const rawMsg = err instanceof Error ? err.message : '连接 AI 服务失败';
    throw new Error(redactSecretFromText(rawMsg, req.apiKey));
  } finally {
    clearTimeout(timer);
  }
}

function normalizeModelEntry(raw: unknown): AiModelOption | null {
  if (typeof raw === 'string') {
    const id = raw.trim();
    return id ? { id } : null;
  }
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const idRaw = obj.id ?? obj.model ?? obj.name;
  if (typeof idRaw !== 'string' || !idRaw.trim()) {
    return null;
  }
  const id = idRaw.trim();
  const displayRaw = obj.display_name ?? obj.name;
  const name =
    typeof displayRaw === 'string' && displayRaw.trim() && displayRaw.trim() !== id
      ? displayRaw.trim()
      : undefined;
  const ownedBy =
    typeof obj.owned_by === 'string' && obj.owned_by.trim() ? obj.owned_by.trim() : undefined;
  return { id, name, ownedBy };
}

export async function listAiProviderModels(
  req: AiListModelsRequest,
  fetchFn: AiFetchFn = fetch,
): Promise<AiModelOption[]> {
  const timeoutMs = req.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const url = resolveModelsEndpoint(req.provider, req.baseUrl);
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (req.provider === 'anthropic') {
    if (req.apiKey) {
      headers['x-api-key'] = req.apiKey;
    }
    headers['anthropic-version'] = '2023-06-01';
  } else if (req.apiKey) {
    headers.Authorization = `Bearer ${req.apiKey}`;
  }

  try {
    const response = await fetchFn(url, {
      redirect: 'error',
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const rawText = await response.text();
    if (!response.ok) {
      const safeSnippet = redactSecretFromText(rawText.slice(0, 200), req.apiKey);
      throw new Error(`获取模型列表失败（HTTP ${response.status}）：${safeSnippet || '请求失败'}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('模型列表接口返回了非 JSON 响应，请检查服务地址与接口协议');
    }

    let rawList: unknown[] = [];
    if (Array.isArray(parsed)) {
      rawList = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.data)) {
        rawList = obj.data;
      } else if (Array.isArray(obj.models)) {
        rawList = obj.models;
      }
    }

    const seen = new Set<string>();
    const models: AiModelOption[] = [];
    for (const item of rawList) {
      const normalized = normalizeModelEntry(item);
      if (!normalized || seen.has(normalized.id)) {
        continue;
      }
      seen.add(normalized.id);
      models.push(normalized);
    }
    models.sort((a, b) => a.id.localeCompare(b.id));
    return models;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('获取模型列表超时，请检查服务地址和网络连通性');
    }
    const rawMsg = err instanceof Error ? err.message : '获取模型列表失败';
    throw new Error(redactSecretFromText(rawMsg, req.apiKey));
  } finally {
    clearTimeout(timer);
  }
}

const failures = {
  effort_incompatible: '模型服务不接受所选推理参数，请按模型文档更换档位或选择默认。',
  interrupted: '模型连接中断，请稍后重试',
  output_limit: '模型已达到输出上限，请简化描述或更换模型后重试',
  format: '模型回复格式不完整或无法解析，请重试',
  provider: '模型返回错误，请检查配置或稍后重试',
};

export class AiStreamInterrupted extends AppError {
  constructor(readonly reason: keyof typeof failures = 'interrupted') {
    super(502, ERROR_CODES.AI_PROVIDER_ERROR, failures[reason], { reason });
  }
}

function checkStop(req: AiCompletionRequest, reason: unknown, tokens: unknown) {
  if (req.metrics && typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens >= 0) {
    req.metrics.outputTokens = tokens;
  }
  if (reason == null || reason === '') return;
  const stop = reason === 'length' || reason === 'max_tokens' || reason === 'stop' ||
    reason === 'end_turn' || reason === 'stop_sequence' ? reason : 'other';
  if (req.metrics) req.metrics.stop = stop;
  if (stop === 'length' || stop === 'max_tokens') throw new AiStreamInterrupted('output_limit');
  if (stop === 'other') throw new AiStreamInterrupted('provider');
}

export async function streamAiProvider(
  req: AiCompletionRequest & { signal: AbortSignal },
  onConnected: () => void,
  onDelta: (text: string) => void,
  fetchFn: AiFetchFn = fetch,
  onReasoning?: (delta: string) => void,
): Promise<void> {
  const { url, headers, body } = chatRequest(req, true);
  const response = await fetchFn(url, {
    redirect: 'error',
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: req.signal,
  }).catch(() => {
    req.signal.throwIfAborted();
    throw new AiStreamInterrupted();
  });
  if (req.metrics) req.metrics.upstreamStatus = response.status;
  if (!response.ok || !response.body) {
    if (req.reasoningEffort && [400, 422].includes(response.status)) {
      checkEffortError(req, await response.text().catch(() => ''));
    } else await response.body?.cancel().catch(() => {});
    throw new AiStreamInterrupted(response.ok ? 'interrupted' : 'provider');
  }

  req.signal.throwIfAborted();
  if (req.metrics) req.metrics.phase = 'stream';
  onConnected();
  const ollama = req.provider === 'ollama';
  const anthropic = req.provider === 'anthropic';
  let ollamaFrames = 0;
  let singleJsonOllama = false;
  for await (const frame of readAiFrames(response.body, ollama, data => checkEffortError(req, data))) {
    req.signal.throwIfAborted();
    if (req.metrics) req.metrics.frames++;
    if (!ollama && !anthropic && frame.trim() === '[DONE]') return;
    let part;
    try {
      part = JSON.parse(frame);
    } catch {
      throw new AiStreamInterrupted('format');
    }
    if (!part || typeof part !== 'object' || Array.isArray(part)) throw new AiStreamInterrupted('format');
    if (part.error != null || part.type === 'error') {
      checkEffortError(req, part);
      throw new AiStreamInterrupted('provider');
    }
    if (onReasoning) {
      const reasoningDelta = extractPublicReasoningDelta(
        req.provider,
        part as Record<string, unknown>,
      );
      if (reasoningDelta) onReasoning(reasoningDelta);
    }
    const choice = part.choices?.[0];
    // 最后一帧可能同时含正文和终止原因。先交付完整候选，正文通道只读取答复文本。
    if (ollama) {
      ollamaFrames++;
      singleJsonOllama = part.done === undefined && typeof part.message?.content === 'string';
      onDelta(typeof part.message?.content === 'string' ? part.message.content : '');
    } else if (anthropic) {
      if (part.type === 'content_block_start' && part.content_block?.type === 'text' &&
          typeof part.content_block.text === 'string' && part.content_block.text) {
        onDelta(part.content_block.text);
      }
      if (part.type === 'content_block_delta') {
        onDelta(part.delta?.type === 'text_delta' && typeof part.delta.text === 'string' ? part.delta.text : '');
      }
    } else if (choice?.delta) {
      onDelta(chatContent(choice.delta.content));
    }
    checkStop(req, ollama ? part.done_reason : anthropic
      ? part.delta?.stop_reason ?? part.stop_reason ?? part.message?.stop_reason
      : choice?.finish_reason, part.usage?.output_tokens ?? part.usage?.completion_tokens ?? part.eval_count);
    if ((ollama && part.done === true) || (anthropic && part.type === 'message_stop')) return;
  }
  // 兼容明确返回普通 JSON 的本地服务。NDJSON 即使只收到一帧也必须有 done。
  if (ollamaFrames === 1 && singleJsonOllama &&
      response.headers?.get('content-type')?.includes('application/json')) return;
  throw new AiStreamInterrupted();
}
