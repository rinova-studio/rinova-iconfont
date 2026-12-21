import { aiGenerateSchema, type AiGenerationEvent } from '@rinova/shared';
import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { createOrm, openSqliteDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { AiStreamInterrupted, supportedEfforts, streamAiProvider, type AiFetchFn } from './provider.js';
import { candidateStream } from './candidate-stream.js';
import { aiRoutes } from './routes.js';
import { createAiService } from './service.js';

const request = {
  provider: 'openai' as const,
  baseUrl: 'https://example.invalid',
  model: 'model',
  userPrompt: '虎头',
  systemPrompt: '',
  signal: new AbortController().signal,
};
const icon = { name: '虎}头', svg: '<svg viewBox="0 0 24 24"><path d="M3 3H20V20Z"/></svg>' };
function delta(content: string) {
  return 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n';
}

it('在下一枚到达前发布已净化候选，过滤思考内容与危险 SVG', async () => {
  const sqlite = openSqliteDatabase(':memory:');
  try {
    runMigrations(sqlite);
    let writer!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { writer = c; } });
    const fetchFn: AiFetchFn = async (_, init) => {
      const input = JSON.parse(String(init.body));
      if (input.stream) return new Response(stream);
      return Response.json({ choices: [{ message: { content: JSON.stringify(icon) } }] });
    };
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn });
    service.updateAdminConfig({
      provider: 'openai', mode: 'cloud', model: 'model', apiKey: 'sk-private-secret',
      baseUrl: request.baseUrl,
    });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    await expect(service.generateCandidates({ prompt: '虎头', count: 2, reasoningEffort: 'high' }))
      .rejects.toMatchObject({ statusCode: 400, code: 'AI_INVALID_REQUEST' });
    const events: AiGenerationEvent[] = [];
    const pending = service.generateCandidates({ prompt: '虎头', count: 2 }, request.signal,
      event => events.push(event));
    const send = (s: string) => writer.enqueue(new TextEncoder().encode(s));
    send('data: {"choices":[{"delta":{"reasoning_content":"private"}}]}\n\n');
    send(delta('{"concept":"我会用留白勾出虎纹。","candidates":['));
    for (const c of JSON.stringify(icon)) send(delta(c));
    await vi.waitFor(() => expect(events.some(e => e.type === 'candidate')).toBe(true));
    send(delta(',' + JSON.stringify({ svg: '<svg><script>private</script></svg>' }) + ']}'));
    send('data: [DONE]\n\n');
    writer.close();
    const result = await pending;
    expect(result.candidates).toHaveLength(1);
    expect(events.filter(e => e.type === 'candidate')).toHaveLength(1);
    expect(events).toContainEqual({ type: 'concept', text: '我会用留白勾出虎纹。' });
    expect(events).toContainEqual({ type: 'rejected' });
    expect(JSON.stringify(events)).not.toMatch(/private|script/);
  } finally {
    sqlite.close();
  }
});

it('拒绝缺少结束帧的流和中途报错，不回显错误体', async () => {
  const read = (data: string) => streamAiProvider(request, vi.fn(), vi.fn(), async () => new Response(data));
  await expect(read(delta('{}'))).rejects.toBeInstanceOf(AiStreamInterrupted);
  await expect(read('data: {"error":"private"}\n\ndata: [DONE]\n\n')).rejects.toThrow('模型返回错误');
});

