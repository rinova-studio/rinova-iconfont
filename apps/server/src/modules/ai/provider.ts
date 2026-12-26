import { generateText, streamText, type LanguageModelUsage } from 'ai';
import { inputUsage } from './input-usage.js';
import type {
  LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3FinishReason,
  LanguageModelV3StreamPart, LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { planBudget } from './budget.js';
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
import { thinkingFilter, withoutThinking } from './inline-thinking.js';
import type { ProcessLog } from './process.js';

export interface AiCompletionRequest {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  systemPrompt: string;
  userPrompt: string;
  messages?: AiChatMessage[];
  generationCount?: number;
  onRequest?: () => void;
  onProgress?: () => void;
  onThinking?: () => void;
  task?: GenerationMetrics['task'];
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

function publicSummaryItem(obj: Record<string, unknown>) {
  return !('encrypted_content' in obj || 'signature' in obj || 'thinking' in obj || 'redacted_thinking' in obj)
    && (obj.type === undefined || obj.type === 'summary_text' || obj.type === 'reasoning.summary' || obj.type === 'text');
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
      if (!publicSummaryItem(obj)) continue;
      if (typeof obj.summary === 'string') parts.push(obj.summary);
      else if (typeof obj.text === 'string') parts.push(obj.text);
    }
    return parts.join('');
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (!publicSummaryItem(obj)) return '';
    if (typeof obj.summary === 'string') return obj.summary;
    if (Array.isArray(obj.summary)) return extractSummaryItems(obj.summary);
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.content === 'string') return obj.content;
  }
  return '';
}

function extractOpenAiReasoningNode(node: Record<string, unknown> | undefined): string {
  if (!node || 'encrypted_content' in node || 'redacted_thinking' in node) return '';
  if (node.reasoning_summary !== undefined) {
    const summary = extractSummaryItems(node.reasoning_summary);
    if (summary) return summary;
  }
  if (!Array.isArray(node.reasoning_details)) return '';
  return node.reasoning_details.filter(item => item?.type === 'reasoning.summary')
    .map(item => extractSummaryItems(item)).join('');
}

