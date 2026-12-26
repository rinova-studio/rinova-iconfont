import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { registerDiagnostics } from '@src/server/diagnostics.js';
import { aiGenerateSchema, type AiGenerationEvent } from '@rinova/shared';
import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { AiStreamInterrupted, callAiProvider, streamAiProvider, type AiFetchFn } from '@src/server/modules/ai/provider.js';
import { candidateStream } from '@src/server/modules/ai/candidate-stream.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { withChatCheck } from './chat-check.js';
import { noTurns } from './no-turns.js';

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

it('在下一枚到达前发布已净化候选，流式输出公开推理摘要并过滤隐藏推理、密钥与危险 SVG', async () => {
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
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(fetchFn) });
    service.updateAdminConfig({
      provider: 'openai', mode: 'cloud', model: 'model', apiKey: 'sk-private-secret',
      baseUrl: request.baseUrl,
    });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    const events: AiGenerationEvent[] = [];
    const pending = service.generateCandidates({ prompt: '虎头', command: 'choose-count', count: 2 }, request.signal,
      event => events.push(event));
    const send = (s: string) => writer.enqueue(new TextEncoder().encode(s));
    send('data: {"choices":[{"delta":{"reasoning_details":[{"type":"reasoning.encrypted","data":"hidden-secret-blob"}]}}]}\n\n');
    send('data: {"choices":[{"delta":{"reasoning_summary":"先理解需求，比较正面轮廓与留白方向"}}]}\n\n');
    send('data: {"choices":[{"delta":{"reasoning_summary":" sk-private-secret"}}]}\n\n');
    send(delta('{"concept":"我会用留白勾出虎纹。","candidates":['));
    for (const c of JSON.stringify(icon)) send(delta(c));
    await vi.waitFor(() => expect(events.some(e => e.type === 'candidate')).toBe(true));
    send(delta(',' + JSON.stringify({ svg: '<svg><script>private</script></svg>' }) + ']}'));
    send('data: [DONE]\n\n');
    writer.close();
    const result = await pending;
    expect(result.candidates).toHaveLength(1);
    expect(events.filter(e => e.type === 'candidate')).toHaveLength(1);
    expect(events).toContainEqual({
      type: 'reasoning',
      text: '先理解需求，比较正面轮廓与留白方向',
    });
    expect(events).toContainEqual({ type: 'concept', text: '我会用留白勾出虎纹。' });
    expect(events).toContainEqual({ type: 'rejected', rule: 'unsafe' });
    expect(JSON.stringify(events)).not.toMatch(/hidden-secret-blob|sk-private-secret|script/);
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
      expect(input.count).toBeUndefined();
      if (!emit) return result;
      emit({ type: 'started' });
      throw new Error('private');
    };
    app.register(aiRoutes, { aiService, turnRunner: noTurns });
    const base = { url: '/api/ai/generate', method: 'POST' as const, payload: { prompt: '虎头' } };
    const res = await app.inject({ ...base, headers: { accept: 'text/event-stream' } });
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.body).toContain('{"type":"error","errorText":"provider"}');
    expect(res.body).not.toMatch(/private|"type":"finish"/);
    expect(res.body.trim().endsWith('data: [DONE]')).toBe(true);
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
  ['MiniMax-M4', 4, 262144], ['MiniMax-M4', 1, 262144],
  ['MiniMax-M4', undefined, 262144], ['MiniMax-M4-other', 4, 131072], ['claude', 4, 131072],
] as const)('额度按模型自身的单次上限给足，目录没有记录时给通用值 %s %s', async (model, generationCount, limit) => {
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
  expect(metrics).toMatchObject({ budget: 262144, outputTokens: 16384, stop: 'max_tokens', frames: 4 });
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
    const followUp: string[] = [];
    const fetchFn: AiFetchFn = async (_, init) => {
      if (!JSON.parse(String(init.body)).stream) {
        return Response.json({ content: [{ type: 'text', text: JSON.stringify(icon) }] });
      }
      if (followUp.length) return new Response(
        frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: followUp.shift() } }) +
        frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) + frame({ type: 'message_stop' }));
      const stream = frame({ type: 'content_block_delta', delta: {
        type: 'text_delta', text: '{"candidates":[' + JSON.stringify(icon) + ',',
      } }) + frame({ type: 'message_delta', delta: { stop_reason: 'max_tokens' },
        usage: { output_tokens: 16384 }, detail: 'private' });
      return new Response(stream);
    };
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(fetchFn) });
    service.updateAdminConfig({
      provider: 'anthropic', mode: 'cloud', model: minimax.model, apiKey: 'sk-private-secret',
      baseUrl: minimax.baseUrl,
    });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    app.setErrorHandler((err, _req, reply) =>
      err instanceof AppError
        ? reply.status(err.statusCode).send(errorBody(err.code, err.message, err.details))
        : reply.send(err),
    );
    app.register(aiRoutes, { aiService: service, turnRunner: noTurns });
    const response = await app.inject({
      method: 'POST', url: '/api/ai/generate?name=private',
      headers: { accept: 'text/event-stream', cookie: 'private' }, payload: { prompt: '猛虎', command: 'choose-count', count: 4 },
    });
    expect(response.body).toContain('"type":"candidate"');
    expect(response.body).toContain('"errorText":"output_limit"');
    expect(response.body).not.toContain('"type":"done"');
    const raw = readFileSync(join(dir, 'diagnostics/events.jsonl'), 'utf8');
    expect(raw).not.toMatch(/private|虎|svg|example.invalid|MiniMax/);
    const rows = raw.trim().split('\n').map(line => JSON.parse(line));
    expect(rows.map(r => r.result)).toEqual(['started', 'connected', 'output_limit']);
    expect(rows.at(-1)).toMatchObject({
      requestId: response.headers['x-request-id'], stop: 'max_tokens', budget: 262144,
      outputTokens: 16384, accepted: 1, rejected: 0, requested: 4, modelCalls: 1, generationCalls: 1,
    });

    const broken = '{"summary":"旧摘要","keep":[]},';
    followUp.push(broken, '{"action":"unsupported"}', '{"action":"respond"}', '仅文字回复。');
    const chat = await app.inject({ method: 'POST', url: '/api/ai/chat',
      headers: { accept: 'text/event-stream' },
      payload: { prompt: '如何配色？', memory: { through: 0, pins: [] },
        messages: Array.from({ length: 16 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '旧对话' })) } });
    expect(chat.body).toContain('仅文字回复。');
    const logs = readFileSync(join(dir, 'diagnostics/events.jsonl'), 'utf8');
    expect(logs).not.toMatch(/旧摘要|旧对话|如何配色|仅文字回复|RINOVA_|private/);
    expect(JSON.parse(logs.trim().split('\n').at(-1)!)).toMatchObject({
      result: 'success', initialAction: 'unsupported', scopeReview: 'respond', action: 'reply',
      modelCalls: 4, generationCalls: 0, summaryFailure: 'format',
      summaryRecord: { through: 4, compression: 'fallback', issue: 'json_syntax', position: broken.length - 1 },
    });

    followUp.push('业界有多套配色方案。', '{"action":"ask_count","quantity":"conflict"}');
    for (const [prompt, expected] of [
      ['继续介绍', { action: 'reply', firstIssue: 'not_object', recovery: 'plain_reply' }],
      ['帮我生成三种配色的四枚太阳图标', { action: 'ask_count', quantity: 'conflict' }],
    ] as const) {
      await app.inject({ method: 'POST', url: '/api/ai/chat', headers: { accept: 'text/event-stream' }, payload: { prompt } });
      const entries = readFileSync(join(dir, 'diagnostics/events.jsonl'), 'utf8');
      expect(entries).not.toMatch(/业界|配色|太阳图标|继续介绍/);
      expect(JSON.parse(entries.trim().split('\n').at(-1)!)).toMatchObject({
        ...expected, result: 'success', modelCalls: 1, generationCalls: 0,
      });
    }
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
    expect(body.max_tokens).toBe(262144);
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

