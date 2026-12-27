import { generateText, streamText, type LanguageModelUsage } from 'ai';
import { inputUsage } from './input-usage.js';
import type {
  LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3FinishReason,
  LanguageModelV3StreamPart, LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { planBudget } from './budget.js';
import { outputCeiling } from './model-specs.js';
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
  onData?: () => void;
  onThinking?: () => void;
  task?: GenerationMetrics['task'];
  metrics?: GenerationMetrics;
  reasoningEffort?: ReasoningEffort;
  signal?: AbortSignal;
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

// 模型思考多久都不限制，是否继续等由用户决定。误等只多花时间，误停会白白花掉已产生的费用，
// 所以要这么久收不到任何数据（含心跳）才视为连接失效。
const silenceLimit = 1_800_000;

// Node 自带的 fetch 在 5 分钟没有数据时会自行断开，不少渠道思考时恰好什么都不发。
// 用同一套内置实现另建连接池并取消这两个时限。取不到时退回默认行为。
let dispatcher: unknown;
function patientFetch(url: string, init: RequestInit) {
  if (dispatcher === undefined) {
    try {
      void new Response();
      const current = (globalThis as Record<symbol, unknown>)[Symbol.for('undici.globalDispatcher.1')] as object;
      const Pool = current.constructor as new (options: object) => unknown;
      dispatcher = new Pool({ headersTimeout: 0, bodyTimeout: 0 });
    } catch {
      dispatcher = null;
    }
  }
  return fetch(url, { ...init, ...(dispatcher ? { dispatcher } : {}) } as RequestInit);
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

function chatRequest(req: AiCompletionRequest, stream: boolean, limit: number | undefined) {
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
      ...(limit === undefined ? {} : { options: { num_predict: limit } }),
      messages: buildStandardMessages(req.systemPrompt, req.messages, req.userPrompt),
    };
  } else {
    if (req.apiKey) {
      headers.Authorization = `Bearer ${req.apiKey}`;
    }
    body = {
      model: req.model,
      ...(limit === undefined ? {} : { [req.provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: limit }),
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
  idle_timeout: '超过 30 分钟没有收到模型服务的任何数据，已停止等待。',
  first_text_timeout: '等待候选正文超时，可手动按缺项补齐。',
  capability: '渠道不支持当前流式请求或输出参数，请核对模型能力',
  context_limit: '上下文空间不足，请缩短对话或更换上下文更大的模型',
  rate_limit: '模型服务限流，请稍后再试',
  balance: '模型服务明确提示余额不足，请检查账户',
  incomplete: '候选数量不足，已保留通过校验的结果',
  effort_incompatible: '模型服务不接受所选推理参数，请按模型文档更换档位或选择默认。',
  interrupted: '模型连接中断，请稍后重试',
  output_limit: '模型单次输出的额度不够用，请减少枚数、降低推理强度或更换模型后重试',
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
  if (/max_(?:completion_)?tokens.{0,60}(?:too (?:high|large)|exceed|at most|less than|maximum|must be|> ?\d|超|不能大于)|(?:range|maximum).{0,40}max_(?:completion_)?tokens|output[_ ]limit/i.test(message)) {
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

// 模型返回的思考原文。签名和加密内容不是文字，不取。
function thoughtDelta(provider: AiProvider, part: ReturnType<typeof parsePayload>): string {
  const text = (value: unknown) => typeof value === 'string' ? value : '';
  if (provider === 'ollama') return text(part.message?.thinking);
  if (provider === 'anthropic') return text((part.type === 'content_block_start' ? part.content_block : part.delta)?.thinking);
  const delta = part.choices?.[0]?.delta;
  return text(delta?.reasoning_content) || text(delta?.reasoning);
}

// 原生 Ollama 使用 NDJSON。其余协议的服务端帧在此归一化。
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
  // 原文带标记，只供思考记录使用，不当作公开摘要交出。
  const original = (delta: string): LanguageModelV3StreamPart =>
    ({ type: 'reasoning-delta', id: 'thinking-' + thoughts, delta, providerMetadata: { rinova: { original: true } } });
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
    // 心跳和注释行也说明连接正常，按收到的原始数据判断，不要求有新内容。
    const body = response.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        req.onData?.();
        controller.enqueue(chunk);
      },
    }));
    for await (const frame of readAiFrames(body, ollama, data => providerFailure(req, data))) {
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
      const raw = thoughtDelta(req.provider, part);
      // Anthropic 默认不返回思考文字，思考块打开期间只有空增量和心跳，按官方说明都算仍在进行。
      const internal = anthropic ? thinking : !!raw;
      const progressed = delta || summary || internal;
      const previousTokens = usage.outputTokens.total ?? 0;
      if (progressed) req.onProgress?.();
      const pieces = filter.push(delta);
      // 摘要和原文同时到达时是同一份内容，只取摘要。
      const thought = (summary ? '' : raw) + filter.takeThought();
      if (summary || internal || filter.thinking || thought.trim()) {
        if (!thinkingOpen) yield { type: 'reasoning-start', id: 'thinking-' + ++thoughts };
        thinkingOpen = true;
        if (summary) yield { type: 'reasoning-delta', id: 'thinking-' + thoughts, delta: summary };
        if (thought) yield original(thought);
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
    const rest = filter.finish();
    const unfinished = filter.takeThought();
    if (unfinished && thinkingOpen) yield original(unfinished);
    yield* publish(rest);
    yield* endThinking();
    if (textStarted) yield { type: 'text-end', id: 'body' };
    yield { type: 'finish', finishReason, usage };
  } catch (error) {
    yield { type: 'error', error };
  }
}

// 本次运行中已确认的渠道输出上限，之后直接沿用，不再先被拒绝一次。
const learned = new Map<string, number>();
const channelKey = (req: AiCompletionRequest) => JSON.stringify([req.provider, req.baseUrl, req.model]);

// 额度超出渠道允许时会在生成前被拒绝，不产生用量。优先按渠道说明的数值调低，没有说明就逐级退到最低要求。
function lowerLimit(raw: string, reason: string, limit: number, baseline: number, input: number) {
  const window = reason === 'context_limit' && /context[ _](?:length|window|size)\D{0,30}(\d{4,8})/i.exec(raw)?.[1];
  const named = (window ? [Number(window) - input] : (raw.match(/(?<![\w.-])\d{4,7}(?![\w-]|\.\d)/g) ?? []).map(Number))
    .filter(n => n < limit);
  return Math.max(baseline, ...(named.length ? named : [[131072, 65536, 32768].find(n => n < limit) ?? 0]));
}

function channel(req: AiCompletionRequest, fetchFn: AiFetchFn, plan: ReturnType<typeof planBudget>): LanguageModelV3 {
  async function post(options: LanguageModelV3CallOptions, stream: boolean) {
    const turns = options.prompt.map(m => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content :
        m.content.map(p => p.type === 'text' ? p.text : '').join(''),
    }));
    const request = {
      ...req,
      systemPrompt: turns.find(m => m.role === 'system')?.content ?? '',
      messages: turns.slice(0, -1).filter((m): m is AiChatMessage => m.role === 'user' || m.role === 'assistant'),
      userPrompt: turns.at(-1)!.content,
    };
    if (req.metrics) req.metrics.phase = 'connect';
    options.abortSignal?.throwIfAborted();
    req.onRequest?.();
    if (req.metrics) {
      if (stream) Object.assign(req.metrics, { callFrames: 0, publicFrames: 0, publicChars: 0, terminal: false });
      req.metrics.modelCalls = (req.metrics.modelCalls ?? 0) + 1;
      if (stream && req.task && req.task !== 'test') {
        req.metrics.inspect?.start(req.metrics.modelCalls, req.task, req.apiKey, req.systemPrompt);
      }
      if (req.task === 'generate') req.metrics.generationCalls = (req.metrics.generationCalls ?? 0) + 1;
    }
    let limit = options.maxOutputTokens;
    let named = false;
    for (let attempt = 0; ; attempt++) {
      const { url, headers, body } = chatRequest(request, stream, limit);
      if (req.metrics) {
        req.metrics.budget = limit;
        if (stream && req.task && req.task !== 'test') req.metrics.inspect?.request(body);
        req.metrics.report?.('request');
      }
      reportUsage(req);
      const response = await fetchFn(url, {
        redirect: 'error', method: 'POST', headers, body: JSON.stringify(body), signal: options.abortSignal,
      }).catch(() => {
        options.abortSignal?.throwIfAborted();
        if (req.metrics) req.metrics.issue = 'network';
        throw new AiStreamInterrupted();
      });
      req.onData?.();
      if (req.metrics) {
        req.metrics.upstreamStatus = response.status;
        req.metrics.report?.('headers');
      }
      if (response.ok) {
        if (named && limit! > plan.baseline) learned.set(channelKey(req), limit!);
        return response;
      }
      const raw = await response.text().catch(() => '');
      try {
        providerFailure(req, raw, response.status);
      } catch (error) {
        const reason = error instanceof AiStreamInterrupted ? error.reason : '';
        // 有的服务把请求额度计入每分钟限额或预扣余额，额度过大时单次请求就会被拒绝。
        const related = reason === 'output_limit' || reason === 'context_limit' ||
          (reason === 'provider' && /token/i.test(raw)) || (reason === 'rate_limit' && /too large/i.test(raw));
        // 上下文不足多半是输入本身太长，只再试一次。
        if (attempt > (reason === 'context_limit' ? 0 : 2) || limit === undefined || limit <= plan.baseline || !related ||
            ![400, 402, 413, 422, 429].includes(response.status)) throw error;
        limit = attempt > 1 ? plan.baseline : lowerLimit(raw, reason, limit, plan.baseline, plan.estimatedInput);
        // 上下文不足和余额不够都随本次请求变化，不记下来。
        named = reason === 'output_limit';
        if (req.metrics) req.metrics.limitSource = undefined;
      }
    }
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
  if (!m?.usage || !m.task || m.task === 'test' || m.estimatedInput == null) return;
  m.usage({ task: m.task, call: m.modelCalls ?? 0, estimatedInput: m.estimatedInput, capacity: m.contextLimit,
    reserve: (m.estimatedBody ?? 0) + (m.estimatedReasoning ?? 0),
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
      idleLimit: undefined, progressCount: undefined, lastProgress: undefined,
      cost: undefined, currency: undefined, through: undefined, summaryFailure: undefined, compression: undefined, recovery: undefined,
      callFrames: undefined, publicFrames: undefined, publicChars: undefined, terminal: undefined,
      index: undefined, position: undefined, evidence: undefined, textOffset: undefined, callStart: undefined });
  }
  const budget = planBudget(req);
  if (budget.failure) throw new AiStreamInterrupted(budget.failure);
  const ceiling = outputCeiling(req, budget);
  const known = learned.get(channelKey(req));
  return {
    model: channel(req, fetchFn, budget), maxRetries: 0,
    maxOutputTokens: ceiling && known ? Math.max(budget.baseline, Math.min(ceiling, known)) : ceiling,
    // 非流式调用在完成前没有任何数据。调用方没有给出停止信号时，才用同一时限兜底。
    abortSignal: req.signal ?? AbortSignal.timeout(silenceLimit),
    system: req.systemPrompt || undefined,
    messages: [...(req.messages ?? []), { role: 'user' as const, content: req.userPrompt }],
  };
}

