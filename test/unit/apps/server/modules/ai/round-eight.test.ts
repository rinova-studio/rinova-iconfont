import Fastify from 'fastify';
import { afterAll, beforeAll, afterEach, expect, it, vi } from 'vitest';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { streamAiProvider } from '@src/server/modules/ai/provider.js';
import { planBudget } from '@src/server/modules/ai/budget.js';
import { outputCeiling } from '@src/server/modules/ai/model-specs.js';
import { checkEvidence, validateAndRepairAiSvg } from '@src/server/modules/ai/validator.js';
import { withChatCheck } from './chat-check.js';
import { noTurns } from './no-turns.js';

const app = Fastify();
const sqlite = openSqliteDatabase(':memory:');
const task = '生成24像素的太阳图标';
const plan = { action: 'generate', quantity: 'explicit_candidates', currentUserConfirmed: true, count: 2 };
const verify = { quantity: 'explicit_candidates', currentUserConfirmed: true, count: 2 };
const sun = (r: number) => ({ name: '太阳', svg: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="${r}"/></svg>` });
const icons = { candidates: [sun(4), sun(5)] };
const frame = (part: object) => 'data: ' + JSON.stringify(part) + '\n\n';
let script: (object | string)[] = [];
const sent: Record<string, any>[] = [];
beforeAll(async () => {
  runMigrations(sqlite);
  const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(async (_, init) => {
    const payload = JSON.parse(String(init.body));
    if (!payload.stream) return Response.json({ content: [{ type: 'text', text: JSON.stringify(sun(3)) }] });
    sent.push(payload);
    const next = script.shift();
    if (!next) throw new Error('extra request');
    if (next === 'limit-without-text') {
      return new Response(frame({ type: 'message_delta', delta: { stop_reason: 'max_tokens' },
        usage: { input_tokens: 279, output_tokens: 12544 } }) + frame({ type: 'message_stop' }));
    }
    const text = typeof next === 'string' ? next : JSON.stringify(next);
    return new Response(frame({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'PRIVATE_TRACE' } }) +
      (text.match(/[\s\S]{1,8}/g) ?? []).map(s => frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: s } })).join('') +
      frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 100, cache_read_input_tokens: 20, cache_creation_input_tokens: 3, output_tokens: 456, cost: 0.002, currency: 'USD' } }) +
      frame({ type: 'message_stop' }));
  }) });
  service.updateAdminConfig({ provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'HIDDEN_KEY', baseUrl: 'https://example.invalid' });
  await service.testAdminConfig();
  service.toggleAdminConfig({ enabled: true });
  service.setDebugEnabled(true);
  app.setErrorHandler((error, _, reply) => error instanceof AppError
    ? reply.status(error.statusCode).send(errorBody(error.code, error.message, error.details)) : reply.send(error));
  app.register(aiRoutes, { aiService: service, turnRunner: noTurns });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await app.close(); sqlite.close(); });

async function run(outputs: (object | string)[], extra: object = {}, path = 'chat') {
  script = [...outputs];
  sent.length = 0;
  const response = await app.inject({ method: 'POST', url: '/api/ai/' + path, headers: { accept: 'text/event-stream' },
    payload: { prompt: task, debug: true, debugOutput: true, reasoningEffort: 'high', ...extra } });
  expect(response.body).not.toMatch(/HIDDEN_KEY|PRIVATE_TRACE|RINOVA_(ACTION|TOPIC|VERIFY|RECHECK|SUMMARY|ICONS)_V1|example.invalid/);
  const frames = response.statusCode === 200 ? response.body.trim().split('\n\n').slice(0, -1).map(s => JSON.parse(s.slice(6))) : [];
  const events = frames.filter(p => p.data).map(p => p.data);
  const data = (key: string) => events.filter(e => e.type === 'debug-' + key).map(e => e[key]);
  return { response, frames, events, last: frames.at(-1), requests: data('request'), outputs: data('output'),
    checks: data('check'), steps: events.filter(e => e.type === 'debug').map(e => e.step) };
}
it('平台关闭后忽略手工传入的 Debug 参数并正常生成', async () => {
  const toggle = (enabled: boolean) => app.inject({ method: 'POST', url: '/api/admin/ai-config/debug', payload: { enabled } });
  await toggle(false);
  try {
    const r = await run([plan, verify, icons]);
    expect(r.last.messageMetadata.mode).toBe('generate');
    expect(r.events.filter(e => e.type.startsWith('debug'))).toEqual([]);
  } finally {
    await toggle(true);
  }
});

const old = { name: '星星', svg: sun(9).svg };
const mixed = [{ ...plan, candidates: [old, old] }, JSON.stringify(plan) + '\n\n已生成星星 <svg/>'];

it.each(mixed.map(value => [value]))('QA07-08 首次异常单列，重判和复核后只接收独立候选 %#', async value => {
  const r = await run([value!, { ...plan, context: 'continue' }, verify, icons], { answer: '两枚。' });
  expect(r.requests.map(m => m.task)).toEqual(['chat', 'recheck', 'verify', 'generate']);
  expect(r.outputs).toHaveLength(4);
  expect(r.events.filter(e => e.type === 'rechecking')).toHaveLength(1);
  expect(r.steps.find(s => s.phase === 'recheck')).toMatchObject(typeof value === 'string'
    ? { position: 94, issue: 'json_syntax', evidence: 'trailing', stop: 'end_turn' }
    : { issue: 'schema', field: 'candidates', evidence: 'mixed_candidates' });
  expect(r.last.messageMetadata.mode).toBe('generate');
  expect(r.events.filter(e => e.type === 'candidate').map(e => e.candidate.name)).toEqual(['太阳', '太阳']);
  expect(JSON.stringify(sent)).not.toContain('星星');
  expect(r.steps.at(-1)).toMatchObject({ modelCalls: 4, generationCalls: 1, accepted: 2 });
  for (const [i, input] of r.requests.entries()) {
    expect(input.messages).toEqual(sent[i]!.messages);
    expect(input.budget).toBe(sent[i]!.max_tokens);
    expect(input).toMatchObject({ effort: 'high', effortField: 'output_config.effort', stream: true });
  }
  expect(r.requests[3].budget).toBe(131072);
});

it('重判再次混入输出即终止，相反结论不执行，不沿用原判的数量', async () => {
  const fail = await run(mixed, { answer: '两枚' });
  expect(fail.last.errorText).toBe('format');
  expect(fail.steps.at(-1)).toMatchObject({ modelCalls: 2, generationCalls: 0, requested: 0 });
  expect(fail.checks).toEqual([]);
  const ask = await run([mixed[1]!, { action: 'ask_count', context: 'new' }], { answer: task });
  expect(ask.events.find(e => e.type === 'decision').decision).toMatchObject({ kind: 'count', context: 'new' });
  expect(ask.steps.at(-1).generationCalls).toBe(0);
  const conflict = await run([mixed[0]!, { ...plan, context: 'continue' }, { ...verify, count: 3 }], { answer: '两枚' });
  expect(conflict.steps.at(-1)).toMatchObject({ issue: 'count_disagreement', generationCalls: 0 });
});

it('QA07-09 只含 action 和 quantity 的换题仍指向最新要求，并显示实际渠道合并后的上下文', async () => {
  const r = await run([{ action: 'ask_count', quantity: 'dimensions' }, { context: 'new' }], { prompt: '生成五枚星星图标', answer: task,
    messages: [{ role: 'user', content: '旧一' }, { role: 'user', content: '旧二' }] });
  expect(r.events.find(e => e.type === 'decision').decision.context).toBe('new');
  expect(r.requests[0].messages).toEqual(sent[0]!.messages);
  expect(r.requests[0].messages[0].content).toContain('旧一\n\n旧二');
  expect(r.requests[0].messages[0].content).toContain(task);
});

it('正文安全拒绝单列，不把带 SVG 的 Markdown 或私有内容当作语法错误', async () => {
  const r = await run(['{"action":"reply","format":"markdown"}\n示例\n```svg\n<svg viewBox="0 0 24 24"/>\n```']);
  expect(r.last.errorText).toBe('safety');
  expect(r.steps.at(-1)).toMatchObject({ issue: 'unsafe_text', evidence: 'markup', textOffset: 10, generationCalls: 0 });
  expect(r.steps.at(-1).position).toBeUndefined();
  const guard = await run([{ action: 'unsupported' }], { prompt: 'HIDDEN_KEY' });
  expect(guard.requests[0].messages).toBeUndefined();
});

it('逐枚记录画板、轮廓位置、重复、净化与合格项，恢复不覆盖已有图形', async () => {
  const wrong = { ...sun(4), svg: sun(4).svg.replace('24 24', '48 48') };
  const unsafe = { name: '危险', svg: '<svg><script>bad()</script></svg>' };
  const r = await run([{ candidates: [wrong, sun(16), sun(4), sun(4), unsafe] }], { command: 'choose-count', count: 2 });
  expect(r.checks.map(c => c.rule)).toEqual(['viewbox', 'bounds', 'accepted', 'duplicate', 'unsafe']);
  expect(r.checks[0].actual).toEqual([0, 0, 48, 48]);
  expect(r.checks[1]).toMatchObject({ path: 0, index: 1, min: 0, max: 24 });
  expect(r.checks[1].actual).toBeGreaterThan(24);
  expect(r.checks[4].offset).toBe(5);
  expect(r.last.errorText).toBe('incomplete');
  const next = await run([{ candidates: [sun(5)] }], { command: 'recover', count: 2, retained: [sun(4).svg], repairRules: ['bounds', 'duplicate'] });
  expect(next.checks.map(c => c.source)).toEqual(['retained', 'candidate']);
  expect(next.requests[0].messages[0].content).toContain('bounds, duplicate');
  expect(next.last.messageMetadata.mode).toBe('generate');
});

it('额度不足时保留流前诊断与 HTTP 错误，绝不发请求', async () => {
  vi.stubEnv('RINOVA_AI_LIMITS', JSON.stringify({ 'anthropic:unit': { output: 2048 } }));
  const r = await run([], { command: 'choose-count', count: 2 });
  expect(r.response.statusCode).toBe(502);
  expect(r.response.json().error.details).toMatchObject({ reason: 'output_limit', debug: {
    limitSource: 'output_plan', outputLimit: 2048, modelCalls: 0, generationCalls: 0, target: 2,
  } });
  expect(sent).toHaveLength(0);
});

it('QA07-10 渠道 max_tokens 无公开输出，区分实际用量和请求上限，推理量保持未知', async () => {
  const r = await run([{ ...plan, context: 'refine' }, verify, 'limit-without-text'], {
    prompt: '请画两架飞机同框的图标', answer: '两枚图标，每枚各三架飞机。',
  });
  expect(r.last.errorText).toBe('output_limit');
  expect(r.requests).toHaveLength(3);
  expect(r.steps.at(-1)).toMatchObject({ task: 'generate', limitSource: 'finish', stop: 'max_tokens',
    requested: 2, generationCalls: 1, accepted: 0, rejected: 0, budget: 131072, outputTokens: 12544, inputTokens: 279 });
  expect(r.steps.at(-1).reasoningTokens).toBeUndefined();
  expect(r.steps.at(-1).firstTextMs).toBeUndefined();
  expect(r.outputs.at(-1)).toMatchObject({ call: 3, chunks: [] });
});

it('QA07-10 逐枚恢复仅请求一次，未完成原目标不误报成功', async () => {
  const params = { command: 'recover', count: 2, singleRecovery: true };
  const first = await run([icons], { ...params, retained: [] });
  expect(first.events.filter(e => e.type === 'candidate')).toHaveLength(1);
  expect(first.last.errorText).toBe('incomplete');
  expect(first.steps.at(-1)).toMatchObject({ target: 2, requested: 1, accepted: 1, modelCalls: 1 });
  const next = await run([{ candidates: [sun(5)] }], { ...params, retained: [sun(4).svg] });
  expect(next.last.messageMetadata.mode).toBe('generate');
  expect(next.steps.at(-1)).toMatchObject({ retained: 1, requested: 1, accepted: 1, modelCalls: 1 });
});

it('QA07-43 请求额度不再按估算收紧，部署配置优先，预检要求不变', () => {
  const plan = (task: 'generate' | 'reply' | 'edit', effort: 'medium' | 'high' | undefined, entry = {}, provider: 'anthropic' | 'openai' | 'ollama' = 'anthropic') => {
    const req = { provider, task, model: 'unit', baseUrl: '', systemPrompt: '', userPrompt: '讲讲设计思路', reasoningEffort: effort,
      generationCount: task === 'generate' ? 2 : undefined };
    const config = JSON.stringify({ [provider + ':unit']: entry });
    const budget = planBudget(req, config);
    return { ...budget, ceiling: outputCeiling(req, budget, config) };
  };
  for (const [task, reserve] of [['generate', 12544], ['reply', 9984], ['edit', 10496]] as const) {
    expect(plan(task, 'high')).toMatchObject({ ceiling: 131072, reserve });
    expect(plan(task, undefined).ceiling).toBe(131072);
    expect(plan(task, 'high', { output: 12999 }).ceiling).toBe(12999);
    // 容量只够最低要求时照常发送，按剩余空间给额度。
    const tight = plan(task, 'high', { context: reserve + 100 });
    expect(tight.failure).toBeUndefined();
    expect(tight.ceiling).toBe(reserve + 100 - tight.estimatedInput);
    expect(plan(task, 'high', { output: 8192 }).failure).toBe('output_limit');
  }
  // 这两种协议不传就是模型自身的上限，部署声明后才传。
  for (const provider of ['openai', 'ollama'] as const) {
    expect(plan('generate', 'high', {}, provider).ceiling).toBeUndefined();
    expect(plan('generate', 'high', { output: 20000 }, provider).ceiling).toBe(20000);
  }
});

it('连接后一直没有任何数据，30 分钟才停止，不当作渠道截断', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const fetch = vi.fn(async (_: string, init: RequestInit) => new Promise<Response>((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
  }));
  const pending = streamAiProvider({ provider: 'anthropic', task: 'generate', model: 'unit', baseUrl: 'https://example.invalid',
    systemPrompt: '', userPrompt: '两枚各三架', signal: controller.signal }, vi.fn(), vi.fn(), fetch);
  const checked = expect(pending).rejects.toMatchObject({ reason: 'idle_timeout' });
  await vi.advanceTimersByTimeAsync(1_799_000);
  expect(fetch.mock.calls[0]![1].signal!.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1001);
  await checked;
  expect(controller.signal.aborted).toBe(false);
  expect(fetch).toHaveBeenCalledOnce();
});

it('体积超限返回真实字节数与限制', () => {
  const large = '星'.repeat(22000);
  try { validateAndRepairAiSvg(large); } catch (error) {
    expect(checkEvidence(error)).toEqual({ rule: 'bytes', actual: 66000, max: 65536 });
    return;
  }
  throw new Error('应拒收');
});

const firstRule = '夜航纸飞机必须是青绿色 #009988，右上恰好三颗星点，透明背景，无文字。';
const history = Array.from({ length: 8 }, (_, i) => [
  { role: 'user', content: i ? '设计讨论' + (i + 1) : firstRule },
  { role: 'assistant', content: '收到第' + (i + 1) + '轮' },
]).flat();
const memory = { through: 0, pins: [] };
const one = { ...plan, count: 1 };
const reviewOne = { ...verify, count: 1 };
const later = '现在按我第一条的全部要求，画一枚夜航纸飞机图标。';

it.each([3, 4])('QA07-12 三轮前明确要求原样进入出图，模型引用 %i 轮也必须独立复核', async historyTurns => {
  const r = await run([{ ...one, historyTurns }, reviewOne, icons], { prompt: later, messages: history.slice(0, 6), memory });
  expect(r.last.messageMetadata.mode).toBe('generate');
  expect(r.requests.map(m => m.task)).toEqual(['chat', 'verify', 'generate']);
  expect(JSON.stringify(r.requests[1])).not.toContain(firstRule);
  expect(r.requests[2].messages[0].content).toContain(firstRule);
  expect(r.steps.at(-1)).toMatchObject({ modelCalls: 3, generationCalls: 1, requested: 1 });
});

it('增量总结分离用户原话和摘要，保留最新原文，首答、重判、复核及出图五次可追溯', async () => {
  const result = await run([{ summary: '纸飞机方向未定', keep: [2] }, mixed[0]!,
    { ...one, historyTurns: 8 }, reviewOne, icons], { prompt: later, messages: history, memory });
  expect(result.requests.map(m => m.task)).toEqual(['summary', 'chat', 'recheck', 'verify', 'generate']);
  expect(result.outputs).toHaveLength(5);
  expect(result.events.filter(e => e.type === 'usage' && e.usage.terminal).map(e =>
    [e.usage.call, e.usage.input, e.usage.cacheRead])).toEqual([1, 2, 3, 4, 5].map(n => [n, 123, 20]));
  const summary = result.requests[0].messages[0].content;
  expect(summary).toContain(firstRule);
  expect(summary).not.toContain(later);
  expect(summary).not.toContain('收到第5轮');
  const update = result.events.find(e => e.type === 'memory');
  expect(update.memory).toMatchObject({ through: 4, summary: '纸飞机方向未定', fallback: false,
    pins: [{ turn: 1, text: firstRule }, { turn: 2, text: '设计讨论2' }] });
  expect(update.drop).toBe(8);
  expect(result.requests[1].messages[0].content).toBe('设计讨论5');
  expect(result.requests[4].messages[0].content).toContain(firstRule);
  expect(result.steps.find(s => s.phase === 'summary')).toMatchObject({ task: 'summary', compression: 'summary',
    through: 4, inputTokens: 123, cacheRead: 20, cacheWrite: 3, noCache: 100, outputTokens: 456, cost: 0.002, currency: 'USD' });
  expect(result.steps.at(-1)).toMatchObject({ modelCalls: 5, generationCalls: 1 });
  expect(result.events.filter(e => e.type === 'usage').at(-1).usage).toMatchObject({
    call: 5, task: 'generate', input: 123, cacheRead: 20, cacheWrite: 3, noCache: 100, reserve: 10496, output: 456,
  });
  const follow = await run([{ action: 'reply', reply: '可以继续。' }], {
    messages: history.slice(update.drop), memory: update.memory,
  });
  expect(follow.requests.map(m => m.task)).toEqual(['chat']);
  const increment = await run([{ summary: '仍选纸飞机', keep: [5] }, { action: 'reply', reply: '收到' }], {
    messages: [...history.slice(update.drop), ...history.slice(update.drop)], memory: update.memory,
  });
  const original = JSON.parse(increment.requests[0].messages[0].content);
  expect(original.previous).toBe('纸飞机方向未定');
  expect(original.old.map((x: { turn: number }) => x.turn)).toEqual([5, 6, 7, 8]);
  expect(increment.events.find(e => e.type === 'memory').memory.pins[0].text).toBe(firstRule);
});

it.each(['不是 JSON', { summary: 'HIDDEN_KEY', keep: [2] }, one, { summary: '摘要', keep: [7] }])(
  '摘要异常不授权生成、不重复总结，保留早期要求和最新输入 %#', async wrong => {
    const r = await run([wrong, { action: 'reply', reply: '收到' }], { prompt: '仅讨论', messages: history, memory });
    expect(r.last.messageMetadata.mode).toBe('reply');
    expect(r.steps.at(-1)).toMatchObject({ generationCalls: 0, modelCalls: 2 });
    expect(r.steps.find(s => s.phase === 'summary')).toMatchObject({ compression: 'fallback', summaryFailure: 'format' });
    const fallback = r.events.find(e => e.type === 'memory').memory;
    expect(fallback).toMatchObject({ through: 4, fallback: true, limited: true });
    expect(fallback.pins.map((p: {text: string}) => p.text)).toContain(firstRule);
    expect(fallback.summary).toBeUndefined();
    expect(r.requests[1].messages.at(-1).content).toContain('仅讨论');
  });

it('画布压缩不包含当前版本和待确认图形，实际编辑请求单独带入，聊天不自动接受', async () => {
  const view = { version: 3, pending: true, description: '青色', preview: '待确认紫色' };
  const r = await run([{ summary: '旧版讨论', keep: [1] }, { action: 'reply', reply: '柔和亲切。' }],
    { messages: history, memory, view, svg: sun(4).svg, prompt: '仅聊粉色' }, 'edit-icon');
  expect(r.requests.map(m => m.task)).toEqual(['summary', 'edit']);
  expect(JSON.stringify(r.requests[0])).not.toContain('待确认紫色');
  expect(r.requests[1].messages.at(-1).content).toContain(JSON.stringify(view));
  expect(r.events.some(e => e.type === 'proposal')).toBe(false);
  expect(r.last.messageMetadata.mode).toBe('reply');
});

it('容量临界时提前压缩且每轮仅一次，未开 Debug 仍返回用量，不发送原始诊断', async () => {
  vi.stubEnv('RINOVA_AI_LIMITS', JSON.stringify({ 'anthropic:unit': { context: 15000 } }));
  const messages = history.slice(0, 10).map((row, i) => i === 1 ? { ...row, content: '长'.repeat(1800) } : row);
  const r = await run([{ summary: '纸飞机', keep: [1] }, { action: 'reply', reply: '继续' }],
    { messages, memory, debug: false, debugOutput: false });
  expect(r.requests).toEqual([]);
  expect(sent).toHaveLength(2);
  expect(r.events.filter(e => e.type === 'memory')).toHaveLength(1);
  const usage = r.events.filter(e => e.type === 'usage');
  expect(usage.at(-1).usage).toMatchObject({ capacity: 15000, task: 'chat', input: 123, output: 456 });
  expect(r.last.messageMetadata.mode).toBe('reply');
});

it.each(['finish', 'long', 'cancel'] as const)(
  'QA07-43 思考多久都不由平台中断，用户仍可随时停止 %s', async mode => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const metrics: import('@src/server/diagnostics.js').GenerationMetrics = {
      phase: 'prepare', frames: 0, accepted: 0, rejected: 0, requested: 1,
    };
    const delta = vi.fn();
    const summary = vi.fn();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const fetch = vi.fn(async (_: string, init: RequestInit) => new Response(new ReadableStream<Uint8Array>({
      start(c) {
        stream = c;
        init.signal!.addEventListener('abort', () => c.error(new Error('abort')), { once: true });
      },
    })));
    const pending = streamAiProvider({ provider: 'anthropic', task: 'generate', model: 'unit', baseUrl: 'https://example.invalid',
      systemPrompt: '', userPrompt: '夜航', signal: controller.signal, metrics }, vi.fn(), delta, fetch, summary);
    const checked = mode === 'cancel' ? expect(pending).rejects.toMatchObject({ name: 'AbortError' })
      : expect(pending).resolves.toBeUndefined();
    const send = (p: object) => stream.enqueue(new TextEncoder().encode(frame(p)));
    // long 每 20 分钟才有一次思考增量，合计超过 2 小时。
    for (let n = 0; n < (mode === 'long' ? 7 : 1); n++) {
      await vi.advanceTimersByTimeAsync(mode === 'long' ? 1_200_000 : 20000);
      send({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'PRIVATE_TRACE' } });
      await vi.advanceTimersByTimeAsync(0);
    }
    if (mode !== 'cancel') {
      await vi.advanceTimersByTimeAsync(15000);
      send({ type: 'content_block_delta', delta: { type: 'text_delta', text: '公开正文' } });
      send({ type: 'message_delta', delta: { stop_reason: 'end_turn' } });
      send({ type: 'message_stop' });
      stream.close();
    } else controller.abort();
    await checked;
    expect(fetch).toHaveBeenCalledOnce();
    expect(summary).not.toHaveBeenCalled();
    expect(JSON.stringify(metrics)).not.toContain('PRIVATE_TRACE');
    if (mode === 'cancel') return;
    expect(metrics.firstTextMs).toBe(mode === 'long' ? 8_415_000 : 35000);
    expect(metrics.limitSource).toBeUndefined();
    expect(delta).toHaveBeenCalledExactlyOnceWith('公开正文');
  });

it('摘要失败时原话保护也排除受保护字段，标记不完整', async () => {
  const messages = history.map((m, i) => i === 2 ? { ...m, content: 'HIDDEN_KEY' } : m);
  const r = await run(['坏摘要', { action: 'reply', reply: '收到' }], { messages, memory });
  const updated = r.events.find(e => e.type === 'memory').memory;
  expect(updated.limited).toBe(true);
  expect(updated.pins.map((p: {turn: number}) => p.turn)).toEqual([1, 3, 4]);
});

it('答数不二次压缩绑定历史，独立主题不携带早期摘要', async () => {
  const answer = await run([{ ...one, context: 'continue' }, reviewOne, icons], { answer: '一枚', boundTurns: 0,
    memory: { ...memory, through: 1, summary: '被替换的旧话题' } });
  expect(answer.requests.map(m => m.task)).toEqual(['chat', 'verify', 'generate']);
  expect(JSON.stringify(sent)).not.toContain('被替换的旧话题');
});

const respond = { action: 'respond' };
it.each(['chat', 'edit-icon', 'edit-region'])('QA07-08 %s 分离判断和正文，跨片属性引号、换行与多轮历史完整交付', async path => {
  const messages = [
    { role: 'user', content: '聊聊配色建议' },
    { role: 'assistant', content: '**品牌色**\n可以用 fill="none"。' },
    { role: 'user', content: '再说说单色' },
    { role: 'assistant', content: '单色可以跟随主题。' },
  ];
  const body = '配色建议'.repeat(18) + '\n\nfill="currentColor"\n\n尾随正文\n```json\n{"color":"#009988"}\n```';
  const r = await run([respond, body], { prompt: '业界有哪些方案》', messages,
    ...(path !== 'chat' ? { svg: sun(4).svg } : {}),
    ...(path === 'edit-region' ? { selection: { x: 1, y: 1, width: 12, height: 12 } } : {}) }, path);
  expect(r.requests.map(q => q.task)).toEqual([path === 'chat' ? 'chat' : 'edit', 'reply']);
  expect(sent[0]!.system).toContain('{"action":"respond"}');
  expect(sent[0]!.system).not.toContain('{"action":"reply"');
  expect(sent[1]!.system).toContain('RINOVA_REPLY_V1');
  expect(sent[1]!.messages).toEqual(sent[0]!.messages);
  expect(sent[1]!.messages.slice(0, -1)).toEqual(messages);
  expect(r.outputs[1].chunks.join('')).toBe(body);
  expect(r.outputs[1].input).toEqual({ kind: 'text', start: 0, end: body.length });
  expect(r.steps.find(s => s.phase === 'decision')).toMatchObject({ action: 'respond', encoding: 'json' });
  expect(r.steps.at(-1)).toMatchObject({ task: 'reply', encoding: 'text', modelCalls: 2, generationCalls: 0 });
  const deltas = r.frames.filter(f => f.type === 'text-delta');
  expect(deltas.length).toBeGreaterThan(1);
  expect(deltas.map(f => f.delta).join('')).toBe(body);
  expect(r.last.messageMetadata.mode).toBe('reply');
  expect(r.response.body).not.toContain('RINOVA_REPLY_V1');
});

it.each(['{"action":"respond","count":2}', '{"action":"respond","action":"edit"}',
  '{"action":"respond"}\n后续内容'])('QA07-08 不完整或混合的路由不发第二次请求 %#', async raw => {
  const r = await run([raw]);
  expect(r.last.errorText).toBe('format');
  expect(r.outputs).toHaveLength(1);
  expect(sent).toHaveLength(1);
});

it.each([JSON.stringify(plan), '```json\n{"action":"edit","svg":"test"}\n```', '配色说明\n<think>敏感内容</think>',
  'RINOVA_REPLY_V1'])('QA07-08 正文不能执行动作或暴露保护内容 %#', async text => {
  const r = await run([respond, text]);
  expect(r.last.errorText).toBe('safety');
  expect(r.steps.at(-1)).toMatchObject({ issue: 'unsafe_text', task: 'reply', generationCalls: 0 });
  expect(r.frames.some(f => f.type === 'text-delta')).toBe(false);
  expect(r.events.some(e => ['candidate', 'proposal', 'decision'].includes(e.type))).toBe(false);
  expect(sent).toHaveLength(2);
});

it.each(['chat', 'edit-icon'])('%s 正文里的图形、网页标签、动作示例和请求头只作文字，实时显示到结束且不产生图形', async path => {
  const body = '用户问到的写法如下，下面三段都只是示例，不会改动画布，也不会开始生成。\n\n```svg\n' + sun(4).svg +
    '\n```\n\n```json\n' + JSON.stringify(plan) + '\n```\n\n```html\n<script>alert(1)</script>\n<a href="https://example.com">链接</a>\n```\n\n' +
    'Cookie: theme=dark。文件名可以用 desk-lamp。最后按实际尺寸检查一次。'.repeat(2);
  const r = await run([respond, body], { prompt: '给我看看这些写法', ...(path === 'chat' ? {} : { svg: sun(4).svg }) }, path);
  expect(r.last.messageMetadata.mode).toBe('reply');
  const deltas = r.frames.filter(f => f.type === 'text-delta').map(f => f.delta);
  expect(deltas.join('')).toBe(body);
  // 结束后只补出暂留的尾部，说明示例之后没有停住。
  expect(deltas.at(-1).length).toBeLessThan(40);
  expect(r.steps.at(-1)).toMatchObject({ task: 'reply', modelCalls: 2, generationCalls: 0, accepted: 0 });
  expect(r.steps.at(-1).issue).toBeUndefined();
  expect(r.events.some(e => ['candidate', 'proposal', 'decision'].includes(e.type))).toBe(false);
  expect(sent).toHaveLength(2);
});