it('省略数量不默认生成，显式数量限制为 1 到 4 的整数', () => {
  const prompt = '山峰';
  expect(aiGenerateSchema.parse({ prompt }).count).toBeUndefined();
  for (const count of [1, 2, 3, 4]) expect(aiGenerateSchema.parse({ prompt, count }).count).toBe(count);
  for (const count of [0, 1.5, 5]) expect(aiGenerateSchema.safeParse({ prompt, count }).success).toBe(false);
});

it('支持自由聊天、意图澄清与非图标任务纯文字拦截，未返回推理摘要时不伪造 reasoning 事件', async () => {
  const sqlite = openSqliteDatabase(':memory:');
  const app = Fastify();
  try {
    runMigrations(sqlite);
    const seenMessages: unknown[] = [];
    const multicolorSun =
      '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="5" fill="#F97316"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="#FACC15" stroke-width="2" stroke-linecap="round"/></svg>';
    const fetchFn: AiFetchFn = async (_, init) => {
      const body = JSON.parse(String(init.body));
      seenMessages.push(body.messages);
      const lastContent = String(body.messages.at(-1)?.content ?? '');
      if (!body.stream) {
        return Response.json({ choices: [{ message: { content: JSON.stringify(icon) } }] });
      }
      if (lastContent.includes('今天吃什么')) {
        return new Response(
          delta('{"action":"reply","reply":"中午可以试试清淡的汤面或轻食沙拉！"}') +
            'data: [DONE]\n\n',
        );
      }
      if (lastContent.includes('写一篇季度工作周报')) {
        return new Response(
          delta(JSON.stringify({ action: 'unsupported' })) + 'data: [DONE]\n\n',
        );
      }
      return new Response(
        'data: {"choices":[{"delta":{"reasoning_summary":"用户已确认生成暖橙圆心加明黄光芒的太阳图标。"}}]}\n\n' +
          delta(
            JSON.stringify({
              action: 'generate',
              reply: '已按确认的暖橙与明黄配色生成彩色太阳图标。',
              candidates: [{ name: '暖阳', feature: '暖橙圆心与明黄光芒', svg: multicolorSun }],
            }),
          ) +
          'data: [DONE]\n\n',
      );
    };
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(fetchFn) });
    service.updateAdminConfig({
      provider: 'openai',
      mode: 'cloud',
      model: 'model',
      apiKey: 'sk-chat-test',
      baseUrl: request.baseUrl,
    });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    app.setErrorHandler((err, _req, reply) =>
      err instanceof AppError
        ? reply.status(err.statusCode).send(errorBody(err.code, err.message, err.details))
        : reply.send(err),
    );
    app.register(aiRoutes, { aiService: service, turnRunner: noTurns });

    // 1. 不限话题自由聊天：无推理返回时不发 reasoning，仅返回纯文字，不生成图标
    const chatRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers: { accept: 'text/event-stream' },
      payload: { prompt: '今天吃什么好呢？' },
    });
    expect(chatRes.statusCode).toBe(200);
    expect(chatRes.body).toContain('"type":"text-delta"');
    expect(chatRes.body).toContain('中午可以试试清淡的汤面或轻食沙拉');
    expect(chatRes.body).toContain('"mode":"reply"');
    expect(chatRes.body).not.toContain('"type":"reasoning"');
    expect(chatRes.body).not.toContain('"type":"candidate"');

    // 2. 非图标任务：禁止生成图标或执行任务，仅以纯文字婉拒
    const taskRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers: { accept: 'text/event-stream' },
      payload: { prompt: '帮我写一篇季度工作周报' },
    });
    expect(taskRes.statusCode).toBe(200);
    expect(taskRes.body).toContain('"mode":"reply"');
    expect(taskRes.body).toContain('仅支持生成或修改 SVG 图标');
    expect(taskRes.body).not.toContain('"type":"candidate"');

    // 3. 携带多轮上下文确认生成彩色图标：保留多色与透明背景，流式输出公开推理摘要
    const genRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers: { accept: 'text/event-stream' },
      payload: {
        prompt: '好', command: 'choose-count', count: 1,
        messages: [
          { role: 'user', content: '太阳图标用什么颜色好？' },
          { role: 'assistant', content: '可以用暖橙圆心搭配明黄光芒，需要现在生成吗？' },
        ],
      },
    });
    expect(genRes.statusCode).toBe(200);
    expect(genRes.body).toContain('"type":"reasoning"');
    expect(genRes.body).toContain('用户已确认生成暖橙圆心加明黄光芒的太阳图标');
    expect(genRes.body).toContain('"type":"candidate"');
    expect(genRes.body).toContain('#F97316');
    expect(genRes.body).toContain('#FACC15');
    expect(genRes.body).toContain('fill=\\"none\\"');
    expect(JSON.stringify(seenMessages.at(-1))).toContain('太阳图标用什么颜色好');
  } finally {
    await app.close();
    sqlite.close();
  }
});