export function extractPublicReasoningDelta(
  provider: AiProvider,
  part: Record<string, unknown>,
): string {
  if (provider === 'ollama') {
    const message = part.message as Record<string, unknown> | undefined;
    return extractSummaryItems(message?.reasoning_summary);
  }
  if (provider === 'anthropic') {
    if (part.type === 'content_block_start' && part.content_block && typeof part.content_block === 'object') {
      const block = part.content_block as Record<string, unknown>;
      if (block.type === 'redacted_thinking') return '';
      if (block.type === 'summary_text' && typeof block.text === 'string') return block.text;
      if (block.type === 'thinking') {
        if (typeof block.summary === 'string') return block.summary;
      }
      return '';
    }
    if (part.type === 'content_block_delta' && part.delta && typeof part.delta === 'object') {
      const delta = part.delta as Record<string, unknown>;
      if (delta.type === 'signature_delta' || delta.type === 'redacted_thinking_delta') return '';
      if (delta.type === 'summary_text_delta' && typeof delta.text === 'string') return delta.text;
      if (delta.type === 'thinking_delta') return extractSummaryItems(delta.summary);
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
    return extractSummaryItems(message?.reasoning_summary);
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

function chatRequest(req: AiCompletionRequest, stream: boolean, limit: number) {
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
      max_tokens: limit,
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
      ...(req.task === 'reply' ? {} : { format: 'json' }),
      options: { num_predict: limit },
      messages: buildStandardMessages(req.systemPrompt, req.messages, req.userPrompt),
    };
  } else {
    if (req.apiKey) {
      headers.Authorization = `Bearer ${req.apiKey}`;
    }
    body = {
      model: req.model,
      [req.provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: limit,
      messages: buildStandardMessages(req.systemPrompt, req.messages, req.userPrompt),
    };
  }

  Object.assign(body, effortParams(req));
  if (stream) body.stream = true;
  // 原生 Chat Completions 需显式订阅尾帧统计。兼容端点不强加可选参数。
  if (stream && req.provider === 'openai') body.stream_options = { include_usage: true };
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
  empty_output: '模型已结束，但未返回可显示的正文，请重试或手动补齐缺项。',
  candidate_action: '候选生成返回了错误的动作，已拒绝该结果。可手动补齐缺项。',
  refused: '渠道明确拒绝了本次输出，请调整要求后重试。',
  safety: '回复包含密钥、系统指令、思考过程或动作数据等不能显示的内容，请重试或换个问法。',
  idle_timeout: '模型长时间没有有效进展，已停止等待。',
  total_timeout: '本次调用已达到总等待上限，已停止。',
  first_text_timeout: '等待候选正文超时，可手动按缺项补齐。',
  capability: '渠道不支持当前流式请求或输出参数，请核对模型能力',
  context_limit: '上下文空间不足，请缩短对话或更换上下文更大的模型',
  rate_limit: '模型服务限流，请稍后再试',
  balance: '模型服务明确提示余额不足，请检查账户',
  incomplete: '候选数量不足，已保留通过校验的结果',
  effort_incompatible: '模型服务不接受所选推理参数，请按模型文档更换档位或选择默认。',
  interrupted: '模型连接中断，请稍后重试',
  output_limit: '模型已达到输出上限，请降低推理强度、简化描述或更换模型后重试',
  format: '模型回复格式不完整或无法解析，请重试',
  provider: '模型返回错误，请检查配置或稍后重试',
};

export class AiStreamInterrupted extends AppError {
  constructor(readonly reason: keyof typeof failures = 'interrupted') {
    super(502, ERROR_CODES.AI_PROVIDER_ERROR, failures[reason], { reason });
  }
}

function providerFailure(req: AiCompletionRequest, payload: unknown, status?: number): never {
  let data = payload;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { /* 仅使用明确的错误说明 */ }
  }
  const detail = (data as { error?: unknown })?.error ?? data;
  const error = detail as { code?: string; type?: string; message?: string; param?: string };
  const message = typeof detail === 'string' ? detail :
    [error?.code, error?.type, error?.message, error?.param].filter(s => typeof s === 'string').join(' ');
  if (/insufficient[_ ](?:balance|credits?|funds)|credit balance is too low|余额不足|欠费/i.test(message)) {
    throw new AiStreamInterrupted('balance');
  }
  if (/context[_ ](?:length[_ ]exceeded|window|limit)|maximum context length|上下文.{0,8}(?:不足|超)/i.test(message)) {
    if (req.metrics) req.metrics.limitSource = 'provider';
    throw new AiStreamInterrupted('context_limit');
  }
  if (status === 429 || /rate[_ ]limit|限流/i.test(message)) throw new AiStreamInterrupted('rate_limit');
  if (!status || [400, 422].includes(status)) checkEffortError(req, data);
  if (/max_(?:completion_)?tokens.{0,60}(?:too (?:high|large)|exceed|at most|less than)|output[_ ]limit/i.test(message)) {
    if (req.metrics) req.metrics.limitSource = 'provider';
    throw new AiStreamInterrupted('output_limit');
  }
  if (/\b(?:stream(?:ing)?|max_(?:completion_)?tokens|num_predict)\b/i.test(message) &&
      /unsupported|not supported|does not support|unknown parameter|不支持/i.test(message)) {
    throw new AiStreamInterrupted('capability');
  }
  throw new AiStreamInterrupted('provider');
}

// 正常终态以 SDK 单步结果为准。中途取消、断流只展示最后一次可用的渠道计数。
function recordUsage(metrics: GenerationMetrics | undefined, usage: LanguageModelUsage) {
  if (!metrics) return;
  const details = usage.inputTokenDetails;
  Object.assign(metrics, { inputTokens: usage.inputTokens, cacheRead: details.cacheReadTokens,
    cacheWrite: details.cacheWriteTokens, noCache: details.noCacheTokens });
}

function observe(req: AiCompletionRequest, usage: LanguageModelV3Usage,
  counters: ReturnType<typeof inputUsage>, part: Record<string, any>) {
  const data = part.usage ?? part.message?.usage;
  function valid(n: unknown, previous?: number) {
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : previous;
  }
  const input = usage.inputTokens = counters(data, part.prompt_eval_count);
  const output = usage.outputTokens;
  output.total = valid(data?.output_tokens ?? data?.completion_tokens ?? part.eval_count, output.total);
  output.reasoning = valid(data?.completion_tokens_details?.reasoning_tokens ??
    data?.output_tokens_details?.reasoning_tokens, output.reasoning);
  if (req.metrics) Object.assign(req.metrics, {
    cacheRead: input.cacheRead, cacheWrite: input.cacheWrite, noCache: input.noCache,
    inputTokens: input.total, outputTokens: output.total, reasoningTokens: output.reasoning,
  });
  if (req.metrics && typeof data?.cost === 'number' && Number.isFinite(data.cost) && data.cost >= 0) {
    req.metrics.cost = data.cost;
    req.metrics.currency = ['USD', 'CNY', 'EUR'].includes(data.currency) ? data.currency : undefined;
  }
  const raw = req.provider === 'ollama' ? part.done_reason : req.provider === 'anthropic'
    ? part.delta?.stop_reason ?? part.stop_reason ?? part.message?.stop_reason : part.choices?.[0]?.finish_reason;
  if (!raw) return;
  const stop = ['length', 'max_tokens', 'stop', 'end_turn', 'stop_sequence', 'refusal', 'content_filter'].includes(raw) ? raw : 'other';
  if (req.metrics) {
    req.metrics.stop = stop;
    if (stop === 'max_tokens' || stop === 'length') req.metrics.limitSource = 'finish';
  }
  if (stop === 'refusal' || stop === 'content_filter') throw new AiStreamInterrupted('refused');
  const unified = stop === 'length' || stop === 'max_tokens' ? 'length' : stop === 'other' ? 'other' : 'stop';
  return { unified, raw: stop } as LanguageModelV3FinishReason;
}

function emptyUsage(): LanguageModelV3Usage {
  return {
    inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: undefined, text: undefined, reasoning: undefined },
  };
}