it('判断和正文都以思考块开头时正常对话，思考内容不外传', async () => {
  const r = await run(['<think>先判断意图</think>\n' + JSON.stringify(respond), '<think>先判断意图</think>\n\n留白能让图形更清楚。']);
  expect(r.last.messageMetadata.mode).toBe('reply');
  expect(r.frames.filter(f => f.type === 'text-delta').map(f => f.delta).join('')).toBe('留白能让图形更清楚。');
  expect(r.response.body).not.toMatch(/先判断意图|think>/);
  const thinking = await run([respond, '<think>只想没说']);
  expect(thinking.last.errorText).toBe('empty_output');
  expect(thinking.response.body).not.toContain('只想没说');
});

it('正文正常结束但没有内容时报告为空，不误报成安全拒绝', async () => {
  const r = await run([respond, ' \n ']);
  expect(r.last.errorText).toBe('empty_output');
  expect(r.steps.at(-1)).toMatchObject({ issue: 'empty', field: 'reply', task: 'reply', generationCalls: 0 });
});

it('QA07-08 正文耗尽输出预算保留判断，禁止重复请求', async () => {
  const r = await run([respond, 'limit-without-text']);
  expect(r.last.errorText).toBe('output_limit');
  expect(r.steps.at(-1)).toMatchObject({ task: 'reply', modelCalls: 2, generationCalls: 0 });
  expect(r.outputs[0].chunks.join('')).toBe(JSON.stringify(respond));
});

