import type { AiProvider } from '@rinova/shared';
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

export type AiFetchFn = (
  url: string,
  init: RequestInit,
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export async function callAiProvider(
  req: AiCompletionRequest,
  fetchFn: AiFetchFn = fetch,
): Promise<AiCompletionResult> {
  const timeoutMs = req.timeoutMs ?? 45_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const base = trimTrailingSlash(req.baseUrl);
  let url = '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let body: unknown;

  if (req.provider === 'anthropic') {
    url = base.endsWith('/v1/messages') ? base : `${base}/v1/messages`;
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
    url = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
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
    // openai or openai-compatible
    url = base.endsWith('/chat/completions')
      ? base
      : base.endsWith('/v1')
        ? `${base}/chat/completions`
        : `${base}/v1/chat/completions`;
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
        .filter((item): item is { type: string; text?: string } => Boolean(item && typeof item === 'object'))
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