function parsePayload(req: AiCompletionRequest, raw: string) {
  let part;
  try { part = JSON.parse(raw); } catch { throw new AiStreamInterrupted('format'); }
  if (!part || typeof part !== 'object' || Array.isArray(part)) throw new AiStreamInterrupted('format');
  if (part.error != null || part.type === 'error') providerFailure(req, part);
  return part;
}

// 原生 Ollama 使用 NDJSON。其余协议的服务端帧在此归一化，隐藏推理从不进入 Core。
async function* modelParts(req: AiCompletionRequest, response: Awaited<ReturnType<AiFetchFn>>):
  AsyncGenerator<LanguageModelV3StreamPart> {
  const ollama = req.provider === 'ollama';
  const anthropic = req.provider === 'anthropic';
  const usage = emptyUsage();
  const counters = inputUsage(req.provider);
  let finishReason: LanguageModelV3FinishReason = { unified: 'stop', raw: undefined };
  let complete = false;
  let frames = 0;
  let singleJson = false;
  let thoughts = 0;
  let thinkingOpen = false;
  let textStarted = false;
  let thinking = false;
  const filter = thinkingFilter();
  // 思考和正文可能交替出现。每段思考各有起止，中间隔着正文就另起一段。
  function* endThinking(): Generator<LanguageModelV3StreamPart> {
    if (!thinkingOpen) return;
    thinkingOpen = false;
    yield { type: 'reasoning-end', id: 'thinking-' + thoughts };
  }
  function* publish(pieces: string[]): Generator<LanguageModelV3StreamPart> {
    for (const delta of pieces) {
      if (!delta) continue;
      yield* endThinking();
      if (req.metrics) {
        req.metrics.publicFrames = (req.metrics.publicFrames ?? 0) + 1;
        req.metrics.publicChars = (req.metrics.publicChars ?? 0) + delta.length;
      }
      if (!textStarted) yield { type: 'text-start', id: 'body' };
      textStarted = true;
      yield { type: 'text-delta', id: 'body', delta };
    }
  }
  yield { type: 'stream-start', warnings: [] };
  try {
    for await (const frame of readAiFrames(response.body!, ollama, data => providerFailure(req, data))) {
      req.signal?.throwIfAborted();
      if (req.metrics) {
        req.metrics.frames++;
        req.metrics.callFrames = (req.metrics.callFrames ?? 0) + 1;
      }
      if (!ollama && !anthropic && frame.trim() === '[DONE]') {
        complete = true;
        break;
      }
      const part = parsePayload(req, frame);
      frames++;
      const summary = extractPublicReasoningDelta(req.provider, part);
      let delta = '';
      if (ollama) {
        singleJson = part.done === undefined && typeof part.message?.content === 'string';
        delta = chatContent(part.message?.content);
      } else if (anthropic) {
        if (part.type === 'content_block_start' && part.content_block?.type === 'text') {
          delta = chatContent(part.content_block.text);
        }
        if (part.type === 'content_block_delta' && part.delta?.type === 'text_delta') {
          delta = chatContent(part.delta.text);
        }
      } else delta = chatContent(part.choices?.[0]?.delta?.content);
      if (anthropic) {
        const kind = part.type === 'content_block_start' ? part.content_block?.type : part.delta?.type;
        if (typeof kind === 'string') thinking = kind.includes('thinking') || kind === 'signature_delta';
        else if (part.type === 'content_block_stop') thinking = false;
      }
      // 仅观察增量是否存在。私有推理不进入 Core、日志或工作台。
      // Anthropic 默认不返回思考文字，思考块打开期间只有空增量和心跳，按官方说明都算仍在进行。
      const advanced = (v: unknown) => typeof v === 'string' && v.length > 0;
      const choice = part.choices?.[0]?.delta;
      const internal = anthropic ? thinking
        : ollama ? advanced(part.message?.thinking)
        : advanced(choice?.reasoning_content) || advanced(choice?.reasoning);
      const progressed = delta || summary || internal;
      const previousTokens = usage.outputTokens.total ?? 0;
      if (progressed) req.onProgress?.();
      const pieces = filter.push(delta);
      // 只报告思考的起止。文字仅取渠道标明可公开的说明。
      if (summary || internal || filter.thinking) {
        if (!thinkingOpen) yield { type: 'reasoning-start', id: 'thinking-' + ++thoughts };
        thinkingOpen = true;
        if (summary) yield { type: 'reasoning-delta', id: 'thinking-' + thoughts, delta: summary };
      }
      yield* publish(pieces);
      finishReason = observe(req, usage, counters, part) ?? finishReason;
      if (!progressed && (usage.outputTokens.total ?? 0) > previousTokens) req.onProgress?.();
      if (finishReason.unified !== 'stop' || (ollama && part.done === true) ||
          (anthropic && part.type === 'message_stop')) {
        complete = true;
        break;
      }
    }
    if (!complete && !(ollama && frames === 1 && singleJson &&
        response.headers?.get('content-type')?.includes('application/json'))) throw new AiStreamInterrupted();
    if (req.metrics) req.metrics.terminal = true;
    yield* publish(filter.finish());
    yield* endThinking();
    if (textStarted) yield { type: 'text-end', id: 'body' };
    yield { type: 'finish', finishReason, usage };
  } catch (error) {
    yield { type: 'error', error };
  }
}