const consultation = '用 Markdown 分十点介绍图标配色，约四百字。';
const previousDiscussion = [
  { role: 'user', content: '聊聊配色建议' }, { role: 'assistant', content: '可以先从品牌色开始。' },
  { role: 'user', content: '业界有哪些方案》' }, { role: 'assistant', content: '先看语义色。' },
  { role: 'user', content: '业界有哪些方案？' }, { role: 'assistant', content: '中性色与主题色。' },
  { role: 'user', content: '只解释代码，分两行写出 fill="currentColor" 和 JSON {"color":"blue"}，不要图标。' },
  { role: 'assistant', content: 'fill="currentColor"\n{"color":"blue"}' },
  { role: 'user', content: consultation }, { role: 'assistant', content: '无法直接交付其他作品。' },
];
const unsupported = { action: 'unsupported' };
it.each(['chat', 'edit-icon'])('QA07-13 %s 仅复核最新咨询，保留首次误判，恢复只发正文', async path => {
  const r = await run([unsupported, respond, '## 图标配色\n1. 注意对比度。'], {
    messages: path === 'chat' ? previousDiscussion.slice(0, -2) : previousDiscussion,
    prompt: consultation, ...(path === 'chat' ? {} : { svg: sun(4).svg }),
  }, path);
  expect(r.requests.map(x => x.task)).toEqual([path === 'chat' ? 'chat' : 'edit', 'scope', 'reply']);
  expect(r.requests[1].messages).toEqual([{ role: 'user', content: JSON.stringify({ latestUserMessage: consultation }) }]);
  expect(r.requests[2].messages).toEqual(r.requests[0].messages);
  expect(r.outputs.map(x => x.chunks.join(''))).toEqual([JSON.stringify(unsupported), JSON.stringify(respond), '## 图标配色\n1. 注意对比度。']);
  expect(r.steps.filter(s => s.phase === 'decision').map(s => s.action)).toEqual(['unsupported', 'respond', 'reply']);
  expect(r.last.messageMetadata.mode).toBe('reply');
  expect(r.events.some(e => ['candidate', 'proposal', 'decision'].includes(e.type))).toBe(false);
  expect(r.response.body).not.toContain('RINOVA_SCOPE_V1');
});

