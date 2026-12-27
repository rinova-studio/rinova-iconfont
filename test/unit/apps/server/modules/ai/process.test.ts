import Fastify from 'fastify';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AI_THOUGHT_MAX, aiProcessSchema, type AiProcess, type AiProvider } from '@rinova/shared';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { createProcessLog } from '@src/server/modules/ai/process.js';
import { streamAiProvider } from '@src/server/modules/ai/provider.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { withChatCheck } from './chat-check.js';
import { noTurns } from './no-turns.js';

const app = Fastify();
const sqlite = openSqliteDatabase(':memory:');
const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(async (_, init) => {
  const body = JSON.parse(String(init.body));
  if (!body.stream) return Response.json({ content: [{ type: 'text', text: JSON.stringify(shape(3)) }] });
  sent.push(body);
  const parts = script.shift();
  if (!parts) throw new Error('多发了请求');
  const ending = parts.includes(cut) ? [] : [{ type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }];
  return new Response([...parts.filter(part => part !== cut), ...ending]
    .map(part => 'data: ' + JSON.stringify(part) + '\n\n').join(''));
}) });
const shape = (r: number, name = '杯子') =>
  ({ name, svg: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="${r}"/></svg>` });

type Part = object;
let script: Part[][] = [];
const sent: { system: string; messages: { role: string; content: string }[] }[] = [];
const text = (value: string | object): Part => ({ type: 'content_block_delta',
  delta: { type: 'text_delta', text: typeof value === 'string' ? value : JSON.stringify(value) } });
const thought = (value: string): Part => ({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: value } });
const hidden = thought('逐步推敲');
// 签名和加密内容不是文字，任何时候都不显示。
const sealed: Part[] = [{ type: 'content_block_start', content_block: { type: 'redacted_thinking', data: 'SEALED_TRACE' } },
  { type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'SEALED_TRACE' } }];
// 上游没说完就断开。
const cut: Part = {};
const explain = (value: string): Part => ({ type: 'content_block_delta', delta: { type: 'summary_text_delta', text: value } });

beforeAll(async () => {
  runMigrations(sqlite);
  service.updateAdminConfig({ provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'HIDDEN_KEY', baseUrl: 'https://example.invalid' });
  await service.testAdminConfig();
  service.toggleAdminConfig({ enabled: true });
  app.setErrorHandler((error, _, reply) => error instanceof AppError
    ? reply.status(error.statusCode).send(errorBody(error.code, error.message, error.details)) : reply.send(error));
  app.register(aiRoutes, { aiService: service, turnRunner: noTurns });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await app.close(); sqlite.close(); });

async function run(replies: Part[][], input: object, path = 'chat') {
  script = [...replies];
  sent.length = 0;
  const response = await app.inject({ method: 'POST', url: '/api/ai/' + path,
    headers: { accept: 'text/event-stream' }, payload: { process: true, ...input } });
  expect(response.body).not.toMatch(/HIDDEN_KEY|SEALED_TRACE|RINOVA_|example\.invalid/);
  const frames = response.body.trim().split('\n\n').slice(0, -1).map(row => JSON.parse(row.slice(6)));
  // 按页面收到的顺序还原：每条记录占第一次出现的位置，内容取最后一次更新。
  const timeline: (string | AiProcess)[] = [];
  const at = new Map<string, number>();
  for (const frame of frames) {
    if (frame.type === 'text-start') at.set(frame.id, timeline.push('') - 1);
    if (frame.type === 'text-delta') timeline[at.get(frame.id)!] += frame.delta;
    if (frame.data?.type !== 'process') continue;
    expect(frame.transient).toBeUndefined();
    if (at.has(frame.id)) timeline[at.get(frame.id)!] = frame.data.process;
    else at.set(frame.id, timeline.push(frame.data.process) - 1);
  }
  expect(script).toHaveLength(0);
  return { frames, timeline, last: frames.at(-1), items: timeline.filter(row => typeof row !== 'string') as AiProcess[],
    events: frames.filter(frame => frame.data).map(frame => frame.data) };
}
const user = (index = -1) => sent.at(index)!.messages.at(-1)!.content;

const talk = [
  { role: 'user', content: '智能家居图标统一用 2px 圆角线条。' }, { role: 'assistant', content: '好，统一 2px 圆角。' },
  { role: 'user', content: '咖啡杯热气给两个方案，先别画。' }, { role: 'assistant', content: '方案一：马克杯加三缕热气。方案二：俯视杯口。' },
];
const pick = '按你推荐的第一个方案画，来 1 枚';
const one = { quantity: 'explicit_candidates', currentUserConfirmed: true, count: 1 };
const icons = { candidates: [{ ...shape(4), slug: 'coffee-mug' }] };

it.each([{ historyTurns: 0 }, { context: 'new' }, { historyTurns: 1 }])(
  'QA07-30 首次判断漏带前文时，依赖前文的出图仍收到方案和更早的限制 %j', async wrong => {
    const r = await run([[text({ action: 'generate', ...one, ...wrong })], [text({ ...one, selfContained: false })], [text(icons)]],
      { prompt: pick, messages: talk });
    expect(r.last.messageMetadata.mode).toBe('generate');
    expect(user()).toContain('马克杯加三缕热气');
    expect(user()).toContain('2px 圆角');
    expect(user()).toContain('用户输入：' + pick);
    expect(r.events.find(e => e.type === 'started' && e.target)).toEqual({ type: 'started', target: 1, historyTurns: 8 });
  });

it('QA07-09 自成一题的新主题仍不带旧对话', async () => {
  const r = await run([[text({ action: 'generate', ...one, historyTurns: 0 })], [text({ ...one, selfContained: true })], [text(icons)]],
    { prompt: '画 1 枚雨伞图标', messages: talk });
  expect(r.last.messageMetadata.mode).toBe('generate');
  expect(user()).not.toContain('咖啡杯');
});

it('QA07-30 先问枚数时也冻结前文，点选后继续带入', async () => {
  const ask = await run([[text({ action: 'ask_count', context: 'new', historyTurns: 0 })],
    [text({ quantity: 'recommendation', count: null, currentUserConfirmed: false, selfContained: false })]],
  { prompt: '按你推荐的第一个方案画', messages: talk });
  const { decision } = ask.events.find(e => e.type === 'decision');
  expect(decision).toMatchObject({ kind: 'count', historyTurns: 8 });
  expect(decision.context).toBeUndefined();
  await run([[text(icons)]], { prompt: '按你推荐的第一个方案画', messages: talk,
    command: 'choose-count', count: 1, boundTurns: decision.historyTurns }, 'generate');
  expect(user()).toContain('马克杯加三缕热气');
  // 复核没有给出结论时沿用首次判断，提问照常进行。
  const fallback = await run([[text({ action: 'ask_count', historyTurns: 0 })], [text('无法判断')]], { prompt: '画雨伞', messages: talk });
  expect(fallback.events.find(e => e.type === 'decision').decision).toMatchObject({ kind: 'count', historyTurns: 0 });
  expect(fallback.items.at(-1)).toMatchObject({ tool: 'action_guard', state: 'failed' });
});

it('QA07-30 回答枚数时改成引用前文的方案，换掉待画主题但保留前文', async () => {
  const r = await run([[text({ action: 'generate', ...one, context: 'new' })], [text({ ...one, selfContained: false })], [text(icons)]],
    { prompt: '画雨伞', answer: '算了，按你刚才推荐的第一个画 1 枚', messages: talk });
  expect(r.events.find(e => e.type === 'started' && e.target)).toEqual({ type: 'started', target: 1, context: 'new', historyTurns: 8 });
  expect(user()).toContain('马克杯加三缕热气');
  expect(user()).not.toContain('画雨伞');
});

it('只报枚数时不受自成一题影响，仍沿用待画主题', async () => {
  const r = await run([[text({ action: 'generate', ...one, context: 'continue' })], [text({ ...one, selfContained: false })], [text(icons)]],
    { prompt: '画雨伞', answer: '1 枚', messages: talk, boundTurns: 0 });
  expect(r.last.messageMetadata.mode).toBe('generate');
  expect(user()).toContain('当前创作主题：画雨伞');
  expect(user()).not.toContain('咖啡杯');
});

it('QA07-15 标识取模型给出的英文，拼音、缺失或不合规时不拼凑', async () => {
  const r = await run([[text({ action: 'generate', ...one, count: 4 })], [text({ ...one, count: 4 })], [text({ candidates: [
    { ...shape(2, '暖阳初升'), slug: 'Rising-Sun' }, { ...shape(3, '暖阳初升'), slug: 'nuan-yang-chu-sheng' },
    { ...shape(4, '搜索'), slug: 'so_1' }, shape(5, '暖阳初升')] })]], { prompt: '画 4 枚暖阳' });
  expect(r.events.filter(e => e.type === 'candidate').map(e => e.candidate.suggestedSlug))
    .toEqual(['rising-sun', 'ai-icon-2', 'search', 'ai-icon-4']);
});

it('思考、正文和再次思考按发生顺序各占一条，正文合起来仍完整', async () => {
  const first = '先定一个主色，再用同色系拉开层次，图标在小尺寸下才清楚。';
  const second = '\n\n最后检查深色背景。';
  const r = await run([[thought('先判断'), thought('意图'), text({ action: 'respond' })],
    [explain('先比较'), explain('两种配色'), text(first), ...sealed, text(second)]], { prompt: '怎么配色' });
  expect(r.timeline.map(row => typeof row === 'string' ? row : [row.title, row.state, row.text])).toEqual([
    ['理解要求', 'done', '先判断意图'], ['组织回答', 'done', '先比较两种配色'], first, ['组织回答', 'done', undefined], second,
  ]);
  expect(r.items.every(item => typeof item.elapsed === 'number' && item.kind === 'thinking')).toBe(true);
  expect(new Set(r.items.map(item => item.id)).size).toBe(3);
  // 过程里已有思考内容，不再另发一份。
  expect(r.events.some(e => e.type === 'reasoning')).toBe(false);
});

it('思考里的密钥和凭据与工具记录一样写成 ***，分两次到达的密钥也不会先露出一半', async () => {
  const r = await run([[text({ action: 'respond' })],
    [thought('检出令牌 Bearer abcdefgh12345678 和 sk-abcdefgh12345678，以及 HIDDEN'), thought('_KEY。'), text('已忽略。')]], { prompt: '看看配置' });
  expect(r.items.at(-1)).toMatchObject({ kind: 'thinking', state: 'done', text: '检出令牌 Bearer *** 和 ***，以及 ***。' });
  expect(JSON.stringify(r.events)).not.toContain('HIDDEN');
});

const chunk = (delta: object) => ({ choices: [{ delta }] });
async function think(provider: AiProvider, frames: object[]) {
  const seen: AiProcess[] = [];
  const summary = vi.fn();
  const body = vi.fn();
  const stream = provider === 'ollama' ? frames.map(row => JSON.stringify(row) + '\n').join('')
    : frames.map(row => 'data: ' + JSON.stringify(row) + '\n\n').join('') + (provider === 'anthropic' ? '' : 'data: [DONE]\n\n');
  await streamAiProvider({
    provider, baseUrl: 'https://example.invalid', model: 'unit', apiKey: 'HIDDEN_KEY', task: 'reply', systemPrompt: '', userPrompt: '你好',
    signal: new AbortController().signal, metrics: { phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0,
      process: createProcessLog(item => { seen.push(item); }) },
  }, () => {}, body, async () => new Response(stream), summary);
  expect(JSON.stringify(seen)).not.toContain('SEALED_TRACE');
  return { last: seen.at(-1), body: body.mock.calls.flat().join(''), summary };
}

it.each<[AiProvider, object[]]>([
  ['ollama', [{ message: { thinking: '先想' } }, { message: { thinking: '清楚' } }, { message: { content: '好' }, done: true }]],
  ['anthropic', [{ type: 'content_block_start', content_block: { type: 'thinking', thinking: '先' } }, thought('想清楚'), ...sealed,
    { type: 'content_block_stop' }, text('好'), { type: 'message_stop' }]],
  ['openai', [chunk({ reasoning: '先想' }), chunk({ reasoning: '清楚' }), chunk({ content: '好' })]],
  ['openai-compatible', [chunk({ reasoning_content: '先想', reasoning: '先想' }), chunk({ reasoning_content: '清楚' }),
    chunk({ reasoning_details: [{ type: 'reasoning.encrypted', data: 'SEALED_TRACE' }] }), chunk({ content: '好' })]],
  ['openai-compatible', [chunk({ content: '<think>\n先' }), chunk({ content: '想清楚\n</th' }), chunk({ content: 'ink>\n\n好' })]],
  ['openai-compatible', [chunk({ content: '<think>先想清楚</think>好' })]],
])('%s 返回的思考原文写进思考记录，不当作公开摘要另行交出 %#', async (provider, frames) => {
  const r = await think(provider, frames);
  expect(r.last).toMatchObject({ kind: 'thinking', title: '组织回答', state: 'done', text: '先想清楚' });
  expect(r.body).toBe('好');
  expect(r.summary).not.toHaveBeenCalled();
});

it('公开摘要和原文同时到达时只取一份，没有写完的思考块也保留内容', async () => {
  const both = await think('openai-compatible', [chunk({ reasoning: '先想清楚', reasoning_summary: '先想清楚' }), chunk({ content: '好' })]);
  expect(both.last!.text).toBe('先想清楚');
  expect(both.summary.mock.calls).toEqual([['先想清楚']]);
  const open = await think('openai-compatible', [chunk({ content: '<think>只想没说，后面断开了' })]);
  expect(open).toMatchObject({ body: '', last: { state: 'done', text: '只想没说，后面断开了' } });
  // 关闭思考时有的渠道仍会写一个空的思考块。
  expect((await think('openai-compatible', [chunk({ content: '<think>\n\n</think>\n\n好' })])).last).toBeUndefined();
});

it('长思考逐字到达时放慢更新，停止时也补齐最后收到的内容', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  const seen: AiProcess[] = [];
  const log = createProcessLog(item => { seen.push(item); });
  const { add } = log.think('reply', null)!;
  const words = Array.from({ length: 20_000 }, (_, i) => String.fromCodePoint(0x4e00 + i % 5000));
  for (const word of words) {
    add(word);
    vi.advanceTimersByTime(5);
  }
  expect(seen.length).toBeGreaterThan(50);
  expect(seen.length).toBeLessThan(200);
  // 逐字重发要传 2 亿字。
  expect(seen.reduce((sum, item) => sum + (item.text?.length ?? 0), 0)).toBeLessThan(1_000_000);
  expect(seen.at(-1)!.text!.length).toBeLessThan(words.length);
  log.close();
  expect(seen.at(-1)).toMatchObject({ state: 'stopped', text: words.join('') });
});

it('过长的思考只保留前面的内容并注明，结尾的半个密钥不显示', () => {
  const seen: AiProcess[] = [];
  const log = createProcessLog(item => { seen.push(item); });
  const long = log.think('reply', 'HIDDEN_KEY')!;
  long.add('长'.repeat(AI_THOUGHT_MAX - 10));
  long.add('后面的内容'.repeat(10));
  long.add('不再保留');
  long.end();
  expect(seen.at(-1)!.text).toHaveLength(AI_THOUGHT_MAX);
  expect(seen.at(-1)!.text).toMatch(/长\n\n（思考较长，后面的内容没有保留）$/);
  expect(aiProcessSchema.safeParse(seen.at(-1)).success).toBe(true);
  const half = log.think('reply', 'HIDDEN_KEY')!;
  half.add('密钥是 HIDDEN_K');
  half.end();
  expect(seen.at(-1)).toMatchObject({ state: 'done', text: '密钥是' });
});

it('代码块中途插入思考时不拆开正文', async () => {
  const code = '示例如下，可以直接复制到页面里使用：\n```html\n<svg viewBox="0 0 24 24">';
  const r = await run([[text({ action: 'respond' })], [text(code), hidden, text('</svg>\n```')]], { prompt: '给个例子' });
  expect(r.timeline.filter(row => typeof row === 'string')).toEqual([code + '</svg>\n```']);
});

