import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { registerDiagnostics } from '../../diagnostics.js';
import { aiGenerateSchema, type AiGenerationEvent } from '@rinova/shared';
import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { createOrm, openSqliteDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { AiStreamInterrupted, callAiProvider, streamAiProvider, type AiFetchFn } from './provider.js';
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
    const result = { candidates: [], requestedCount: 1, rejectedCount: 1, rejectedReasons: [], usedReference: false };
    aiService.generateCandidates = async (input, _signal, emit) => {
      expect(input.count).toBe(1);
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

it('拒绝平台五档以外的值', () => {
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

const minimax = {
  ...request, provider: 'anthropic' as const, model: 'MiniMax-M4',
  baseUrl: 'https://example.invalid/anthropic', generationCount: 4,
};
function frame(part: object) {
  return 'data: ' + JSON.stringify(part) + '\n\n';
}

it.each([
  ['MiniMax-M4', 4, 16384], ['MiniMax-M4', 1, 4096],
  ['MiniMax-M4', undefined, 4096], ['MiniMax-M4-other', 4, 4096], ['claude', 4, 4096],
] as const)('按模型和四案生成用途限定上限 %s %s', async (model, generationCount, limit) => {
  const fetchFn: AiFetchFn = async (url, init) => {
    expect(url).toBe(minimax.baseUrl + '/v1/messages');
    const body = JSON.parse(String(init.body));
    expect(body.max_tokens).toBe(limit);
    expect(body).not.toHaveProperty('output_config');
    expect(body).not.toHaveProperty('reasoning_effort');
    return body.stream ? new Response(frame({ type: 'message_stop' })) :
      Response.json({ content: [{ type: 'thinking', text: 'private' }, { type: 'text', text: '正文' }] });
  };
  const input = { ...minimax, model, generationCount };
  await streamAiProvider(input, vi.fn(), vi.fn(), fetchFn);
  expect(await callAiProvider(input, fetchFn)).toEqual({ text: '正文' });
});

it('区分 M4 输出上限，保留已完成的候选，统计累计输出且不暴露思考', async () => {
  const accepted = vi.fn();
  const stream = candidateStream(4, vi.fn(), accepted);
  const metrics = { phase: 'prepare' as const, requested: 4, accepted: 0, rejected: 0, frames: 0 };
  const input = { ...minimax, metrics };
  const data = frame({ type: 'content_block_start', content_block: { type: 'thinking', text: 'private' } }) +
    frame({ type: 'content_block_start', content_block: { type: 'text', text: '{"candidates":[' } }) +
    frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: JSON.stringify(icon) + ',{' } }) +
    frame({ type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 16384 } }) +
    frame({ type: 'message_stop' });
  await expect(streamAiProvider(input, vi.fn(), stream.push, async () => new Response(data)))
    .rejects.toMatchObject({ reason: 'output_limit' });
  expect(accepted).toHaveBeenCalledTimes(1);
  expect(metrics).toMatchObject({ budget: 16384, outputTokens: 16384, stop: 'max_tokens', frames: 4 });
  expect(JSON.stringify(metrics)).not.toMatch(/private|svg|虎/);
  await expect(callAiProvider(input, async () => Response.json({ stop_reason: 'max_tokens' })))
    .rejects.toMatchObject({ statusCode: 502, details: { reason: 'output_limit' } });
});

it('末帧带正文时先交付候选，区分断流、格式错误和非长度原因', async () => {
  const collect = vi.fn();
  const read = (data: string) => streamAiProvider(request, vi.fn(), collect, async () => new Response(data));
  await expect(read(frame({ choices: [{ delta: { content: '正文' }, finish_reason: 'length' }] })))
    .rejects.toMatchObject({ reason: 'output_limit' });
  expect(collect).toHaveBeenCalledWith('正文');
  await expect(read(delta('部分'))).rejects.toMatchObject({ reason: 'interrupted' });
  await expect(read('data: private\n\n')).rejects.toMatchObject({ reason: 'format' });
  await expect(read(frame({ choices: [{ finish_reason: 'private' }] })))
    .rejects.toMatchObject({ reason: 'provider' });
  const stream = candidateStream(4, vi.fn(), vi.fn());
  stream.push('{"candidates":[');
  expect(() => stream.finish()).toThrow('格式不完整');
});

