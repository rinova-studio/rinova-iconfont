import Fastify from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { withChatCheck } from './chat-check.js';
import { noTurns } from './no-turns.js';

const app = Fastify();
const sqlite = openSqliteDatabase(':memory:');
const svg = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>';
const frame = (part: object) => 'data: ' + JSON.stringify(part) + '\n\n';
let output = '';
let stop = 'end_turn';
let ended = true;
let lastPrompt = '';
let lastMessages: { role: string; content: string }[] = [];

beforeAll(async () => {
  runMigrations(sqlite);
  const aiService = createAiService({
    sqlite, orm: createOrm(sqlite), secret: 'unit',
    fetchFn: withChatCheck(async (_, init) => {
      const { stream, system, messages } = JSON.parse(String(init.body));
      lastMessages = messages;
      lastPrompt = system + messages.at(-1).content;
      if (!stream) return Response.json({ content: [{ type: 'text', text: output }], stop_reason: stop });
      return new Response(
        frame({ type: 'content_block_start', content_block: { type: 'thinking', thinking: 'HIDDEN_TRACE' } }) +
        frame({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'HIDDEN_TRACE' } }) +
        frame({ type: 'content_block_start', content_block: { type: 'text', text: output.slice(0, 2) } }) +
        (output.slice(2).match(/[\s\S]{1,5}/g) ?? []).map(text =>
          frame({ type: 'content_block_delta', delta: { type: 'text_delta', text } })).join('') +
        frame({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 90 } }) +
        (ended ? frame({ type: 'message_stop' }) : ''),
      );
    }),
  });
  aiService.updateAdminConfig({
    provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'mock-secret-key',
    baseUrl: 'https://example.invalid',
  });
  output = JSON.stringify({ svg });
  await aiService.testAdminConfig();
  aiService.toggleAdminConfig({ enabled: true });
  aiService.setDebugEnabled(true);
  app.setErrorHandler((err, _, reply) => err instanceof AppError
    ? reply.status(err.statusCode).send(errorBody(err.code, err.message, err.details)) : reply.send(err));
  app.register(aiRoutes, { aiService, turnRunner: noTurns });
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

it('Anthropic 上游统一使用结构化动作，前端只收到公开正文', async () => {
  for (const path of ['generate', 'edit-region']) {
    const res = await send(path, true, JSON.stringify({ action: 'reply', reply: '可以先聊聊。' }));
    expect(lastPrompt).toContain('RINOVA_ACTION_V1');
    expect(lastPrompt).toContain('普通聊天不要附带选项');
    expect(lastPrompt).toContain(path === 'generate' ? '"action":"generate"' : '"action":"edit"');
    expect(res.body).toContain('"mode":"reply"');
    expect(res.body).not.toMatch(/"type":"(?:proposal|candidate)"/);
  }
});