it('没有思考信号的普通回答不产生思考记录，未开启时不发送过程', async () => {
  const r = await run([[text({ action: 'respond' })], [text('可以。')]], { prompt: '可以吗' });
  expect(r.timeline).toEqual(['可以。']);
  const off = await run([[hidden, text({ action: 'respond' })], [explain('公开说明'), hidden, text('可以。')]], { prompt: '可以吗', process: false });
  expect(off.items).toEqual([]);
  // 思考原文只写进思考记录，这里仍只有公开摘要。
  expect(off.events.flatMap(e => e.type === 'reasoning' ? [e.text] : [])).toEqual(['公开说明']);
});

it('出图过程记录真实参数、逐枚进度和拦截原因，不编造命令', async () => {
  const r = await run([[hidden, text({ action: 'generate', ...one, count: 2 })], [hidden, text({ ...one, count: 2 })],
    [hidden, text({ candidates: [shape(4), { name: '越界', svg: '<svg viewBox="0 0 24 24"><circle cx="30" cy="12" r="4"/></svg>' }] })]],
  { prompt: '画 2 枚杯子，密钥 HIDDEN_KEY' });
  expect(r.items.map(item => [item.kind, item.tool ?? item.title, item.state])).toEqual([
    ['thinking', '理解要求', 'done'], ['tool', 'action_guard', 'done'],
    ['thinking', '构思图形', 'done'], ['tool', 'svg_generate_verify', 'failed'],
  ]);
  expect(r.items[1]).toMatchObject({ note: '明确 2 枚', input: { latestUserMessage: '画 2 枚杯子，密钥 ***' },
    output: { quantity: 'explicit_candidates', count: 2 } });
  expect(r.items[3]).toMatchObject({ note: '1/2 通过', input: { count: 2, target: 2, retained: 0 },
    output: { accepted: ['杯子'], rejected: 1 }, failure: '图形超出画板' });
  expect(JSON.stringify(r.items)).not.toContain('command');
  const notes = r.events.filter(e => e.type === 'process' && e.process.tool === 'svg_generate_verify').map(e => e.process.note);
  expect(notes).toEqual([undefined, '已通过 1/2', '已通过 1/2，拦截 1', '1/2 通过']);
});

