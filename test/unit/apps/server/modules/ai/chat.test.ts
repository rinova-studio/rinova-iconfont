import Fastify from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';

const app = Fastify();
const sqlite = openSqliteDatabase(':memory:');
const svg = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>';
const frame = (part: object) => 'data: ' + JSON.stringify(part) + '\n\n';
let output = '';
let stop = 'end_turn';
let ended = true;
let lastPrompt = '';

beforeAll(async () => {
  runMigrations(sqlite);
  const aiService = createAiService({
    sqlite, orm: createOrm(sqlite), secret: 'unit',
    fetchFn: async (_, init) => {
      const { stream, system, messages } = JSON.parse(String(init.body));
      lastPrompt = system + messages.at(-1).content;
      if (!stream) return Response.json({ content: [{ type: 'text', text: output }], stop_reason: stop });
      return new Response(
        frame({ type: 'content_block_start', content_block: { type: 'text', text: output.slice(0, 2) } }) +
        (output.slice(2).match(/[\s\S]{1,5}/g) ?? []).map(text =>
          frame({ type: 'content_block_delta', delta: { type: 'text_delta', text } })).join('') +
        frame({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 90 } }) +
        (ended ? frame({ type: 'message_stop' }) : ''),
      );
    },
  });
  aiService.updateAdminConfig({
    provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'mock-secret-key',
    baseUrl: 'https://example.invalid',
  });
  output = JSON.stringify({ svg });
  await aiService.testAdminConfig();
  aiService.toggleAdminConfig({ enabled: true });
  app.setErrorHandler((err, _, reply) => err instanceof AppError
    ? reply.status(err.statusCode).send(errorBody(err.code, err.message, err.details)) : reply.send(err));
  app.register(aiRoutes, { aiService });
});
afterAll(async () => {
  await app.close();
  sqlite.close();
});

function send(path: string, stream: boolean, text: string, reason = 'end_turn', complete = true) {
  output = text;
  stop = reason;
  ended = complete;
  return app.inject({
    method: 'POST', url: '/api/ai/' + path,
    headers: { accept: stream ? 'text/event-stream' : 'application/json' },
    payload: { prompt: '今天过得怎么样？', ...(path === 'generate' ? {} : { svg }),
      ...(path === 'edit-region' ? { selection: { x: 2, y: 2, width: 20, height: 20 } } : {}) },
  });
}

it('Anthropic 上游普通聊天直接返回文本，生成与选区编辑仍要求专用 JSON', async () => {
  for (const path of ['generate', 'edit-region']) {
    const res = await send(path, true, '可以先聊聊。');
    expect(lastPrompt).toContain('直接返回给用户的纯文字正文');
    expect(lastPrompt).toContain('普通聊天不要附带选项');
    expect(lastPrompt).toContain(path === 'generate' ? '"action":"generate"' : '"action":"edit"');
    expect(res.body).toContain('"mode":"reply"');
    expect(res.body).not.toMatch(/"type":"(?:proposal|candidate)"/);
  }
});

for (const path of ['generate', 'edit-icon']) {
  it.each([
    ['你好！', '你好！'],
    ['[微笑]', '[微笑]'],
    ['早上好！\n今天聊点什么？', '早上好！\n今天聊点什么？'],
    ['{"role":"assistant","content":"你好呀"}', '你好呀'],
    ['[微笑] 今天很好！', '[微笑] 今天很好！'],
    ['{"action":"reply","content":"很好呀！"}', '很好呀！'],
    ['{"mode":"reply","text":"先聊聊吧。"}', '先聊聊吧。'],
    ['```json\n{"action":"chat","message":"第一行\\n第二行"}\n```', '第一行\n第二行'],
    [JSON.stringify({ action: 'reply', reply: '很棒！'.repeat(800) }), '很棒！'.repeat(800)],
  ])(path + ' 公开聊天文本完整到达 JSON 和 SSE，空画布和编辑态均不出图 %#', async (text, reply) => {
    const res = await send(path, true, text);
    expect(res.headers['x-vercel-ai-ui-message-stream']).toBe('v1');
    const events = res.body.trim().split('\n\n').slice(0, -1).map(row => JSON.parse(row.slice(6)));
    expect(events.at(-1).type).toBe('finish');
    expect(events.at(-1).messageMetadata).toEqual({ type: 'done', mode: 'reply', rejectedCount: 0 });
    expect(events.filter(e => e.type === 'text-delta').map(e => e.delta).join('')).toBe(reply);
    expect(events.some(e => ['candidates', 'candidate', 'proposal', 'rejected'].includes(e.data?.type))).toBe(false);
    const json = (await send(path, false, text)).json();
    expect(json).toMatchObject({ mode: 'reply', reply, ...(path === 'generate' ? { candidates: [] } : { svg: '' }) });
  });

  it.each([
    '',
    '{"action":"reply"}',
    '{"action":"reply","summary":"private"}',
    '{"type":"redacted_thinking","text":"private"}',
    '{"role":"system","content":"private"}',
    '{"candidates":[],"concept":"private"}',
    '{"action":"reply","reply":"private\n下一行"}',
    JSON.stringify(path === 'generate' ? { action: 'edit', svg } : { action: 'generate', candidates: [{ svg }] }),
    '{"action":"reply","reply":"private',
    '回答如下：{"action":"reply","reply":"private',
    '{"action":"reply","reply":"private"}{"action":',
    '```json\n{"action":"reply","reply":"private"}',
    '{"action":"generate","reply":"private","candidates":[]}',
    '{"action":"edit","reply":"private"}',
    '{"error":{"message":"private"},"message":"private"}',
    '<think>private</think>你好',
    '{"action":"reply","reply":"private<svg/>"}',
  ])(path + ' 异常或截断不回显片段、不伪造成功 %#', async text => {
    const res = await send(path, true, text);
    expect(res.body).toContain('"errorText":"format"');
    expect(res.body).not.toMatch(/private|"type":"(?:reply|done|candidate|proposal)"/);
    const json = await send(path, false, text);
    expect(json.statusCode).toBe(502);
    expect(json.json().error.details.reason).toBe('format');
    expect(json.body).not.toContain('private');
  });

  it(path + ' 正文完整仍须检查上游终止原因与结束帧，不能把截断当成功', async () => {
    const text = '{"action":"reply","reply":"你好"}';
    const truncated = await send(path, true, text, 'max_tokens');
    expect(truncated.body).toContain('"errorText":"output_limit"');
    expect(truncated.body).not.toContain('"type":"done"');
    const interrupted = await send(path, true, text, 'end_turn', false);
    expect(interrupted.body).toContain('"errorText":"interrupted"');
    expect(interrupted.body).not.toContain('"type":"done"');
    const json = await send(path, false, text, 'max_tokens');
    expect(json.statusCode).toBe(502);
    expect(json.json().error.details.reason).toBe('output_limit');
  });
}

it('回复动作不能提前发出候选，跨帧密钥和正文以外的字段不下发', async () => {
  const res = await send('generate', true, JSON.stringify({
    action: 'reply', reply: '你好 mock-secret-key', reasoning: 'private', candidates: [{ svg }],
  }));
  expect(res.body).not.toMatch(/"type":"candidates?"|private|mock-sec|<svg/);
  expect(res.body).toContain('你好');
  expect(res.body).toContain('"mode":"reply"');
});