for (const path of ['generate', 'edit-icon']) {
  it.each([
    '你好！', '[微笑]', '早上好！\n今天聊点什么？', '你好呀', '[微笑] 今天很好！', '很好呀！',
    '先聊聊吧。', '第一行\n第二行', '很棒！'.repeat(800),
  ])(path + ' 公开聊天文本完整到达 JSON 和 SSE，空画布和编辑态均不出图 %#', async reply => {
    const text = JSON.stringify({ action: 'reply', reply });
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
    '', '普通裸文本', '{"role":"assistant","content":"你好呀"}', '{"action":"reply","content":"很好呀！"}',
    '{"mode":"reply","text":"先聊聊吧。"}', '{"action":"chat","message":"第一行"}',
    '{"action":"reply","action":"generate","count":1}', '{"action":"accept"}', '{"action":"generate","count":"2"}',
    '{"action":"reply"}',
    '{"action":"reply","summary":"private"}',
    '{"type":"redacted_thinking","text":"private"}',
    '{"role":"system","content":"private"}',
    '{"candidates":[],"concept":"private"}',
    '{"action":"reply","reply":"private\n下一行","count":1}',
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
    const reason = text === '{"action":"reply","reply":"private<svg/>"}' ? 'safety' : 'format';
    expect(res.body).toContain('"errorText":"' + reason + '"');
    expect(res.body).not.toMatch(/private|"type":"(?:reply|done|candidate|proposal)"/);
    const json = await send(path, false, text);
    expect(json.statusCode).toBe(502);
    expect(json.json().error.details.reason).toBe(reason);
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
  expect(res.body).toContain('"errorText":"format"');
  const safe = await send('generate', true, JSON.stringify({ action: 'reply', reply: '你好 mock-secret-key' }));
  expect(safe.body).toContain('你好');
  expect(safe.body).not.toContain('mock-sec');
  expect(safe.body).toContain('"mode":"reply"');
});

it('生成动作即使已闭合，上游截断或缺少结束帧也不能启动候选阶段', async () => {
  const plan = JSON.stringify({ action: 'generate', count: 1 });
  for (const result of [await send('generate', true, plan, 'max_tokens'), await send('generate', true, plan, 'end_turn', false)]) {
    expect(result.body).toContain('"target":0');
    expect(result.body).not.toMatch(/"target":1|"type":"(?:candidate|done|proposal)"/);
    expect(result.body).toMatch(/"errorText":"(?:output_limit|interrupted)"/);
  }
});

it('结构化公开正文持续分片，Markdown 和跨帧密钥只下发脱敏结果', async () => {
  const reply = '**建议**\n\n- 蓝色\n- 暖色\n\n' + '方案细节'.repeat(12) + ' mock-secret-key';
  const result = await send('generate', true, JSON.stringify({ action: 'reply', reply }));
  const parts = result.body.trim().split('\n\n').slice(0, -1).map(row => JSON.parse(row.slice(6)))
    .filter(chunk => chunk.type === 'text-delta');
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.map(part => part.delta).join('')).toBe(reply.replace('mock-secret-key', '[已隐藏密钥]'));
  expect(result.body).not.toContain('mock-sec');
});

async function inspectTurn(text: string, extra: object = {}, debug = true, reason = 'end_turn') {
  output = text;
  stop = reason;
  ended = true;
  const res = await app.inject({
    method: 'POST', url: '/api/ai/chat', headers: { accept: 'text/event-stream' },
    payload: { prompt: '业界有哪些方案》', debug, reasoningEffort: 'high', ...extra },
  });
  const parts = res.body.trim().split('\n\n').slice(0, -1).map(row => JSON.parse(row.slice(6)));
  return {
    parts, steps: parts.filter(p => p.data?.type === 'debug').map(p => p.data.step),
    reply: parts.filter(p => p.type === 'text-delta').map(p => p.delta).join(''),
  };
}

it.each(['业界有哪些方案》', '业界有哪些方案？'])('QA07-08 历史原文不示范旧协议，兼容首行标记后保留 Markdown 正文 %s', async prompt => {
  const messages = [
    { role: 'user', content: '聊聊配色建议' },
    { role: 'assistant', content: '**对比度**\n- 蓝黄\n- 黑白\n需要小稿吗？请告诉我枚数。' },
  ];
  const markdown = '**配色系统**\n\n- "品牌色" 与中性色\n- 语义色\n\n保持层次。';
  const { steps, reply, parts } = await inspectTurn('{"action":"reply","format":"markdown"}\n' + markdown,
    { messages, prompt });
  expect(reply).toBe(markdown);
  expect(parts.at(-1).messageMetadata.mode).toBe('reply');
  expect(lastMessages[1]).toEqual(messages[1]);
  expect(lastMessages.at(-1)!.content).toContain(prompt);
  expect(steps.map(s => s.phase)).toEqual(['request', 'headers', 'first_text', 'parse', 'decision', 'result']);
  expect(steps.at(-1)).toMatchObject({ action: 'reply', encoding: 'markdown', stop: 'end_turn',
    outputTokens: 90, modelCalls: 1, generationCalls: 0, upstreamStatus: 200 });
  expect(JSON.stringify(steps)).not.toMatch(/配色|对比度|业界|品牌色|mock-secret-key/);
});