it('支持已有单色图标直接改为多色、流式编辑对话与画布多色检查，保护框外颜色一致性', async () => {
  const sqlite = openSqliteDatabase(':memory:');
  const app = Fastify();
  try {
    runMigrations(sqlite);
    const monoBase =
      '<svg viewBox="0 0 24 24" fill="none"><rect x="2" y="4" width="8" height="16" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="12" r="4" fill="currentColor"/></svg>';
    const multiEdited =
      '<svg viewBox="0 0 24 24" fill="none"><rect x="2" y="4" width="8" height="16" stroke="#2563EB" stroke-width="2"/><circle cx="17" cy="12" r="4" fill="#10B981"/></svg>';
    const regionOnlyRightColored =
      '<svg viewBox="0 0 24 24" fill="none"><rect x="2" y="4" width="8" height="16" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="12" r="4" fill="#F97316"/></svg>';

    const fetchFn: AiFetchFn = async (_, init) => {
      const body = JSON.parse(String(init.body));
      const userText = String(body.messages.at(-1)?.content ?? '');
      if (userText.includes('加号')) {
        return Response.json({ content: [{ type: 'text', text: JSON.stringify(icon) }] });
      }
      if (userText.includes('配什么颜色')) {
        const replyPayload = JSON.stringify({
          action: 'reply',
          reply: '左侧矩形可用蓝色、右侧圆点用绿色，需要现在上色吗？',
        });
        if (!body.stream) {
          return Response.json({ content: [{ type: 'text', text: replyPayload }] });
        }
        return new Response(
          frame({ type: 'content_block_start', content_block: { type: 'redacted_thinking', data: 'encrypted-hidden' } }) +
            frame({ type: 'content_block_delta', delta: { type: 'summary_text_delta', text: '先给出双色搭配建议并询问是否执行。' } }) +
            frame({ type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'sig-secret' } }) +
            frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: replyPayload } }) +
            frame({ type: 'message_stop' }),
        );
      }
      const targetSvg = userText.includes('越界改色') ? multiEdited : userText.includes('用户框选') ? regionOnlyRightColored : multiEdited;
      const editPayload = JSON.stringify({
        action: 'edit',
        reply: '已按要求完成多色上色并保留原造型与透明背景',
        summary: '已改为多色配色',
        svg: targetSvg,
      });
      if (!body.stream) {
        return Response.json({ content: [{ type: 'text', text: editPayload }] });
      }
      return new Response(
        frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: editPayload } }) +
          frame({ type: 'message_stop' }),
      );
    };

    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(fetchFn) });
    service.updateAdminConfig({
      provider: 'anthropic',
      mode: 'cloud',
      model: 'claude-sonnet-4-6',
      apiKey: 'sk-ant-edit',
      baseUrl: 'https://api.anthropic.com',
    });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    app.setErrorHandler((err, _req, reply) =>
      err instanceof AppError
        ? reply.status(err.statusCode).send(errorBody(err.code, err.message, err.details))
        : reply.send(err),
    );
    app.register(aiRoutes, { aiService: service, turnRunner: noTurns });

    // 1. 编辑态下先自由讨论配色：仅输出公开 summary_text_delta，过滤 redacted_thinking 与 signature_delta，不改图
    const discussRes = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-icon',
      headers: { accept: 'text/event-stream' },
      payload: { svg: monoBase, prompt: '这枚图标配什么颜色好？' },
    });
    expect(discussRes.statusCode).toBe(200);
    expect(discussRes.body).toContain('先给出双色搭配建议并询问是否执行');
    expect(discussRes.body).not.toMatch(/encrypted-hidden|sig-secret/);
    expect(discussRes.body).toContain('"mode":"reply"');
    expect(discussRes.body).not.toContain('"type":"proposal"');

    // 2. 直接将单色图标改为多色（造型坐标完全不变）：保留多色与 fill="none" 透明背景
    const colorizeJson = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-icon',
      payload: { svg: monoBase, prompt: '左边矩形改为蓝色 #2563EB，右边圆改为绿色 #10B981' },
    });
    expect(colorizeJson.statusCode).toBe(200);
    expect(colorizeJson.json()).toMatchObject({
      mode: 'edit',
      summary: '已改为多色配色',
    });
    expect(colorizeJson.json().svg).toContain('#2563EB');
    expect(colorizeJson.json().svg).toContain('#10B981');
    expect(colorizeJson.json().svg).toContain('fill="none"');

    // 3. check-canvas 放行 24×24 多色图标
    const canvasCheck = await app.inject({
      method: 'POST',
      url: '/api/ai/check-canvas',
      payload: { svg: colorizeJson.json().svg },
    });
    expect(canvasCheck.statusCode).toBe(200);
    expect(canvasCheck.json()).toEqual({ ok: true });

    // 4. 局部框选仅允许修改框内图形颜色，改动框外颜色必须拦截
    const rightSelection = { x: 12, y: 6, width: 11, height: 12 };
    const regionOk = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-region',
      payload: { svg: monoBase, selection: rightSelection, prompt: '把选区内圆点改成橙色' },
    });
    expect(regionOk.statusCode).toBe(200);
    expect(regionOk.json().svg).toContain('#F97316');

    const regionViolation = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-region',
      payload: { svg: monoBase, selection: rightSelection, prompt: '越界改色' },
    });
    expect(regionViolation.statusCode).toBe(422);
    expect(regionViolation.json().error.code).toBe('AI_REGION_VIOLATION');
  } finally {
    await app.close();
    sqlite.close();
  }
});