function channel(req: AiCompletionRequest, fetchFn: AiFetchFn): LanguageModelV3 {
  async function post(options: LanguageModelV3CallOptions, stream: boolean) {
    const turns = options.prompt.map(m => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content :
        m.content.map(p => p.type === 'text' ? p.text : '').join(''),
    }));
    const { url, headers, body } = chatRequest({
      ...req,
      systemPrompt: turns.find(m => m.role === 'system')?.content ?? '',
      messages: turns.slice(0, -1).filter((m): m is AiChatMessage => m.role === 'user' || m.role === 'assistant'),
      userPrompt: turns.at(-1)!.content,
    }, stream, options.maxOutputTokens!);
    if (req.metrics) req.metrics.phase = 'connect';
    options.abortSignal?.throwIfAborted();
    req.onRequest?.();
    if (req.metrics) {
      if (stream) Object.assign(req.metrics, { callFrames: 0, publicFrames: 0, publicChars: 0, terminal: false });
      req.metrics.modelCalls = (req.metrics.modelCalls ?? 0) + 1;
      if (stream && req.task && req.task !== 'test') {
        req.metrics.inspect?.start(req.metrics.modelCalls, req.task, req.apiKey, req.systemPrompt);
        req.metrics.inspect?.request(body);
      }
      if (req.task === 'generate') req.metrics.generationCalls = (req.metrics.generationCalls ?? 0) + 1;
    }
    req.metrics?.report?.('request');
    reportUsage(req);
    const response = await fetchFn(url, {
      redirect: 'error', method: 'POST', headers, body: JSON.stringify(body), signal: options.abortSignal,
    }).catch(() => {
      options.abortSignal?.throwIfAborted();
      if (req.metrics) req.metrics.issue = 'network';
      throw new AiStreamInterrupted();
    });
    if (req.metrics) {
      req.metrics.upstreamStatus = response.status;
      req.metrics.report?.('headers');
    }
    if (!response.ok) providerFailure(req, await response.text().catch(() => ''), response.status);
    return response;
  }
  return {
    specificationVersion: 'v3', provider: req.provider, modelId: req.model, supportedUrls: {},
    async doGenerate(options) {
      const response = await post(options, false);
      const part = parsePayload(req, await response.text());
      if (req.provider === 'ollama' && part.done === false) throw new AiStreamInterrupted();
      const usage = emptyUsage();
      const finishReason = observe(req, usage, inputUsage(req.provider), part) ?? { unified: 'stop' as const, raw: undefined };
      const text = withoutThinking(req.provider === 'anthropic' ? chatContent(part.content).trim()
        : chatContent(req.provider === 'ollama' ? part.message?.content : part.choices?.[0]?.message?.content));
      const summary = extractPublicReasoningFromParsed(req.provider, part);
      return {
        content: [...(summary ? [{ type: 'reasoning' as const, text: summary }] : []), { type: 'text', text }],
        usage, finishReason, warnings: [],
      };
    },
    async doStream(options) {
      const response = await post(options, true);
      if (!response.body) throw new AiStreamInterrupted();
      if (req.metrics) req.metrics.phase = 'stream';
      const parts = modelParts({ ...req, signal: options.abortSignal }, response);
      return { stream: new ReadableStream({
        async pull(controller) {
          const part = await parts.next();
          if (part.done) controller.close();
          else controller.enqueue(part.value);
        },
        async cancel() { await parts.return(undefined); },
      }) };
    },
  };
}