it.each([
  ['未标记正文 PRIVATE', 'not_object', 'root'],
  ['{"action":"reply","reply":"PRIVATE",}', 'json_syntax', 'root'],
  ['{"action":"reply","reply":"PRIVATE","reply":"替换"}', 'duplicate_key', 'reply'],
  ['{"action":"reply","reply":"ok","PRIVATE":"PRIVATE"}', 'schema', 'root'],
  ['{"action":"reply","reply":"ok","options":["a","PRIVATE!"]}', 'options', 'options'],
  ['{"action":"reply","reply":"PRIVATE<svg/>"}', 'unsafe_text', 'reply'],
  ['{"action":"edit","svg":"PRIVATE"}', 'scope', 'action'],
  ['{"action":"reply","format":"markdown"}\n<think>PRIVATE</think>', 'unsafe_text', 'reply'],
])('动作解析失败在错误终帧前提供脱敏字段位置 %#', async (raw, issue, field) => {
  const { steps, parts } = await inspectTurn(raw);
  expect(steps.at(-1)).toMatchObject({ phase: 'result', issue, field, generationCalls: 0, stop: 'end_turn' });
  expect(parts.at(-1)).toMatchObject({ type: 'error', errorText: issue === 'unsafe_text' ? 'safety' : 'format' });
  expect(JSON.stringify(parts)).not.toMatch(/PRIVATE|mock-secret-key|业界/);
});

it('完整外层 JSON 围栏兼容聊天、生成及补缺，闭合不全和截断不冒充成功', async () => {
  const fence = String.fromCharCode(96).repeat(3);
  const wrap = (value: object) => '\uFEFF' + fence + 'json\n' + JSON.stringify(value) + '\n' + fence;
  const chat = await inspectTurn(wrap({ action: 'reply', reply: '安全讨论' }), {}, false);
  expect(chat.steps).toEqual([]);
  expect(chat.reply).toBe('安全讨论');
  for (const command of [{ command: 'choose-count' }, { command: 'recover', retained: [] }]) {
    const input = { ...command, count: 1 };
    const raw = wrap({ action: 'generate', candidates: [{ name: '圆形', svg }] });
    const ok = await inspectTurn(raw, input);
    expect(ok.parts.at(-1).messageMetadata.mode).toBe('generate');
    expect(ok.steps.at(-1)).toMatchObject({ generationCalls: 1, accepted: 1, encoding: 'fenced_json' });
    const broken = await inspectTurn(raw.slice(0, -2), input);
    expect(broken.steps.at(-1)).toMatchObject({ issue: 'unclosed_fence', accepted: 0 });
    expect(broken.parts.at(-1).errorText).toBe('format');
  }
  const cut = await inspectTurn(wrap({ action: 'reply', reply: '公开正文' }), {}, true, 'max_tokens');
  expect(cut.steps.at(-1).stop).toBe('max_tokens');
  expect(cut.parts.at(-1).errorText).toBe('output_limit');
});

it('候选字段错误、危险 SVG 与截断分开记录，不能携带原始值', async () => {
  const input = { command: 'choose-count', count: 1 };
  const wrong = await inspectTurn('{"candidates":"PRIVATE"}', input);
  expect(wrong.steps.at(-1)).toMatchObject({ issue: 'candidate_shape', field: 'candidates', generationCalls: 1 });
  const bad = await inspectTurn(JSON.stringify({ candidates: [{ name: 'PRIVATE', svg: '<svg><script>PRIVATE</script></svg>' }] }), input);
  expect(bad.steps.at(-1)).toMatchObject({ issue: 'svg_check', field: 'svg', index: 0, rejected: 1, accepted: 0 });
  expect(bad.parts.at(-1).errorText).toBe('invalid');
  expect(JSON.stringify([wrong.steps, bad.steps])).not.toMatch(/PRIVATE|<script/);
});