it('兼容协议按序提取公开文本块，流式和普通响应均不混入隐藏字段', async () => {
  const content = [
    { type: 'text', text: '你好' },
    { type: 'reasoning.encrypted', text: 'private' },
    { type: 'output_text', text: '呀！' },
  ];
  const collect = vi.fn();
  await streamAiProvider(request, vi.fn(), collect, async () =>
    new Response(frame({ choices: [{ delta: { content } }] }) + 'data: [DONE]\n\n'));
  expect(collect).toHaveBeenCalledWith('你好呀！');
  expect(await callAiProvider(request, async () =>
    Response.json({ choices: [{ message: { content } }] }))).toEqual({ text: '你好呀！' });
});

it('Ollama 单个兼容 JSON 仍可用，多帧缺少 done 不得当作整轮回复', async () => {
  const line = '{"message":{"content":"你好"}}\n';
  const read = (data: string, type = 'application/x-ndjson') =>
    streamAiProvider({ ...request, provider: 'ollama' }, vi.fn(), vi.fn(),
      async () => new Response(data, { headers: { 'content-type': type } }));
  await expect(read(line, 'application/json')).resolves.toBeUndefined();
  await expect(read(line)).rejects.toMatchObject({ reason: 'interrupted' });
  await expect(read(line + line)).rejects.toMatchObject({ reason: 'interrupted' });
});