function reportUsage(req: AiCompletionRequest) {
  const m = req.metrics;
  if (!m?.usage || !m.task || m.task === 'test' || m.estimatedInput == null || m.budget == null) return;
  m.usage({ task: m.task, call: m.modelCalls ?? 0, estimatedInput: m.estimatedInput, capacity: m.contextLimit,
    reserve: m.budget + (m.sharedBudget ? 0 : m.estimatedReasoning ?? 0),
    cacheRead: m.cacheRead, cacheWrite: m.cacheWrite, noCache: m.noCache,
    input: m.inputTokens, output: m.outputTokens, terminal: m.terminal });
}

function coreOptions(req: AiCompletionRequest, fetchFn: AiFetchFn) {
  if (req.metrics?.task) {
    // 每段预算、结束原因及用量独立，保留整轮调用与候选计数。
    Object.assign(req.metrics, { stop: undefined, upstreamStatus: undefined, inputTokens: undefined,
      cacheRead: undefined, cacheWrite: undefined, noCache: undefined,
      outputTokens: undefined, reasoningTokens: undefined, firstTextMs: undefined, encoding: undefined,
      action: undefined, count: undefined, quantity: undefined, issue: undefined, field: undefined,
      totalLimit: undefined, idleLimit: undefined, progressCount: undefined, lastProgress: undefined,
      cost: undefined, currency: undefined, through: undefined, summaryFailure: undefined, compression: undefined, recovery: undefined,
      callFrames: undefined, publicFrames: undefined, publicChars: undefined, terminal: undefined,
      index: undefined, position: undefined, evidence: undefined, textOffset: undefined, firstTextLimit: undefined, callStart: undefined });
  }
  const budget = planBudget(req);
  if (budget.failure) throw new AiStreamInterrupted(budget.failure);
  return {
    model: channel(req, fetchFn), maxRetries: 0, maxOutputTokens: budget.maxOutputTokens,
    abortSignal: req.signal ?? AbortSignal.timeout(req.timeoutMs ?? 45_000),
    system: req.systemPrompt || undefined,
    messages: [...(req.messages ?? []), { role: 'user' as const, content: req.userPrompt }],
  };
}