it.each([plan, { action: 'edit', svg: sun(3).svg }, { action: 'respond', count: 1 },
  { action: 'reply', reply: '不应显示的长段回复'.repeat(12) }, '错误格式'])(
  'QA07-13 能力复核不能执行、泄露正文或再次重试 %#', async wrong => {
    const r = await run([unsupported, wrong], { prompt: consultation, messages: previousDiscussion });
    expect(r.last.errorText).toBe('format');
    expect(r.frames.some(f => f.type === 'text-delta')).toBe(false);
    expect(r.steps.at(-1)).toMatchObject({ task: 'scope', modelCalls: 2, generationCalls: 0 });
  });

it('QA07-13 直接允许不复核，复核确认拒绝不发正文，恢复后仍拒绝嵌入动作对象', async () => {
  const input = { messages: previousDiscussion, prompt: consultation };
  const ok = await run([respond, '配色说明。'], input);
  expect(ok.requests.map(q => q.task)).toEqual(['chat', 'reply']);
  const denied = await run([unsupported, unsupported], { ...input, prompt: '交付一部视频。' });
  expect(denied.requests.map(q => q.task)).toEqual(['chat', 'scope']);
  expect(denied.last.messageMetadata.mode).toBe('reply');
  const unsafe = await run([unsupported, respond, JSON.stringify(plan)], input);
  expect(unsafe.last.errorText).toBe('safety');
  expect(unsafe.steps.at(-1)).toMatchObject({ task: 'reply', issue: 'unsafe_text', evidence: 'embedded', generationCalls: 0 });
});