it('真实生成路由终帧与本地诊断关联，不写入用户输入、上游原文或凭据', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rinova-generation-'));
  const app = Fastify({ genReqId: () => randomUUID(), requestIdHeader: false });
  const sqlite = openSqliteDatabase(':memory:');
  try {
    runMigrations(sqlite);
    registerDiagnostics(app, dir);
    const fetchFn: AiFetchFn = async (_, init) => {
      if (!JSON.parse(String(init.body)).stream) {
        return Response.json({ content: [{ type: 'text', text: JSON.stringify(icon) }] });
      }
      const stream = frame({ type: 'content_block_delta', delta: {
        type: 'text_delta', text: '{"candidates":[' + JSON.stringify(icon) + ',',
      } }) + frame({ type: 'message_delta', delta: { stop_reason: 'max_tokens' },
        usage: { output_tokens: 16384 }, detail: 'private' });
      return new Response(stream);
    };
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn });
    service.updateAdminConfig({
      provider: 'anthropic', mode: 'cloud', model: minimax.model, apiKey: 'sk-private-secret',
      baseUrl: minimax.baseUrl,
    });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    app.register(aiRoutes, { aiService: service });
    const response = await app.inject({
      method: 'POST', url: '/api/ai/generate?name=private',
      headers: { accept: 'text/event-stream', cookie: 'private' }, payload: { prompt: '猛虎', count: 4 },
    });
    expect(response.body).toContain('"type":"candidate"');
    expect(response.body).toContain('"code":"output_limit"');
    expect(response.body).not.toContain('"type":"done"');
    const raw = readFileSync(join(dir, 'diagnostics/events.jsonl'), 'utf8');
    expect(raw).not.toMatch(/private|虎|svg|example.invalid|MiniMax/);
    const rows = raw.trim().split('\n').map(line => JSON.parse(line));
    expect(rows.map(r => r.result)).toEqual(['started', 'connected', 'output_limit']);
    expect(rows.at(-1)).toMatchObject({
      requestId: response.headers['x-request-id'], stop: 'max_tokens', budget: 16384,
      outputTokens: 16384, accepted: 1, rejected: 0, requested: 4,
    });
  } finally {
    await app.close();
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it.each([undefined, 'low', 'medium', 'high'] as const)('M4 流式与普通生成按选择传参 %s', async effort => {
  const metrics = { phase: 'prepare' as const, requested: 4, accepted: 0, rejected: 0, frames: 0 };
  const input = { ...minimax, baseUrl: 'https://api.minimax.cn/anthropic', reasoningEffort: effort, metrics };
  const fetchFn: AiFetchFn = async (_, init) => {
    const body = JSON.parse(String(init.body));
    expect(body.max_tokens).toBe(16384);
    expect(body).not.toHaveProperty('reasoning_effort');
    if (effort) expect(body.output_config).toEqual({ effort });
    else expect(body).not.toHaveProperty('output_config');
    return body.stream ? new Response(frame({ type: 'message_stop' })) : Response.json({ content: [] });
  };
  await streamAiProvider(input, vi.fn(), vi.fn(), fetchFn);
  await callAiProvider(input, fetchFn);
  expect(metrics).toMatchObject({ effort: effort ?? 'default' });
});

it.each(['anthropic', 'openai', 'openai-compatible', 'ollama'] as const)(
  '任意端点按协议映射默认、关闭、低、中、高 %s', async provider => {
    for (const effort of [undefined, 'off', 'low', 'medium', 'high'] as const) {
      const input = { ...request, provider, reasoningEffort: effort };
      const fetchFn: AiFetchFn = async (_, init) => {
        const body = JSON.parse(String(init.body));
        const params = Object.fromEntries(Object.entries(body).filter(([k]) =>
          ['think', 'thinking', 'output_config', 'reasoning_effort'].includes(k)));
        const expected = !effort ? {} : provider === 'anthropic'
          ? effort === 'off' ? { thinking: { type: 'disabled' } } : { output_config: { effort } }
          : provider === 'ollama' ? { think: effort === 'off' ? false : effort }
          : { reasoning_effort: effort === 'off' ? 'none' : effort };
        expect(params).toEqual(expected);
        if (!body.stream) return Response.json({});
        return new Response(provider === 'ollama' ? '{"done":true}' :
          provider === 'anthropic' ? frame({ type: 'message_stop' }) : 'data: [DONE]\n\n');
      };
      await callAiProvider(input, fetchFn);
      await streamAiProvider(input, vi.fn(), vi.fn(), fetchFn);
    }
  });

it('仅在明确拒绝本次推理参数时提示不兼容，不重发或泄漏正文', async () => {
  const input = { ...request, reasoningEffort: 'off' as const };
  const rejection = { error: { param: 'reasoning_effort', code: 'unsupported_value', message: 'private' } };
  const fetchFn = vi.fn(async () => Response.json(rejection, { status: 400 }));
  await expect(callAiProvider(input, fetchFn)).rejects.toMatchObject({ reason: 'effort_incompatible' });
  expect(fetchFn).toHaveBeenCalledOnce();
  const read = (res: Response) => streamAiProvider(input, vi.fn(), vi.fn(), async () => res);
  await expect(read(new Response('event: error\n' + frame(rejection)))).rejects.toThrow('推理参数');
  await expect(read(Response.json({ error: { param: 'temperature', message: 'Unsupported value when reasoning_effort is enabled' } }, { status: 400 })))
    .rejects.toMatchObject({ reason: 'provider' });
  await expect(read(Response.json(rejection, { status: 401 }))).rejects.toMatchObject({ reason: 'provider' });
  await expect(read(Response.json({ error: 'unsupported parameter: temperature' }, { status: 400 })))
    .rejects.toMatchObject({ reason: 'provider' });
  await expect(streamAiProvider(request, vi.fn(), vi.fn(), fetchFn)).rejects.toMatchObject({ reason: 'provider' });
});

it('省略数量时只生成一枚，显式数量限制为 1 到 4 的整数', () => {
  const prompt = '山峰';
  expect(aiGenerateSchema.parse({ prompt }).count).toBe(1);
  for (const count of [1, 2, 3, 4]) expect(aiGenerateSchema.parse({ prompt, count }).count).toBe(count);
  for (const count of [0, 1.5, 5]) expect(aiGenerateSchema.safeParse({ prompt, count }).success).toBe(false);
});