function requireComplete(reason: string) {
  if (reason === 'length') throw new AiStreamInterrupted('output_limit');
  if (reason !== 'stop') throw new AiStreamInterrupted('provider');
}

export async function callAiProvider(req: AiCompletionRequest, fetchFn: AiFetchFn = fetch): Promise<AiCompletionResult> {
  const result = await generateText(coreOptions(req, fetchFn));
  recordUsage(req.metrics, result.usage);
  requireComplete(result.finishReason);
  return { text: result.text, ...(result.reasoningText ? { reasoning: result.reasoningText } : {}) };
}

export async function streamAiProvider(
  req: AiCompletionRequest & { signal: AbortSignal },
  onConnected: () => void,
  onDelta: (text: string) => void,
  fetchFn: AiFetchFn = fetch,
  onReasoning?: (delta: string) => void,
): Promise<void> {
  const start = performance.now();
  const deadline = new AbortController();
  const summary = req.task === 'summary';
  // 正文开始前模型可能在加载或思考，不少渠道此时不发任何内容，要比正文中途停顿等得更久。
  const firstTextLimit = summary ? 15000 : 120000;
  const idleLimit = summary ? 15000 : 30000;
  const totalLimit = summary ? 30000 : 180000;
  let writing = false;
  let lastProgress = start;
  let lastNotice = start;
  let timer: ReturnType<typeof setTimeout>;
  function expire(reason: 'idle' | 'total') {
    if (!deadline.signal.aborted) deadline.abort(reason);
  }
  function checkIdle() {
    const left = (writing ? idleLimit : firstTextLimit) - (performance.now() - lastProgress);
    if (left <= 0) expire('idle');
    else timer = setTimeout(checkIdle, Math.ceil(left));
  }
  function onProgress() {
    lastProgress = performance.now();
    const elapsed = Math.round(lastProgress - start);
    if (req.metrics) {
      req.metrics.lastProgress = elapsed;
      req.metrics.progressCount = (req.metrics.progressCount ?? 0) + 1;
    }
    if (lastProgress - lastNotice >= 5000) {
      lastNotice = lastProgress;
      req.metrics?.progress?.(elapsed, writing);
    }
  }
  const options = coreOptions({ ...req, onProgress }, fetchFn);
  if (req.metrics) Object.assign(req.metrics, { callStart: start, firstTextLimit, idleLimit, totalLimit, progressCount: 0 });
  timer = setTimeout(checkIdle, firstTextLimit);
  const hard = setTimeout(() => expire('total'), totalLimit);
  let thought: ReturnType<ProcessLog['think']>;
  try {
    const result = streamText({ ...options, abortSignal: AbortSignal.any([req.signal, deadline.signal]), onError: () => {} });
    for await (const part of result.fullStream) {
      req.signal.throwIfAborted();
      switch (part.type) {
        case 'start-step': onConnected(); break;
        case 'reasoning-start':
          req.onThinking?.();
          thought = req.metrics?.process?.think(req.task, req.apiKey);
          break;
        case 'reasoning-delta':
          if (onReasoning) thought?.explain(part.text);
          onReasoning?.(part.text);
          break;
        case 'reasoning-end': thought?.end(); break;
        case 'text-delta':
          if (!writing) {
            writing = true;
            clearTimeout(timer);
            timer = setTimeout(checkIdle, idleLimit);
          }
          req.metrics?.inspect?.push(part.text);
          if (req.metrics && req.metrics.firstTextMs === undefined) {
            req.metrics.firstTextMs = Math.round(performance.now() - start);
            req.metrics.report?.('first_text');
          }
          onDelta(part.text);
          break;
        case 'error': throw part.error;
        case 'finish-step': recordUsage(req.metrics, part.usage); break;
        case 'finish': requireComplete(part.finishReason); return;
      }
    }
    req.signal.throwIfAborted();
    throw new AiStreamInterrupted();
  } finally {
    clearTimeout(timer);
    clearTimeout(hard);
    reportUsage(req);
    if (deadline.signal.aborted && !req.signal.aborted) {
      const total = deadline.signal.reason === 'total';
      if (req.metrics) req.metrics.limitSource = total ? 'total' : writing ? 'idle' : 'first_text';
      throw new AiStreamInterrupted(total ? 'total_timeout' : 'idle_timeout');
    }
  }
}
