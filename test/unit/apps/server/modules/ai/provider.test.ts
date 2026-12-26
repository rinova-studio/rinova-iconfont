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

it.each(providers)('正文开始前静默 100 秒仍可继续，开始后静默 30 秒才停止 %s', async provider => {
  const slow = open(provider);
  await slow.wait(100);
  await slow.send(text(provider, '留白'), end(provider));
  expect(await slow.result).toBe('done');
  expect(slow.parts).toEqual(['留白']);

  const stuck = open(provider);
  await stuck.send(text(provider, '留白'));
  await stuck.wait(29);
  expect(stuck.metrics.limitSource).toBeUndefined();
  await stuck.wait(2);
  expect(await stuck.result).toBe('idle_timeout');
  expect(stuck.metrics).toMatchObject({ limitSource: 'idle', firstTextLimit: 120000, idleLimit: 30000, totalLimit: 180000 });
});

it('正文开始前 120 秒没有进展即停止，心跳不延期，与正文中途停顿分开记录', async () => {
  const run = open('anthropic');
  await run.wait(60);
  await run.send(line('anthropic', { type: 'message_start', message: { usage: { input_tokens: 9 } } }),
    line('anthropic', { type: 'ping' }));
  await run.wait(59);
  expect(run.metrics.limitSource).toBeUndefined();
  await run.wait(2);
  expect(await run.result).toBe('idle_timeout');
  expect(run.metrics.limitSource).toBe('first_text');
});

it('Anthropic 不返回思考文字时，思考块内的空增量和心跳都算仍在进行', async () => {
  const run = open('anthropic');
  await run.send(line('anthropic', { type: 'content_block_start', content_block: { type: 'thinking', thinking: '' } }));
  await run.wait(80);
  await run.send(line('anthropic', { type: 'ping' }));
  await run.wait(80);
  await run.send(line('anthropic', { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '' } }),
    line('anthropic', { type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'PRIVATE' } }),
    line('anthropic', { type: 'content_block_stop' }), text('anthropic', '留白'), end('anthropic'));
  expect(await run.result).toBe('done');
  expect(run.parts).toEqual(['留白']);
  expect(JSON.stringify(run.metrics)).not.toContain('PRIVATE');
});

it('思考块结束后，心跳不再延长等待', async () => {
  const run = open('anthropic');
  await run.send(line('anthropic', { type: 'content_block_start', content_block: { type: 'thinking', thinking: '' } }),
    line('anthropic', { type: 'content_block_stop' }));
  await run.wait(100);
  await run.send(line('anthropic', { type: 'ping' }));
  await run.wait(21);
  expect(await run.result).toBe('idle_timeout');
  expect(run.metrics.limitSource).toBe('first_text');
});

it('写在正文里的思考算进展，但不计入正文，也不提前切到 30 秒时限', async () => {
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

it('摘要沿用 15 秒时限', async () => {
  const run = open('openai', 'summary');
  await run.wait(16);
  expect(await run.result).toBe('idle_timeout');
  expect(run.metrics).toMatchObject({ firstTextLimit: 15000, idleLimit: 15000, totalLimit: 30000 });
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