it('QA07-08 end_turn 后 JSON 非法换行仍可核对原片段、解析输入和偏移', async () => {
  const fence = '`'.repeat(3);
  const prefix = '\uFEFF \r\n' + fence + 'json\r\n';
  const body = '{"action":"reply",\r\n"reply":"引号\\"和反斜杠\\\\原文\n第二行"}';
  const raw = prefix + body + '\r\n' + fence + '\n ';
  const { parts, steps } = await inspectTurn(raw, { debugOutput: true });
  const frames = parts.filter(p => p.data?.type === 'debug-output');
  expect(frames).toHaveLength(1);
  expect(JSON.stringify(parts)).not.toMatch(/HIDDEN_TRACE|mock-secret-key|RINOVA_ACTION_V1/);
  expect(JSON.stringify(parts.filter(p => p.data?.type !== 'debug-request'))).not.toContain('业界');
  expect(parts.find(p => p.data?.type === 'debug-request').data.request.messages.at(-1).content).toContain('业界');
  expect(frames[0].transient).toBe(true);
  const output = frames[0].data.output;
  expect(output).toMatchObject({ call: 1, task: 'chat', state: 'available', syntax: 'control',
    input: { kind: 'fenced_json', start: prefix.length, end: prefix.length + body.length },
    position: body.indexOf('\n第二行') });
  expect(output.chunks).toEqual([raw.slice(0, 2), ...raw.slice(2).match(/[\s\S]{1,5}/g)!]);
  expect(output.chunks.join('').slice(output.input.start, output.input.end)).toBe(body);
  expect(steps.at(-1)).toMatchObject({ position: output.position, issue: 'json_syntax', stop: 'end_turn' });
  expect(JSON.stringify(steps)).not.toContain('第二行');
  expect(parts.at(-1).errorText).toBe('format');
});

it.each([
  ['{"action":"reply","reply":"abc\\q"}', 'escape'],
  ['{"action":"reply","reply":"abc\\u0ggg"}', 'unicode'],
  ['{"action":"reply","reply":"abc" "bad":0}', 'separator'],
  ['{"action":"reply","reply":"abc"}{}', 'extra'],
  ['{"action":"reply","reply":"abc', 'string'],
])('诊断语法原因与异常文本分离 %#', async (raw, syntax) => {
  const { parts } = await inspectTurn(raw, { debugOutput: true });
  const result = parts.find(p => p.data?.type === 'debug-output').data.output;
  expect(result.syntax).toBe(syntax);
  expect(result.chunks.join('')).toBe(raw);
  expect(result).not.toHaveProperty('message');
  expect(parts.at(-1).errorText).toBe('format');
});

it('只向显式开启原文的当前请求返回正文，关闭或仅开启旧诊断不会得到原文', async () => {
  const raw = '{"action":"reply","format":"markdown"}\r\n**公开**\r\n第二行';
  for (const [debug, debugOutput] of [[false, true], [true, false], [false, false]] as const) {
    const { parts } = await inspectTurn(raw, { debugOutput }, debug);
    expect(parts.some(p => p.data?.type === 'debug-output')).toBe(false);
  }
  const { parts } = await inspectTurn(raw, { debugOutput: true });
  const result = parts.find(p => p.data?.type === 'debug-output').data.output;
  expect(result.chunks.join('')).toBe(raw);
  expect(raw.slice(result.input.start, result.input.end)).toBe('**公开**\r\n第二行');
  expect(result.input.kind).toBe('markdown');
  const cut = await inspectTurn('{"action":"reply","reply":"还有', { debugOutput: true }, true, 'max_tokens');
  const partial = cut.parts.find(p => p.data?.type === 'debug-output').data.output;
  expect(partial.chunks.join('')).toBe('{"action":"reply","reply":"还有');
  expect(partial.input).toBeUndefined();
  expect(cut.parts.at(-1).errorText).toBe('output_limit');
});

it.each(['mock-secret-key', 'mock-\\u0073ecret-key', '正文<think>隐藏</think>', '{"reasoning_content":"隐藏"}',
  'Authorization: Bearer private-value', 'RINOVA_ACTION_V1'])('受保护内容跨片段时不传任何原文 %#', async value => {
  const { parts } = await inspectTurn(value, { debugOutput: true });
  const item = parts.find(p => p.data?.type === 'debug-output');
  expect(item.data.output).toEqual({ state: 'protected', task: 'chat', call: 1 });
});

it('开头的思考块不进入 Debug 原文，其余内容照常解析', async () => {
  const body = '{"action":"reply","reply":"可以先聊聊。"}';
  const { parts } = await inspectTurn('<think>隐藏</think>\n' + body, { debugOutput: true });
  const result = parts.find(p => p.data?.type === 'debug-output').data.output;
  expect(result.chunks.join('')).toBe(body);
  expect(result.input).toEqual({ kind: 'json', start: 0, end: body.length });
  expect(JSON.stringify(parts)).not.toMatch(/隐藏|think/);
  expect(parts.at(-1).messageMetadata.mode).toBe('reply');
});