it('补缺和修改各用自己的记录，修改被拦截时写明原因', async () => {
  const retained = [shape(4).svg];
  const fill = await run([[text({ candidates: [shape(5)] })]],
    { prompt: '画 2 枚杯子', command: 'recover', count: 2, retained }, 'generate');
  expect(fill.items).toMatchObject([{ tool: 'recover_missing', state: 'done', input: { count: 1, target: 2, retained: 1 } }]);
  const edit = (svg: string) => run([[text({ action: 'edit', svg, summary: '放大' })]], { prompt: '放大', svg: shape(4).svg }, 'edit-icon');
  expect((await edit(shape(6).svg)).items).toMatchObject([{ tool: 'svg_verify', state: 'done', note: '已通过' }]);
  const same = await edit(shape(4).svg);
  expect(same.items).toMatchObject([{ tool: 'svg_verify', state: 'failed', note: '已拦截', failure: '图形没有有效变化，请调整说明' }]);
  expect(same.last.errorText).toBe('invalid');
});

it('整理历史和容量不足都有记录，异常结束后没有仍在进行的条目', async () => {
  const messages = Array.from({ length: 8 }, () => talk.slice(2)).flat();
  const memory = { through: 0, pins: [] };
  const r = await run([[hidden, text({ summary: '在聊咖啡杯', keep: [] })], [text({ action: 'respond' })], [text('可以。')]],
    { prompt: '继续', messages, memory });
  expect(r.items).toMatchObject([{ tool: 'context_compact', state: 'done', output: { compactedTurns: 4 } }]);
  const broken = await run([[text({ action: 'generate', ...one })], [text({ ...one })], [hidden, cut]], { prompt: '画 1 枚杯子' });
  expect(broken.items.map(item => item.state)).toEqual(['done', 'stopped', 'failed']);
  vi.stubEnv('RINOVA_AI_LIMITS', JSON.stringify({ 'anthropic:unit': { context: 6400 } }));
  const full = await run([[text({ action: 'generate', ...one, count: 4 })], [text({ ...one, count: 4 })]], { prompt: '画 4 枚杯子' });
  expect(full.last.errorText).toBe('context_limit');
  expect(full.items.at(-1)).toMatchObject({ tool: 'budget_preflight', state: 'failed', note: '已阻断', input: { capacity: 6400 } });
});

it('按模型给出各档位的推理预留，和发送前预检同一口径', () => {
  expect(service.getPublicStatus().models![0]!.reasoningReserve)
    .toEqual({ default: 1792, off: 0, low: 1024, medium: 4096, high: 8192 });
});
