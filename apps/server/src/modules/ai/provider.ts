import type { AiModelOption, AiProvider } from '@rinova/shared';
import { redactSecretFromText } from './crypto.js';

export interface AiCompletionRequest {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  systemPrompt: string;
  userPrompt: string;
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
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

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

export async function callAiProvider(
  req: AiCompletionRequest,
  fetchFn: AiFetchFn = fetch,
): Promise<AiCompletionResult> {
  const timeoutMs = req.timeoutMs ?? 45_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const url = resolveChatEndpoint(req.provider, req.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let body: unknown;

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
      stream: false,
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
      temperature: 0.4,
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
    };
  }

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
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