it('危险 SVG 仅在 Debug 原文内以文本保留，不生成候选', async () => {
  const raw = JSON.stringify({ candidates: [{ name: '测试', svg: '<svg><script>never()</script></svg>' }] });
  const { parts } = await inspectTurn(raw, { command: 'recover', count: 1, retained: [], debugOutput: true });
  const item = parts.find(p => p.data?.type === 'debug-output');
  expect(item.data.output.chunks.join('')).toBe(raw);
  expect(parts.at(-1).errorText).toBe('invalid');
  expect(parts.some(p => p.data?.type === 'candidate')).toBe(false);
});

const flight = {
  command: 'recover', count: 2, retained: [], prompt: '按推荐画，不加文字。', answer: '两枚。', debugOutput: true,
  messages: ['山湖照片', '视频', '计算器', '请推荐夜航纸飞机图标的简洁构图，限20字。'].flatMap((content, i) => [
    { role: 'user', content }, { role: 'assistant', content: i === 3 ? '斜向上，右侧三颗星点。' : '无关讨论。' },
  ]),
};
const plane = { name: '夜航', svg: '<svg viewBox="0 0 24 24"><path d="M2 12L18 3L10 18L8 13Z"/><circle cx="19" cy="11" r="1"/></svg>' };

it('QA07-11 生成和补缺只取相关素材，不复用旧动作协议或不相关讨论', async () => {
  for (const options of [{ ...flight, command: 'choose-count', retained: undefined }, flight]) {
    const r = await inspectTurn(JSON.stringify({ candidates: [plane, { name: '圆形', svg }] }), options);
    expect(r.parts.at(-1).messageMetadata.mode).toBe('generate');
    expect(lastMessages).toHaveLength(1);
    expect(lastPrompt).toContain('RINOVA_ICONS_V1');
    expect(lastPrompt).not.toMatch(/山湖照片|计算器|视频|无关讨论|"action"|RINOVA_ACTION_V1/);
    const request = r.parts.find(p => p.data?.type === 'debug-request').data.request;
    expect(request.messages).toEqual(lastMessages);
    expect(JSON.stringify(r.parts)).not.toContain('RINOVA_ICONS_V1');
    for (const fragment of ['夜航纸飞机', '斜向上，右侧三颗星点', '不加文字', '本次只生成 2 枚']) {
      expect(request.messages[0].content).toContain(fragment);
    }
    expect(r.steps.at(-1)).toMatchObject({ generationCalls: 1, modelCalls: 1, accepted: 2 });
  }
});

it('QA07-11 正常结束无公开正文、拒绝和动作错位分别记录，不计入候选或重发', async () => {
  const empty = await inspectTurn('', flight);
  expect(empty.parts.at(-1).errorText).toBe('empty_output');
  expect(empty.steps.at(-1)).toMatchObject({ issue: 'empty', field: 'root', publicFrames: 0,
    publicChars: 0, terminal: true, stop: 'end_turn', outputTokens: 90, callFrames: 5, modelCalls: 1, accepted: 0 });
  expect(empty.parts.find(p => p.data?.type === 'debug-output').data.output.chunks).toEqual([]);
  expect(JSON.stringify(empty.parts)).not.toContain('HIDDEN_TRACE');
  const wrong = await inspectTurn(JSON.stringify({ action: 'reply', candidates: [plane] }), flight);
  expect(wrong.parts.at(-1).errorText).toBe('candidate_action');
  expect(wrong.steps.at(-1)).toMatchObject({ action: 'reply', issue: 'scope', field: 'action', terminal: true,
    accepted: 0, modelCalls: 1, generationCalls: 1 });
  expect(wrong.parts.some(p => p.data?.type === 'candidate')).toBe(false);
  const refused = await inspectTurn('', flight, true, 'refusal');
  expect(refused.parts.at(-1).errorText).toBe('refused');
  expect(refused.steps.at(-1)).toMatchObject({ stop: 'refusal', accepted: 0, modelCalls: 1 });
  const cut = await inspectTurn('', flight, true, 'max_tokens');
  expect(cut.parts.at(-1).errorText).toBe('output_limit');
});