it('向上游传递取消信号并开启流模式', async () => {
  const controller = new AbortController();
  const pending = streamAiProvider({ ...request, signal: controller.signal }, vi.fn(), vi.fn(),
    async (_, init) => {
      expect(init.signal).toBe(controller.signal);
      expect(JSON.parse(String(init.body)).stream).toBe(true);
      return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

it('读取 Anthropic SSE 公开文本与 Ollama NDJSON，忽略私有字段', async () => {
  const output: string[] = [];
  const receive = (s: string) => output.push(s);
  await streamAiProvider({ ...request, provider: 'anthropic' }, vi.fn(), receive, async () =>
    new Response('data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"private"}}\n\n' +
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"虎"}}\n\ndata: {"type":"message_stop"}\n\n'));
  await streamAiProvider({ ...request, provider: 'ollama' }, vi.fn(), receive, async () =>
    new Response('{"message":{"content":"头","thinking":"private"}}\n{"done":true}'));
  expect(output.join('')).toBe('虎头');
});

it('流已开始后只发送安全错误终帧，普通 JSON 调用保持原响应', async () => {
  const app = Fastify();
  const sqlite = openSqliteDatabase(':memory:');
  try {
    const aiService = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit' });
    const result = { candidates: [], requestedCount: 4, rejectedCount: 4, rejectedReasons: [], usedReference: false };
    aiService.generateCandidates = async (_, _signal, emit) => {
      if (!emit) return result;
      emit({ type: 'started' });
      throw new Error('private');
    };
    app.register(aiRoutes, { aiService });
    const base = { url: '/api/ai/generate', method: 'POST' as const, payload: { prompt: '虎头' } };
    const res = await app.inject({ ...base, headers: { accept: 'text/event-stream' } });
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.body).toBe('data: {"type":"started"}\n\ndata: {"type":"error","code":"provider"}\n\n');
    expect((await app.inject(base)).json()).toEqual(result);
  } finally {
    await app.close();
    sqlite.close();
  }
});

it('构思在字符串闭合前推送，跨帧转义完整后才显示，随后逐枚发布', () => {
  const events: AiGenerationEvent[] = [];
  const accept = vi.fn();
  const stream = candidateStream(1, event => events.push(event), accept);
  stream.push('{"concept":"');
  stream.push('用留白');
  expect(events.at(-1)).toEqual({ type: 'concept', text: '用留白' });
  stream.push('\\u86');
  stream.push('4e纹。","candidates":[');
  expect(events.slice(-2)).toEqual([
    { type: 'concept', text: '用留白虎纹。' },
    { type: 'candidates' },
  ]);
  stream.push(JSON.stringify(icon));
  expect(accept).toHaveBeenCalledOnce();
  stream.push(']}');
  expect(stream.finish()).toBe(1);
  expect(accept).toHaveBeenCalledOnce();
});

it.each([undefined, '<svg/>', '{"secret":"private"}', 'sk-private', '过'.repeat(121)])(
  '没有可公开的构思时继续处理候选 %s', concept => {
    const events: AiGenerationEvent[] = [];
    const accept = vi.fn();
    const stream = candidateStream(1, event => events.push(event), accept);
    stream.push(JSON.stringify({ concept, candidates: [icon] }));
    expect(stream.finish()).toBe(1);
    expect(events).toEqual([{ type: 'activity' }, { type: 'candidates' }]);
    expect(accept).toHaveBeenCalledOnce();
  },
);

it('按协议、官方端点与确切模型限定可选推理强度', () => {
  const deepseek = { ...request, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' };
  expect(supportedEfforts(deepseek)).toEqual(['low', 'high']);
  expect(supportedEfforts({ ...deepseek, provider: 'openai-compatible', baseUrl: deepseek.baseUrl + '/v1' }))
    .toEqual(['low', 'high']);
  expect(supportedEfforts({ ...deepseek, baseUrl: 'https://example.invalid/v1' })).toEqual([]);
  expect(supportedEfforts({ ...deepseek, model: 'deepseek-flash-local' })).toEqual([]);
  expect(supportedEfforts({ ...deepseek, provider: 'ollama' })).toEqual([]);
  expect(supportedEfforts({ ...request, baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.4' }))
    .toEqual(['low', 'medium', 'high']);
  expect(aiGenerateSchema.safeParse({ prompt: '虎头', reasoningEffort: 'max' }).success).toBe(false);
});

it.each([undefined, 'low', 'high'] as const)('DeepSeek SSE 请求真实传参，默认省略字段 %s', async effort => {
  let body: Record<string, unknown> = {};
  await streamAiProvider({
    ...request, model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', reasoningEffort: effort,
  }, vi.fn(), vi.fn(), async (_, init) => {
    body = JSON.parse(String(init.body));
    return new Response('data: [DONE]\n\n');
  });
  expect(body.stream).toBe(true);
  expect(body).not.toHaveProperty('temperature');
  if (effort) expect(body.reasoning_effort).toBe(effort);
  else expect(body).not.toHaveProperty('reasoning_effort');
});
