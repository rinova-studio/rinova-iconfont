import {
  ERROR_CODES,
  resolveChatEndpoint,
  trimTrailingSlash,
  OPENAI_VERSIONED_PREFIX_RE,
  readAiFrames,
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
  generationCount?: number;
  metrics?: GenerationMetrics;
  reasoningEffort?: ReasoningEffort;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AiCompletionResult {
  text: string;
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
      messages: [{ role: 'user', content: req.userPrompt }],
    };
  } else if (req.provider === 'ollama') {
    if (req.apiKey) {
      headers.Authorization = `Bearer ${req.apiKey}`;
    }
    body = {
      model: req.model,
      stream,
      format: 'json',
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
    };
  } else {
    if (req.apiKey) {
      headers.Authorization = `Bearer ${req.apiKey}`;
    }
    body = {
      model: req.model,
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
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
      const first = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
      const usage = parsed.usage as { output_tokens?: unknown; completion_tokens?: unknown } | undefined;
      checkStop(req, req.provider === 'anthropic' ? parsed.stop_reason
        : req.provider === 'ollama' ? parsed.done_reason : first?.finish_reason,
        usage?.output_tokens ?? usage?.completion_tokens ?? parsed.eval_count);
    }

    if (req.provider === 'anthropic') {
      const content = Array.isArray(parsed.content) ? parsed.content : [];
      const textParts = content
        .filter((item): item is { type: string; text?: string } =>
          item?.type === 'text' && typeof item.text === 'string',
        )
        .map((item) => item.text ?? '')
        .join('')
        .trim();
      return { text: textParts };
    }

    if (req.provider === 'ollama') {
      const message = parsed.message as { content?: unknown } | undefined;
      return { text: typeof message?.content === 'string' ? message.content : '' };
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    const text = typeof first?.message?.content === 'string' ? first.message.content : '';
    return { text };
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
  interrupted: '模型连接中断，请稍后重新生成',
  output_limit: '模型已达到输出上限，请简化描述或更换模型后重试',
  format: '模型返回的方案格式不完整或无法解析，请重新生成',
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
    const choice = part.choices?.[0];
    // 最后一帧可能同时含正文和终止原因。先交付完整候选，只读取公开文本。
    if (ollama) {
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
      onDelta(typeof choice.delta.content === 'string' ? choice.delta.content : '');
    }
    checkStop(req, ollama ? part.done_reason : anthropic
      ? part.delta?.stop_reason ?? part.stop_reason ?? part.message?.stop_reason
      : choice?.finish_reason, part.usage?.output_tokens ?? part.usage?.completion_tokens ?? part.eval_count);
    if ((ollama && part.done === true) || (anthropic && part.type === 'message_stop')) return;
  }
  throw new AiStreamInterrupted();
}