it('QA07-11 夜航虚线属性、错误路径和不安全引用不再统称描边失败，补缺仅追加新图', async () => {
  const invalid = (shape: string) => ({ name: '夜航', svg: '<svg viewBox="0 0 24 24">' + shape + '</svg>' });
  const r = await inspectTurn(JSON.stringify({ candidates: [
    invalid('<path d="M2 3L9 7" stroke="blue" stroke-dasharray="1 2"/>'),
    invalid('<path d="M2 3L"/>'),
    invalid('<path d="M2 3L9 7" some-private-token="123"/>'),
    invalid('<path d="M2 3L9 7" fill="url(https://example.invalid)"/>'), plane,
  ] }), flight);
  const checks = r.parts.filter(p => p.data?.type === 'debug-check').map(p => p.data.check);
  expect(checks.map(c => c.rule)).toEqual(['outline_attribute', 'outline_path', 'outline_attribute', 'UNSAFE_SVG_CONTENT', 'accepted']);
  expect(checks[0]).toMatchObject({ element: 1, tag: 'path', attribute: 'stroke-dasharray', index: 0 });
  expect(checks[1]).toMatchObject({ element: 1, tag: 'path', attribute: 'd', pathOffset: 5 });
  expect(checks[2].attribute).toBe('other');
  expect(JSON.stringify(checks)).not.toContain('private-token');
  expect(r.parts.at(-1).errorText).toBe('incomplete');
  const first = r.parts.find(p => p.data?.type === 'candidate').data.candidate.svg;
  const recovered = await inspectTurn(JSON.stringify({ candidates: [plane, { name: '星点', svg }] }), {
    ...flight, retained: [first], repairRules: ['outline_attribute', 'outline_path'],
  });
  expect(lastPrompt).toContain('仅用 path 和 circle');
  expect(lastMessages[0]!.content).toContain(first);
  expect(recovered.parts.filter(p => p.data?.type === 'debug-check').map(p => p.data.check.rule))
    .toEqual(['accepted', 'duplicate', 'accepted']);
  expect(recovered.parts.filter(p => p.data?.type === 'candidate')).toHaveLength(1);
  expect(recovered.parts.at(-1).messageMetadata.mode).toBe('generate');
});

it('QA07-11 判断结合完整对话，推荐保留前文、新题清空，引用范围不能越权', async () => {
  const input = { messages: flight.messages, prompt: flight.prompt };
  const ask = async (action: object, reviewed = false) => {
    const r = await inspectTurn(JSON.stringify({ action: 'ask_count', ...action }), input);
    // 打算清空前文时多一次独立复核，只给最新消息。复核不成功也照常提问。
    expect(lastMessages[0]!.content).toBe(reviewed
      ? JSON.stringify({ answeringCountQuestion: false, latestUserMessage: flight.prompt }) : '山湖照片');
    expect(r.steps.at(-1).generationCalls).toBe(0);
    return r.parts.find(p => p.data?.type === 'decision')?.data.decision;
  };
  expect(await ask({ quantity: 'recommendation', historyTurns: 0 })).toMatchObject({ historyTurns: 8 });
  expect(await ask({ context: 'new', historyTurns: 2 }, true)).toMatchObject({ historyTurns: 0 });
  expect(await ask({ historyTurns: 3 })).toMatchObject({ historyTurns: 3 });
  expect(await ask({ historyTurns: 20 })).toMatchObject({ historyTurns: 8 });
  expect(await ask({ historyTurns: -1 })).toBeUndefined();
});

it('QA07-08 偏移 85 的非法换行只恢复公开正文，分片原文和首次错误仍能对齐', async () => {
  const prefix = '{"action":"reply","reply":"';
  const a = '配'.repeat(85 - prefix.length);
  const raw = prefix + a + '\n第二段"}';
  const r = await inspectTurn(raw, { debugOutput: true });
  expect(r.reply).toBe(a + '\n第二段');
  expect(r.steps.at(-1)).toMatchObject({ issue: 'json_syntax', recovery: 'reply_lines', position: 85, generationCalls: 0 });
  expect(r.parts.find(p => p.data?.type === 'debug-output').data.output.chunks.join('')).toBe(raw);
  expect(r.parts.at(-1).messageMetadata.mode).toBe('reply');
});

