import { readAiFrames, type AiModelOption, type AiProvider, type ReasoningEffort } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';

export interface AiCompletionRequest {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  systemPrompt: string;
  userPrompt: string;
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
) => Promise<{ ok: boolean; status: number; body?: ReadableStream<Uint8Array> | null; text: () => Promise<string> }>;

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

const OPENAI_VERSIONED_PREFIX_RE = /(?:\/v\d+(?:alpha|beta)?(?:\/openai)?|\/openai)$/i;

export function resolveChatEndpoint(provider: AiProvider, baseUrl: string): string {
  const base = trimTrailingSlash(baseUrl);
  if (provider === 'anthropic') {
    if (base.endsWith('/messages')) {
      return base;
    }
    return /\/v\d+$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
  }
  if (provider === 'ollama') {
    return base.endsWith('/api/chat') ? base : `${base}/api/chat`;
  }
  if (base.endsWith('/chat/completions')) {
    return base;
  }
  return OPENAI_VERSIONED_PREFIX_RE.test(base)
    ? `${base}/chat/completions`
    : `${base}/v1/chat/completions`;
}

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

// 按实际 Chat Completions 端点和模型共同判断，不从协议名称猜测服务商。
const openAiEffortModels = new Set([
  'gpt-5.2', 'gpt-5.2-2025-12-11',
  'gpt-5.4', 'gpt-5.4-2026-03-05',
  'gpt-5.4-mini', 'gpt-5.4-mini-2026-03-17',
  'gpt-5.4-nano', 'gpt-5.4-nano-2026-03-17',
  'gpt-5.5', 'gpt-5.5-2026-04-23',
]);

export function supportedEfforts(
  config: Pick<AiCompletionRequest, 'provider' | 'baseUrl' | 'model'>,
): ReasoningEffort[] {
  const { provider, baseUrl, model } = config;
  if (provider !== 'openai' && provider !== 'openai-compatible') return [];
  const endpoint = resolveChatEndpoint(provider, baseUrl);
  if (endpoint === 'https://api.deepseek.com/v1/chat/completions' ||
      endpoint === 'https://api.deepseek.com/chat/completions') {
    // DeepSeek 将 medium 映射为 high，界面只提供独立档位。
    return ['deepseek-flash', 'deepseek-v4-pro'].includes(model) ? ['low', 'high'] : [];
  }
  if (endpoint === 'https://api.openai.com/v1/chat/completions' && openAiEffortModels.has(model)) {
    return ['low', 'medium', 'high'];
  }
  return [];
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
      max_tokens: 4096,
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
      ...(supportedEfforts(req).length ? {} : { temperature: 0.4 }),
      ...(req.reasoningEffort ? { reasoning_effort: req.reasoningEffort } : {}),
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
    };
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
  const timer = req.signal ? undefined : setTimeout(() => controller.abort(), req.timeoutMs ?? 45_000);

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: req.signal ?? controller.signal,
    });
    const rawText = await response.text();
    if (!response.ok) {
      const safeSnippet = redactSecretFromText(rawText.slice(0, 200), req.apiKey);
      throw new Error(`上游 AI 服务返回 HTTP ${response.status}：${safeSnippet || '请求失败'}`);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error('上游 AI 服务返回了非 JSON 响应');
    }

    if (req.provider === 'anthropic') {
      const content = Array.isArray(parsed.content) ? parsed.content : [];
      const textParts = content
        .filter(
          (item): item is { type: string; text?: string } =>
            Boolean(item && typeof item === 'object'),
        )
        .map((item) => item.text ?? '')
        .join('\n')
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

export class AiStreamInterrupted extends Error {}

export async function streamAiProvider(
  req: AiCompletionRequest & { signal: AbortSignal },
  onConnected: () => void,
  onDelta: (text: string) => void,
  fetchFn: AiFetchFn = fetch,
): Promise<void> {
  const { url, headers, body } = chatRequest(req, true);
  const response = await fetchFn(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: req.signal,
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('模型未接受生成请求');
  }

  onConnected();
  const ollama = req.provider === 'ollama';
  const anthropic = req.provider === 'anthropic';
  for await (const frame of readAiFrames(response.body, ollama)) {
    req.signal.throwIfAborted();
    if (!ollama && !anthropic && frame.trim() === '[DONE]') return;
    const part = JSON.parse(frame);
    if (part.error != null || part.type === 'error') throw new Error('模型返回错误');
    const choice = part.choices?.[0];
    const reason = ollama ? part.done_reason : anthropic ? part.delta?.stop_reason : choice?.finish_reason;
    if (reason && !['stop', 'end_turn', 'stop_sequence'].includes(reason)) {
      throw new AiStreamInterrupted();
    }
    // 仅提取最终答复通道。思考、签名、工具调用等内容均不拼入结果。
    if (ollama) {
      onDelta(typeof part.message?.content === 'string' ? part.message.content : '');
      if (part.done === true) return;
    } else if (anthropic) {
      if (part.type === 'message_stop') return;
      if (part.type === 'content_block_delta') {
        onDelta(part.delta?.type === 'text_delta' ? part.delta.text : '');
      }
    } else if (choice?.delta) {
      onDelta(typeof choice.delta.content === 'string' ? choice.delta.content : '');
    }
  }
  throw new AiStreamInterrupted();
}
