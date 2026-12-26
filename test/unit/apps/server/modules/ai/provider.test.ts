import { afterEach, expect, it, vi } from 'vitest';
import type { GenerationMetrics } from '@src/server/diagnostics.js';
import { callAiProvider, streamAiProvider, type AiCompletionRequest } from '@src/server/modules/ai/provider.js';

type Provider = AiCompletionRequest['provider'];
const providers: Provider[] = ['openai', 'openai-compatible', 'anthropic', 'ollama'];
const line = (provider: Provider, part: object | string) =>
  (provider === 'ollama' ? '' : 'data: ') + (typeof part === 'string' ? part : JSON.stringify(part)) +
  (provider === 'ollama' ? '\n' : '\n\n');
const text = (provider: Provider, content: string) => line(provider, provider === 'anthropic'
  ? { type: 'content_block_delta', delta: { type: 'text_delta', text: content } }
  : provider === 'ollama' ? { message: { content }, done: false } : { choices: [{ delta: { content } }] });
const end = (provider: Provider) => line(provider, provider === 'anthropic' ? { type: 'message_stop' }
  : provider === 'ollama' ? { message: { content: '' }, done: true } : '[DONE]');

afterEach(() => vi.useRealTimers());

function open(provider: Provider, task: AiCompletionRequest['task'] = 'chat') {
  vi.useFakeTimers();
  let writer!: ReadableStreamDefaultController<Uint8Array>;
  const metrics: GenerationMetrics = { phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0 };
  const parts: string[] = [];
  const done = streamAiProvider({ provider, task, metrics, model: 'unit', baseUrl: 'https://example.invalid',
    systemPrompt: '', userPrompt: '留白有什么用', signal: new AbortController().signal }, () => {}, part => parts.push(part),
  async (_, init) => new Response(new ReadableStream<Uint8Array>({
    start(c) {
      writer = c;
      init.signal!.addEventListener('abort', () => c.error(new Error('abort')), { once: true });
    },
  })));
  const result = done.then(() => 'done', error => error.reason);
  return {
    parts, metrics, result,
    // 先走完已排队的读取，再推进时间。
    wait: (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000),
    async send(...lines: string[]) {
      await vi.advanceTimersByTimeAsync(0);
      for (const item of lines) writer.enqueue(new TextEncoder().encode(item));
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

it.each(providers)('正文前后静默 29 分钟都继续等，30 分钟没有任何数据才停止 %s', async provider => {
  const slow = open(provider);
  await slow.wait(1740);
  await slow.send(text(provider, '留白'));
  await slow.wait(1740);
  await slow.send(text(provider, '很重要'), end(provider));
  expect(await slow.result).toBe('done');
  expect(slow.parts).toEqual(['留白', '很重要']);

  const stuck = open(provider);
  await stuck.send(text(provider, '留白'));
  await stuck.wait(1799);
  expect(stuck.metrics.limitSource).toBeUndefined();
  await stuck.wait(2);
  expect(await stuck.result).toBe('idle_timeout');
  expect(stuck.metrics).toMatchObject({ limitSource: 'idle', idleLimit: 1_800_000 });
});

it('心跳和注释说明连接正常，任何时候收到都重新计时，但不算作进展', async () => {
  const run = open('anthropic');
  await run.send(line('anthropic', { type: 'content_block_start', content_block: { type: 'thinking', thinking: '' } }),
    line('anthropic', { type: 'content_block_stop' }));
  const seen = run.metrics.progressCount;
  for (const beat of [line('anthropic', { type: 'ping' }), ': keep-alive\n\n', line('anthropic', { type: 'ping' })]) {
    await run.wait(1500);
    await run.send(beat);
  }
  expect(run.metrics.progressCount).toBe(seen);
  await run.wait(1801);
  expect(await run.result).toBe('idle_timeout');
  expect(run.metrics.limitSource).toBe('first_text');
});

it('写在正文里的思考算进展，但不计入正文', async () => {
  const run = open('openai-compatible');
  await run.send(text('openai-compatible', '<think>先'));
  await run.wait(70);
  await run.send(text('openai-compatible', '想一想'));
  expect(run.metrics.firstTextMs).toBeUndefined();
  await run.wait(70);
  await run.send(text('openai-compatible', '</think>\n留白'), end('openai-compatible'));
  expect(await run.result).toBe('done');
  expect(run.parts).toEqual(['留白']);
  expect(run.metrics).toMatchObject({ firstTextMs: 140000, publicChars: 2 });
});

// 额度超出渠道允许时在生成前就被拒绝，不产生用量，可以调低后再发。
async function limits(replies: [number, string][], model: string, count = 1) {
  const sent: (number | undefined)[] = [];
  const metrics: GenerationMetrics = { phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0 };
  const result = await streamAiProvider({ provider: 'openai-compatible', task: 'generate', generationCount: count, metrics, model,
    baseUrl: 'https://example.invalid', systemPrompt: '', userPrompt: '太阳', signal: new AbortController().signal }, () => {}, () => {},
  async (_, init) => {
    sent.push(JSON.parse(String(init.body)).max_tokens);
    const next = replies.shift();
    return next ? new Response(JSON.stringify({ error: { message: next[1] } }), { status: next[0] })
      : new Response(text('openai-compatible', '好') + end('openai-compatible'));
  }).then(() => 'done', error => error.reason);
  return { sent, result, metrics };
}

it.each([
  ['max_tokens: 131072 > 8192, which is the maximum allowed number of output tokens', 400, 8192],
  ['Invalid max_tokens value, the valid range of max_tokens is [1, 8192]', 400, 8192],
  ['Range of max_tokens should be [1, 16384]', 400, 16384],
  ['max_tokens is too large', 400, 65536],
  ['This request requires more credits, or fewer max_tokens. You requested up to 131072 tokens, but can only afford 9000', 402, 9000],
  ['Request too large for model: Limit 12000, Requested 132000 tokens per minute', 413, 12000],
] as const)('渠道拒绝额度时按其说明调低后重发 %s', async (message, status, next) => {
  const model = 'limit-' + message.length;
  const first = await limits([[status, message]], model);
  expect(first).toMatchObject({ result: 'done', sent: [131072, next] });
  expect(first.metrics).toMatchObject({ modelCalls: 1, generationCalls: 1, budget: next, limitSource: undefined });
  // 渠道的固定上限只需被告知一次。余额和每分钟限额会变，不沿用。
  const again = await limits([], model);
  expect(again.sent).toEqual([status === 400 ? next : 131072]);
});

it('上下文装不下时按剩余空间只再试一次，仍不行就如实报错', async () => {
  const message = "This model's maximum context length is 32768 tokens. However, you requested 131072 tokens";
  const fit = await limits([[400, message]], 'window');
  expect(fit.result).toBe('done');
  expect(fit.sent[1]).toBe(32768 - fit.metrics.estimatedInput!);
  const long = await limits([[400, message], [400, message]], 'window');
  expect(long).toMatchObject({ result: 'context_limit', metrics: { limitSource: 'provider' } });
  expect(long.sent).toHaveLength(2);
});

it('没有说明数值时逐级调低，最多三次，与额度无关的拒绝不重发', async () => {
  const refused = await limits(Array.from({ length: 5 }, () => [400, 'max_tokens is too large']), 'never', 4);
  expect(refused).toMatchObject({ result: 'output_limit', sent: [131072, 65536, 32768, 10240] });
  // 目录里有更高上限的模型也从中间档位试起，不直接退到保守额度。
  const known = await limits([[400, 'max_tokens is too large']], 'MiniMax-M4');
  expect(known).toMatchObject({ result: 'done', sent: [262144, 131072] });
  for (const [status, message, reason] of [[429, 'rate limit reached', 'rate_limit'], [400, 'bad request', 'provider'],
    [402, 'insufficient balance', 'balance'], [500, 'max_tokens is too large', 'output_limit']] as const) {
    expect(await limits([[status, message]], 'other')).toMatchObject({ result: reason, sent: [131072] });
  }
});

it.each(providers)('开头的思考块不进入正文，流式与非流式一致 %s', async provider => {
  const raw = '<think>先想 {"action":"generate"}</think>\n{"action":"respond"}';
  const request = { provider, model: 'unit', baseUrl: 'https://example.invalid', systemPrompt: '', userPrompt: '你好' };
  let streamed = '';
  await streamAiProvider({ ...request, signal: new AbortController().signal }, () => {}, part => { streamed += part; },
    async () => new Response(raw.match(/[\s\S]{1,4}/g)!.map(s => text(provider, s)).join('') + end(provider)));
  expect(streamed).toBe('{"action":"respond"}');
  const whole = await callAiProvider(request, async () => Response.json(provider === 'anthropic' ? { content: [{ type: 'text', text: raw }] }
    : provider === 'ollama' ? { message: { content: raw }, done: true } : { choices: [{ message: { content: raw } }] }));
  expect(whole.text).toBe('{"action":"respond"}');
});