it('QA07-08 画布上完整回复后续纯文本只交付一次，不能触发提案或执行第二个对象', async () => {
  const head = JSON.stringify({ action: 'reply', reply: '粉色很柔和。' });
  const r = await send('edit-icon', true, head + '\n\n适合春日。');
  expect(r.body).toContain('"mode":"reply"');
  expect(r.body).toContain('适合春日。');
  expect(r.body).not.toContain('"type":"proposal"');
  for (const suffix of ['{"action":"edit","svg":"bad"}', '<svg/>', '<think>PRIVATE</think>', '[{"action":"generate"}]']) {
    const fail = await send('edit-icon', true, head + '\n\n' + suffix);
    expect(fail.body).toContain('"errorText":"format"');
    expect(fail.body).not.toMatch(/PRIVATE|"type":"proposal"/);
  }
  const cut = await send('edit-icon', true, head + '\n\n续文', 'max_tokens');
  expect(cut.body).toContain('"errorText":"output_limit"');
});

it.each([['业界有哪些方案》', 1217], ['业界有哪些方案？', 1818], ['业界有哪些方案》', 1618]] as const)(
  'QA07-08 首次判断直接写文章 %s，模拟 %i 单位的跨片回复仅交付正文', async (prompt, size) => {
    const messages = [{ role: 'user', content: '聊聊配色建议' }, { role: 'assistant', content: '可以从主题色开始。' }];
    const article = '业界常用语义色。\n\n## 颜色层级\n- fill="currentColor"\n- {"color":"blue"}\n'.padEnd(size - 1, '色') + '。';
    const { parts, steps, reply } = await inspectTurn(article, { messages, prompt, debugOutput: true });
    expect(reply).toBe(article);
    expect(parts.at(-1).messageMetadata.mode).toBe('reply');
    expect(steps.at(-1)).toMatchObject({ issue: 'not_object', field: 'root', firstIssue: 'not_object',
      recovery: 'plain_reply', encoding: 'text', task: 'chat', stop: 'end_turn', modelCalls: 1, generationCalls: 0 });
    const evidence = parts.find(p => p.data?.type === 'debug-output').data.output;
    expect(evidence.chunks.join('')).toBe(article);
    expect(evidence.input).toEqual({ kind: 'text', start: 0, end: size });
    expect(parts.filter(p => p.type === 'text-delta')).toHaveLength(1);
    expect(parts.some(p => ['candidate', 'proposal', 'decision'].includes(p.data?.type))).toBe(false);
  });

it.each(['generate', 'edit-icon', 'edit-region'])('QA07-08 %s 原生文章必须完整到达并通过整段检查', async path => {
  const article = '## 建议\n\n- 明暗对比\n- 透明背景';
  const json = await send(path, false, article);
  expect(json.json()).toMatchObject({ mode: 'reply', reply: article });
  const valid = await send(path, true, article);
  expect(valid.body).toContain('"mode":"reply"');
  expect(valid.body).not.toMatch(/"type":"(?:proposal|candidate|decision)"/);
  for (const bad of [await send(path, true, article, 'max_tokens'), await send(path, true, article, 'end_turn', false)]) {
    expect(bad.body).not.toMatch(/明暗对比|text-delta|"type":"finish"/);
    expect(bad.body).toMatch(/output_limit|interrupted/);
  }
});

it.each(['\n{"action":"generate","count":2}', '\n```json\n{"action":"edit"}\n```', '\naction: generate',
  '\n{"action":"generate"', '\n<svg/>', '\n<script>bad()</script>', '\n<think>私密</think>', 'mock-secret-key',
  'RINOVA_ACTION_V1'])('QA07-08 末尾混入动作、畸形对象、受限或受保护内容不回显任何正文 %#', async suffix => {
    const { parts, reply, steps } = await inspectTurn('业界常见做法如下。\n' + '一段设计说明。'.repeat(12) + suffix);
    expect(reply).toBe('');
    expect(parts.at(-1).type).toBe('error');
    expect(steps.at(-1).generationCalls).toBe(0);
    expect(steps.at(-1).recovery).toBeUndefined();
  });