it('普通文章只在首次判断时只读交付，不替代复核、重判、候选或摘要', async () => {
  const article = '业界有不同配色方案。\n可以先选主题色。';
  for (const outputs of [[mixed[0]!, article], [plan, article], [plan, verify, article]]) {
    const r = await run(outputs);
    expect(r.last.type).toBe('error');
    expect(r.frames.some(f => f.type === 'text-delta')).toBe(false);
    expect(r.steps.at(-1).recovery).toBeUndefined();
    expect(r.events.some(e => e.type === 'candidate')).toBe(false);
  }
  const summary = await run([article, respond, '正常回答。'], { messages: history, memory });
  expect(summary.steps.find(s => s.phase === 'summary')).toMatchObject({ compression: 'fallback', issue: 'not_object' });
  expect(summary.steps.at(-1).recovery).toBeUndefined();
});

const changeTopic = {
  prompt: '生成三种配色的太阳图标。', answer: '生成五枚星星图标',
  messages: [{ role: 'user', content: '旧参考' }, { role: 'assistant', content: '太阳建议' }],
  memory: { through: 1, pins: [], summary: '旧摘要' },
};

it('QA07-09 超限不覆盖换题，缺失标记单独复核，保留原始判断和数量错误', async () => {
  const r = await run([{ ...plan, count: 5, historyTurns: 0 }, { context: 'new' }], changeTopic);
  expect(r.requests.map(m => m.task)).toEqual(['chat', 'topic']);
  expect(r.requests[1].messages).toEqual([{ role: 'user', content: JSON.stringify({
    pendingRequest: changeTopic.prompt, latestUserMessage: changeTopic.answer,
  }) }]);
  expect(r.events.find(e => e.type === 'decision').decision).toMatchObject({ kind: 'count', context: 'new', historyTurns: 0 });
  expect(r.steps.at(-1)).toMatchObject({ issue: 'count_range', topic: 'new', topicReview: 'missing', modelCalls: 2, generationCalls: 0 });
  expect(r.outputs).toHaveLength(2);
});

