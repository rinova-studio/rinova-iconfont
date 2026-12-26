import Fastify from 'fastify';
import { afterAll, beforeAll, afterEach, expect, it, vi } from 'vitest';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { AppError, errorBody } from '@src/server/errors.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { streamAiProvider } from '@src/server/modules/ai/provider.js';
import { planBudget } from '@src/server/modules/ai/budget.js';
import { checkEvidence, validateAndRepairAiSvg } from '@src/server/modules/ai/validator.js';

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
  const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: async (_, init) => {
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
      frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 123, output_tokens: 456 } }) +
      frame({ type: 'message_stop' }));
  } });
  service.updateAdminConfig({ provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'HIDDEN_KEY', baseUrl: 'https://example.invalid' });
  await service.testAdminConfig();
  service.toggleAdminConfig({ enabled: true });
  app.setErrorHandler((error, _, reply) => error instanceof AppError
    ? reply.status(error.statusCode).send(errorBody(error.code, error.message, error.details)) : reply.send(error));
  app.register(aiRoutes, { aiService: service });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await app.close(); sqlite.close(); });

async function run(outputs: (object | string)[], extra: object = {}, path = 'chat') {
  script = [...outputs];
  sent.length = 0;
  const response = await app.inject({ method: 'POST', url: '/api/ai/' + path, headers: { accept: 'text/event-stream' },
    payload: { prompt: task, debug: true, debugOutput: true, reasoningEffort: 'high', ...extra } });
  expect(response.body).not.toMatch(/HIDDEN_KEY|PRIVATE_TRACE|RINOVA_(ACTION|VERIFY|RECHECK)_V1|example.invalid/);
  const frames = response.statusCode === 200 ? response.body.trim().split('\n\n').slice(0, -1).map(s => JSON.parse(s.slice(6))) : [];
  const events = frames.filter(p => p.data).map(p => p.data);
  const data = (key: string) => events.filter(e => e.type === 'debug-' + key).map(e => e[key]);
  return { response, frames, events, last: frames.at(-1), requests: data('request'), outputs: data('output'),
    checks: data('check'), steps: events.filter(e => e.type === 'debug').map(e => e.step) };
}
const old = { name: '星星', svg: sun(9).svg };
const mixed = [{ ...plan, candidates: [old, old] }, JSON.stringify(plan) + '\n\n已生成星星 <svg/>'];

it.each(mixed.map(value => [value]))('QA07-08 首次异常单列，重判和复核后只接收独立候选 %#', async value => {
  const r = await run([value!, plan, verify, icons], { answer: '两枚。' });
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
  expect(r.requests[3].budget).toBe(16384);
});

it('重判再次混入输出即终止，相反结论不执行，不沿用原判的数量', async () => {
  const fail = await run(mixed, { answer: '两枚' });
  expect(fail.last.errorText).toBe('format');
  expect(fail.steps.at(-1)).toMatchObject({ modelCalls: 2, generationCalls: 0, requested: 0 });
  expect(fail.checks).toEqual([]);
  const ask = await run([mixed[1]!, { action: 'ask_count', context: 'new' }], { answer: task });
  expect(ask.events.find(e => e.type === 'decision').decision).toMatchObject({ kind: 'count', context: 'new' });
  expect(ask.steps.at(-1).generationCalls).toBe(0);
  const conflict = await run([mixed[0]!, plan, { ...verify, count: 3 }], { answer: '两枚' });
  expect(conflict.steps.at(-1)).toMatchObject({ issue: 'count_disagreement', generationCalls: 0 });
});

it('QA07-09 只含 action 和 quantity 的换题仍指向最新要求，并显示实际渠道合并后的上下文', async () => {
  const r = await run([{ action: 'ask_count', quantity: 'dimensions' }], { prompt: '生成五枚星星图标', answer: task,
    messages: [{ role: 'user', content: '旧一' }, { role: 'user', content: '旧二' }] });
  expect(r.events.find(e => e.type === 'decision').decision.context).toBe('latest');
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
  const r = await run([plan, verify, 'limit-without-text'], {
    prompt: '请画两架飞机同框的图标', answer: '两枚图标，每枚各三架飞机。',
  });
  expect(r.last.errorText).toBe('output_limit');
  expect(r.requests).toHaveLength(3);
  expect(r.steps.at(-1)).toMatchObject({ task: 'generate', limitSource: 'finish', stop: 'max_tokens',
    requested: 2, generationCalls: 1, accepted: 0, rejected: 0, budget: 16384, outputTokens: 12544, inputTokens: 279 });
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

it('QA07-10 共享高推理增加可用余量，已声明上限和分离额度优先', () => {
  const req = { provider: 'anthropic' as const, task: 'generate' as const, model: 'unit', baseUrl: '', systemPrompt: '', userPrompt: '两枚各三架',
    generationCount: 2, reasoningEffort: 'high' as const };
  const plan = (entry: object) => planBudget(req, JSON.stringify({ 'anthropic:unit': entry }));
  expect(plan({}).maxOutputTokens).toBe(16384);
  expect(plan({ output: 12999 }).maxOutputTokens).toBe(12999);
  expect(plan({ shared: false }).maxOutputTokens).toBe(4352);
  expect(plan({ output: 8192 }).failure).toBe('output_limit');
});

it('没有任何公开正文时 25 秒停止，不把本地等待上限当作渠道截断', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const fetch = vi.fn(async (_: string, init: RequestInit) => new Promise<Response>((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
  }));
  const pending = streamAiProvider({ provider: 'anthropic', task: 'generate', model: 'unit', baseUrl: 'https://example.invalid',
    systemPrompt: '', userPrompt: '两枚各三架', signal: controller.signal }, vi.fn(), vi.fn(), fetch);
  const checked = expect(pending).rejects.toMatchObject({ reason: 'first_text_timeout' });
  await vi.advanceTimersByTimeAsync(25001);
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