function requireComplete(reason: string) {
  if (reason === 'length') throw new AiStreamInterrupted('output_limit');
  if (reason !== 'stop') throw new AiStreamInterrupted('provider');
}

export async function callAiProvider(req: AiCompletionRequest, fetchFn: AiFetchFn = patientFetch): Promise<AiCompletionResult> {
  const result = await generateText(coreOptions(req, fetchFn));
  recordUsage(req.metrics, result.usage);
  requireComplete(result.finishReason);
  return { text: result.text, ...(result.reasoningText ? { reasoning: result.reasoningText } : {}) };
}

export async function streamAiProvider(
  req: AiCompletionRequest & { signal: AbortSignal },
  onConnected: () => void,
  onDelta: (text: string) => void,
  fetchFn: AiFetchFn = patientFetch,
  onReasoning?: (delta: string) => void,
): Promise<void> {
  const start = performance.now();
  const silent = new AbortController();
  let writing = false;
  let lastNotice = start;
  function onProgress() {
    const now = performance.now();
    const elapsed = Math.round(now - start);
    if (req.metrics) {
      req.metrics.lastProgress = elapsed;
      req.metrics.progressCount = (req.metrics.progressCount ?? 0) + 1;
    }
    if (now - lastNotice >= 5000) {
      lastNotice = now;
      req.metrics?.progress?.(elapsed, writing);
    }
  }
  const options = coreOptions({ ...req, onProgress, onData: () => timer.refresh() }, fetchFn);
  if (req.metrics) Object.assign(req.metrics, { callStart: start, idleLimit: silenceLimit, progressCount: 0 });
  const timer = setTimeout(() => silent.abort(), silenceLimit);
  let thought: ReturnType<ProcessLog['think']>;
  try {
    const result = streamText({ ...options, abortSignal: AbortSignal.any([req.signal, silent.signal]), onError: () => {} });
    for await (const part of result.fullStream) {
      req.signal.throwIfAborted();
      switch (part.type) {
        case 'start-step': onConnected(); break;
        case 'reasoning-start':
          req.onThinking?.();
          thought = req.metrics?.process?.think(req.task, req.apiKey);
          break;
        case 'reasoning-delta':
          thought?.add(part.text);
          if (!part.providerMetadata?.rinova?.original) onReasoning?.(part.text);
          break;
        case 'reasoning-end': thought?.end(); break;
        case 'text-delta':
          writing = true;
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
    reportUsage(req);
    if (silent.signal.aborted && !req.signal.aborted) {
      if (req.metrics) req.metrics.limitSource = writing ? 'idle' : 'first_text';
      throw new AiStreamInterrupted('idle_timeout');
    }
  }
}