it.each([
  [{ ...plan, count: 5, context: 'new' }],
  [{ ...plan, currentUserConfirmed: false, context: 'new' }],
  [{ action: 'ask_count', quantity: 'ambiguous', context: 'new' }],
  [{ ...plan, context: 'new' }, { ...verify, count: 3 }],
])('QA07-09 追问所有分支统一保留新主题 %#', async (...outputs) => {
  const r = await run(outputs, changeTopic);
  expect(r.events.find(e => e.type === 'decision').decision).toMatchObject({ kind: 'count', context: 'new', historyTurns: 0 });
  expect(r.steps.at(-1)).toMatchObject({ modelCalls: outputs.length, generationCalls: 0 });
});

it('QA07-09 仅改数字不从引用轮数推断换题，复核不明确或越权不发按钮和候选', async () => {
  const only = await run([{ ...plan, count: 5, context: 'continue', historyTurns: 0 }, { context: 'continue' }],
    { ...changeTopic, answer: '只改为五枚' });
  expect(only.events.find(e => e.type === 'decision').decision.context).toBe('continue');
  for (const context of ['unclear', 'invalid']) {
    const r = await run([{ ...plan, historyTurns: 0, context: 'continue' },
      context === 'invalid' ? { context: 'new', ...plan } : { context }], { ...changeTopic, answer: '改成两枚' });
    expect(r.requests.map(m => m.task)).toEqual(['chat', 'topic']);
    expect(r.events.some(e => e.type === 'decision')).toBe(false);
    expect(r.last.errorText).toBe(context === 'invalid' ? 'format' : undefined);
  }
});

it('QA07-09 文字换题直接出图只绑定新题，重判加主题复核最多五次', async () => {
  const input = { ...changeTopic, answer: '改画两枚星星' };
  const r = await run([mixed[0]!, plan, { context: 'new' }, verify, icons], input);
  expect(r.requests.map(m => m.task)).toEqual(['chat', 'recheck', 'topic', 'verify', 'generate']);
  expect(r.steps.at(-1)).toMatchObject({ modelCalls: 5, generationCalls: 1, topic: 'new', firstIssue: 'schema' });
  expect(r.events).toContainEqual({ type: 'started', target: 2, context: 'new', historyTurns: 0 });
  const actual = JSON.stringify(sent[4]!.messages);
  expect(actual).toContain(input.answer);
  expect(actual).not.toMatch(/太阳|旧参考|旧摘要/);
});

it('QA07-09 追加设计要求保留原题，合并超长时请用户重述，不截断设计或授权生成', async () => {
  const action = { action: 'ask_count', quantity: 'dimensions', context: 'continue' };
  const r = await run([action, { context: 'refine' }], { ...changeTopic, answer: '改成 24px' });
  expect(r.steps.at(-1)).toMatchObject({ topicReview: 'conflict', topic: 'refine', generationCalls: 0 });
  expect(r.events.find(e => e.type === 'decision').decision.context).toBe('refine');
  const long = await run([{ ...action, context: 'refine' }], { prompt: '甲'.repeat(398), answer: '乙丙' });
  expect(long.events.some(e => e.type === 'decision')).toBe(false);
  expect(long.steps.at(-1)).toMatchObject({ modelCalls: 1, generationCalls: 0 });
});
