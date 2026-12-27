import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  baseTune, createUlid, flipTune, rotateTune, type AiCommitResponse, type AiConversationDetail, type AiConversationIcon, type AiConversationMessage,
  type AiConversationSummary, type AiConversationSync, type AiTuneResponse, type AuthUser, type IconTune,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { createOrm, openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { createConversationsService } from '@src/server/modules/ai/conversations.js';
import { nextIconCode } from '@src/server/modules/ai/icon-code.js';
import { createAiService, type AiService } from '@src/server/modules/ai/service.js';
import { createTurnRunner } from '@src/server/modules/ai/turns.js';
import { createIconsService } from '@src/server/modules/icons/service.js';
import type { AiFetchFn } from '@src/server/modules/ai/provider.js';
import type { GenerationMetrics } from '@src/server/diagnostics.js';
import { withChatCheck } from './chat-check.js';

type Reply = string | object | ((signal: AbortSignal) => Promise<never> | void);
type Sent = { system: string; messages: { role: string; content: string }[] };
let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let owner: string;
let member: string;
let projectId: string;
let conversationId: string;
let script: (Reply | Reply[])[] = [];
const sent: Sent[] = [];

const frame = (data: object) => 'data: ' + JSON.stringify(data) + '\n\n';
const delta = (value: string | object) => frame({ type: 'content_block_delta',
  delta: { type: 'text_delta', text: typeof value === 'string' ? value : JSON.stringify(value) } });
const ending = frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) + frame({ type: 'message_stop' });
// 每次模型请求取脚本中的下一项。数组按顺序分段发送，函数用来模拟停住或断开。
const fetchFn: AiFetchFn = withChatCheck(async (_, init) => {
  const body = JSON.parse(String(init.body));
  if (!body.stream) return Response.json({ content: [{ type: 'text', text: JSON.stringify(shape(3)) }] });
  sent.push(body);
  const next = script.shift();
  if (next === undefined) throw new Error('多发了模型请求：' + body.system.slice(0, 40));
  const parts = Array.isArray(next) ? next : [next];
  const encoder = new TextEncoder();
  let at = 0;
  return new Response(new ReadableStream({
    async pull(controller) {
      const part = parts[at++];
      if (part === undefined) {
        controller.enqueue(encoder.encode(ending));
        return controller.close();
      }
      if (typeof part === 'function') return void await part(init.signal!);
      controller.enqueue(encoder.encode(typeof part === 'object' && 'thinking' in part
        ? frame({ type: 'content_block_delta', delta: { type: 'thinking_delta', ...part } }) : delta(part)));
    },
  }));
});

const svg = (r: number, color = 'currentColor') => `<svg viewBox='0 0 24 24'><circle cx='12' cy='12' r='${r}' fill='${color}'/></svg>`;
const shape = (r: number, name = '首页', feature?: string) => ({ name, slug: 'home-' + r * 10, feature, svg: svg(r) });
const icons = (...items: ReturnType<typeof shape>[]) => ({ candidates: items });
const respond = { action: 'respond' };
const plan = (count: number, extra: object = {}) =>
  ({ action: 'generate', quantity: 'explicit_candidates', currentUserConfirmed: true, count, ...extra });
const verify = (count: number | null, extra: object = {}) =>
  ({ quantity: count === null ? 'unspecified' : 'explicit_candidates', currentUserConfirmed: count !== null, count, selfContained: true, ...extra });
// 停在原处不再发送，中断后像真实连接一样断开。
const hang = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const latest = (index = -1) => sent.at(index)!.messages.at(-1)!.content;

const url = (rest = '') => `/api/projects/${projectId}/ai-conversations${rest}`;
async function call<T = unknown>(method: 'GET' | 'POST' | 'DELETE' | 'PATCH', target: string, payload?: object, cookie = owner) {
  const response = await app.inject({ method, url: target, headers: { cookie }, payload });
  return { status: response.statusCode, body: (response.body ? response.json() : undefined) as T & { error?: { code: string; message: string } } };
}
async function send(input: string | object, replies: (Reply | Reply[])[] = [], pathname = 'chat', cookie = owner) {
  script = [...replies];
  sent.length = 0;
  const response = await app.inject({ method: 'POST', url: '/api/ai/' + pathname, headers: { cookie },
    payload: { projectId, conversationId, ...(typeof input === 'string' ? { prompt: input } : input) } });
  if (!String(response.headers['content-type']).includes('event-stream')) {
    return { status: response.statusCode, error: response.json().error as { code: string; message: string }, frames: [], syncs: [] as AiConversationSync[], last: undefined };
  }
  const frames = response.body.trim().split('\n\n').filter(row => row !== 'data: [DONE]').map(row => JSON.parse(row.slice(6)));
  expect(script).toHaveLength(0);
  return { status: 200, error: undefined, frames, last: frames.at(-1),
    syncs: frames.filter(row => row.data?.type === 'sync').map(row => row.data as AiConversationSync) };
}
async function detail(id = conversationId, cookie = owner) {
  const { status, body } = await call<AiConversationDetail>('GET', url('/' + id), undefined, cookie);
  expect(status).toBe(200);
  return { ...body, reply: body.messages.filter(m => m.role === 'assistant').at(-1)!,
    icon: (code: string) => body.icons.find(icon => icon.code === code)! };
}
const textOf = (message: AiConversationMessage) => (message.blocks ?? []).flatMap(block => block.type === 'text' ? [block.text] : []).join('|');

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-conversation-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false, aiFetchFn: fetchFn });
  await app.ready();
  const cookieOf = (header: unknown) => String(Array.isArray(header) ? header[0] : header).split(';')[0]!;
  const setup = await app.inject({ method: 'POST', url: '/api/auth/setup', payload: { username: 'admin', displayName: '管理员', password: 'secret123' } });
  owner = cookieOf(setup.headers['set-cookie']);
  const { body: created } = await call<{ temporaryPassword: string }>('POST', '/api/admin/users', { username: 'member1', displayName: '成员一' });
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'member1', password: created.temporaryPassword } });
  const first = cookieOf(login.headers['set-cookie']);
  const changed = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie: first },
    payload: { currentPassword: created.temporaryPassword, newPassword: 'member-secret-1' } });
  member = changed.headers['set-cookie'] ? cookieOf(changed.headers['set-cookie']) : first;
  await app.inject({ method: 'PUT', url: '/api/admin/ai-config', headers: { cookie: owner },
    payload: { provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'HIDDEN_KEY', baseUrl: 'https://example.invalid' } });
  await call('POST', '/api/admin/ai-config/test', {});
  await call('POST', '/api/admin/ai-config/toggle', { enabled: true });
  await call('POST', '/api/admin/ai-config/debug', { enabled: true });
});
beforeEach(async () => {
  const { body } = await call<{ project: { id: string } }>('POST', '/api/projects', { name: '项目 ' + createUlid().slice(-6) });
  projectId = body.project.id;
  conversationId = createUlid();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await app.close(); sqlite.close(); rmSync(dataDir, { recursive: true, force: true }); });

describe('图标编号', () => {
  it('批次用字母递增，衍生、精修和手调各自编号，过深时另起批次', () => {
    expect(nextIconCode([], 'original')).toBe('A1');
    expect(nextIconCode(['A1', 'A2', 'A1-1'], 'original', { batch: 'A' })).toBe('A3');
    expect(nextIconCode(['A1', 'Z9'], 'original')).toBe('AA1');
    expect(nextIconCode(['AZ1'], 'original')).toBe('BA1');
    const codes = ['A1', 'A1-1', 'A1-2', 'A1-1-1', 'A1-R1', 'A1-T3'];
    expect(nextIconCode(codes, 'derived', { parent: 'A1' })).toBe('A1-3');
    expect(nextIconCode(codes, 'refined', { parent: 'A1' })).toBe('A1-R2');
    expect(nextIconCode(codes, 'tuned', { parent: 'A1' })).toBe('A1-T4');
    const deep = 'A1' + '-10'.repeat(12);
    expect(nextIconCode([...codes, deep], 'derived', { parent: deep })).toBe('A1' + '-10'.repeat(12) + '-1');
    expect(nextIconCode([...codes, deep + '-1'], 'derived', { parent: deep + '-1' })).toBe('B1');
  });
});

describe('连续对话', () => {
  it('思考原文随回复保存，之后的请求不带给模型', async () => {
    await send('怎么配色', [[{ thinking: '先看品牌色' }, respond], [{ thinking: '再看 HIDDEN_KEY 和对比度' }, '先定主色。']]);
    const { reply } = await detail();
    expect(reply.blocks).toMatchObject([
      { type: 'process', process: { title: '理解要求', state: 'done', text: '先看品牌色' } },
      { type: 'process', process: { title: '组织回答', state: 'done', text: '再看 *** 和对比度' } },
      { type: 'text', text: '先定主色。' },
    ]);
    await send('再具体一点', [respond, '好']);
    expect(JSON.stringify(sent)).toContain('先定主色');
    expect(JSON.stringify(sent)).not.toMatch(/先看品牌色|对比度/);
  });

  it('首条消息才建立对话，逐枚落库，换题和从旧图衍生都留在同一段对话', async () => {
    expect((await call<{ conversations: AiConversationSummary[] }>('GET', url())).body.conversations).toEqual([]);
    const first = await send('画 2 个首页图标。要简洁', [plan(2), verify(2), icons(shape(3), shape(4, '首页', '圆角屋顶'))]);
    expect(first.last).toMatchObject({ type: 'finish' });
    // 过程中每落库一枚就同步一次，进行中的消息不重复发送正文。
    expect(first.syncs[0]).toMatchObject({ conversation: { title: '画 2 个首页图标', running: true, iconCount: 0 } });
    expect(first.syncs[0]!.messages!.map(m => [m.role, m.status])).toEqual([['user', 'done'], ['assistant', 'running']]);
    expect(first.syncs.flatMap(row => row.icons ?? []).map(icon => icon.code)).toEqual(['A1', 'A2']);
    expect(first.frames.every(row => row.data?.type !== 'candidate' && row.data?.type !== 'memory')).toBe(true);
    expect(first.frames.filter(row => row.data?.type === 'sync').every(row => row.transient)).toBe(true);
    // 最后一次同步已经结束处理，界面不必再读一遍就能继续发送。
    expect(first.syncs.at(-1)).toMatchObject({ conversation: { running: false, iconCount: 2 }, messages: [{ status: 'done' }] });
    const before = await detail();
    expect(before.conversation).toMatchObject({ iconCount: 2, running: false });
    expect(before.reply).toMatchObject({ turn: 1, status: 'done', target: 2 });
    expect(JSON.stringify(before)).not.toMatch(/HIDDEN_KEY|RINOVA_|"request"/);

    // 基于正在看的图再出 2 个。
    const focus = before.icon('A2').id;
    await send({ prompt: '基于这张再出 2 个不同方案', focusIconId: focus },
      [plan(2, { source: 'A2' }), verify(2, { selfContained: false }), icons(shape(5, '首页', '加了门'), shape(6, '首页', '加了烟囱'))]);
    expect(latest(0)).toContain('"viewing":"A2"');
    expect(latest(2)).toContain('来源图标 #A2 首页');
    expect(latest(2)).toContain('r="4"');
    expect(sent[2]!.system).toContain('保持一致');

    // 闲聊只回复文字，紧接着画无关的新图，不受当前关注影响。
    await send({ prompt: '这个适合小尺寸吗', focusIconId: focus }, [respond, '适合，16px 也清楚。']);
    expect(latest(1)).toContain('相关图标的 SVG');
    expect(latest(1)).toContain('#A2 首页');
    expect((await detail()).reply).toMatchObject({ status: 'done', blocks: expect.any(Array) });
    expect((await detail()).reply.target).toBeUndefined();
    await send({ prompt: '另画 1 个设置图标', focusIconId: focus }, [plan(1, { source: 'none' }), verify(1), icons(shape(7, '设置'))]);
    expect(latest(2)).not.toContain('来源图标');

    // 再引用最早的原图。
    const [a1] = before.icons;
    const refined = await send(`把 @首页#A1 优化一下，出 2 版`, [plan(2, { source: 'A1' }), verify(2), icons(shape(8), shape(9))]);
    expect(latest(0)).toContain('"referenced":["A1"]');
    expect(refined.syncs[0]!.icons).toEqual([expect.objectContaining({ code: 'A1', locked: true })]);
    const after = await detail();
    expect(after.icons.map(icon => [icon.code, icon.kind, after.icons.find(item => item.id === icon.parentId)?.code])).toEqual([
      ['A1', 'original', undefined], ['A2', 'original', undefined], ['A2-1', 'derived', 'A2'], ['A2-2', 'derived', 'A2'],
      ['B1', 'original', undefined], ['A1-1', 'derived', 'A1'], ['A1-2', 'derived', 'A1'],
    ]);
    expect(after.icon('A1').svg).toBe(a1!.svg);
    expect(after.messages.map(m => m.turn)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    expect(after.messages.at(-2)!.refs).toEqual([{ code: 'A1', name: '首页', iconId: a1!.id }]);
    const icons2 = await call<{ total: number }>('GET', `/api/projects/${projectId}/icons`);
    expect(icons2.body.total).toBe(0);
  });

  it('开头选的风格和参考图标在第一次出图前一直有效', async () => {
    const imported = await call<{ icon: { id: string } }>('POST', `/api/projects/${projectId}/imports/commit`, { svg: svg(2), displayName: '旧图', slug: 'old' });
    const referenceIconId = imported.body.icon.id;
    await send({ prompt: '16px 图标线条多粗比较稳？', style: '圆角柔和', referenceIconId }, [respond, '1.75px。']);
    expect((await detail()).messages[0]).toMatchObject({ style: '圆角柔和', reference: { id: referenceIconId, name: '旧图' } });
    await send('画 1 个首页', [plan(1), verify(1), icons(shape(3))]);
    expect(latest(2)).toContain('风格偏好（仅在生成图标时参考）：圆角柔和');
    expect(latest(2)).toContain('风格参考图标');
    await send('再画 1 个设置', [plan(1, { source: 'none' }), verify(1), icons(shape(4, '设置'))]);
    expect(latest(2)).not.toContain('风格参考图标');
    const bad = await send({ prompt: '画 1 个', referenceIconId: 'gone' });
    expect(bad).toMatchObject({ status: 400, error: { code: 'AI_INVALID_REQUEST' } });
    expect((await detail()).messages).toHaveLength(6);
  });

  it('早期对话整理后仍能按编号找回最早的图，且不丢历史', async () => {
    await send('画 1 个首页', [plan(1), verify(1), icons(shape(3, '首页', '尖顶'))]);
    for (let i = 0; i < 7; i++) await send('闲聊 ' + i, [respond, '回答 ' + i]);
    const { syncs } = await send('第 9 句', [{ summary: '讨论过首页图标', keep: [] }, respond, '好']);
    const memory = syncs.find(row => row.memory)!.memory!;
    expect(memory).toMatchObject({ through: 4, summary: '讨论过首页图标' });
    expect((await detail()).memory).toEqual(memory);
    expect(sent[1]!.messages.map(m => m.content).join()).not.toContain('闲聊 2');
    await send('在 @首页#A1 上加一个圆点，出 1 个', [plan(1, { source: 'A1' }), verify(1), icons(shape(5))]);
    expect(latest(2)).toContain('来源图标 #A1 首页');
    const after = await detail();
    expect(after.icon('A1-1').parentId).toBe(after.icon('A1').id);
    expect(after.messages).toHaveLength(20);
    // 下一轮只带没有整理过的几轮。
    expect(sent[0]!.messages.length).toBeLessThan(20);
  });
});

describe('提问与澄清', () => {
  it('没给数量时先问，点选后按原要求直接出图，过期的提问不能再答', async () => {
    await send('画个首页图标', [{ action: 'ask_count', quantity: 'unspecified' }]);
    const asked = await detail();
    expect(asked.icons).toHaveLength(0);
    expect(textOf(asked.reply)).toBe('这一轮画几个？');
    expect(asked.reply.decision).toEqual({ kind: 'count', requirement: '画个首页图标' });
    const answer = { kind: 'count', messageId: asked.reply.id, count: 2 };
    const { syncs } = await send({ answer }, [icons(shape(3), shape(4))]);
    expect(latest()).toContain('用户输入：画个首页图标');
    expect(syncs[0]!.messages!.map(m => m.content || (m.decision?.answer ?? ''))).toEqual(['已确认 · 已选 2 个', '先画 2 个：画个首页图标', '']);
    expect((await detail()).icons).toHaveLength(2);
    expect(await send({ answer })).toMatchObject({ status: 409, error: { code: 'AI_QUESTION_EXPIRED' } });
  });

  it('用文字回答数量时沿用原题，超过上限请用户调整，不截减', async () => {
    await send('画 5 个首页图标', [plan(5)]);
    const asked = await detail();
    expect(asked.reply.decision).toMatchObject({ kind: 'count', asked: 5 });
    expect(textOf(asked.reply)).toContain('单轮最多画 4 个');
    await send('那就两个', [plan(2, { context: 'continue' }), verify(2), icons(shape(3), shape(4))]);
    expect(latest(0)).toContain('"pendingRequest":"画 5 个首页图标"');
    expect(latest(2)).toContain('当前创作主题：画 5 个首页图标');
    const after = await detail();
    expect(after.icons).toHaveLength(2);
    expect(after.messages[1]!.decision?.answer).toBe('已在对话中回复');
  });

  it('目标不明时只问改哪一张，用 @ 指明后沿用要求和数量，不再追问', async () => {
    await send('画 2 个首页', [plan(2), verify(2), icons(shape(3), shape(4))]);
    const [a1, a2] = (await detail()).icons;
    await send({ prompt: '把那张改圆一点，出两版', compareIconIds: [a1!.id, a2!.id] },
      [plan(2, { source: 'unclear', targets: ['A1', 'A2'] }), verify(2, { selfContained: false })]);
    expect(latest(0)).toContain('"comparing":["A1","A2"]');
    const asked = await detail();
    expect(asked.icons).toHaveLength(2);
    expect(asked.reply.decision).toEqual({ kind: 'source', count: 2, requirement: '把那张改圆一点，出两版', targets: [a1!.id, a2!.id] });
    await send('@首页#A2', [icons(shape(5), shape(6))]);
    expect(latest()).toContain('用户输入：把那张改圆一点，出两版');
    expect(latest()).toContain('来源图标 #A2');
    expect((await detail()).icons.slice(2).map(icon => icon.code)).toEqual(['A2-1', 'A2-2']);
  });

  it('点选目标后数量未知才继续问数量，只有清单里的候选可选', async () => {
    await send('画 2 个首页', [plan(2), verify(2), icons(shape(3), shape(4))]);
    const [a1, a2] = (await detail()).icons;
    await send('把那张改圆一点', [{ action: 'ask_count', source: 'unclear', targets: ['A1', 'A2'] }]);
    const { reply } = await detail();
    expect(reply.decision).toMatchObject({ kind: 'source', targets: [a1!.id, a2!.id] });
    expect(await send({ answer: { kind: 'source', messageId: reply.id, iconId: 'other' } })).toMatchObject({ status: 409 });
    await send({ answer: { kind: 'source', messageId: reply.id, iconId: a2!.id } });
    const asked = await detail();
    expect(sent).toHaveLength(0);
    expect(asked.messages.at(-2)!.content).toBe('改 @首页#A2 这张，按「把那张改圆一点」来画');
    expect(asked.reply.decision).toMatchObject({ kind: 'count' });
    await send({ answer: { kind: 'count', messageId: asked.reply.id, count: 1 } }, [icons(shape(5))]);
    expect((await detail()).icons.at(-1)).toMatchObject({ code: 'A2-1', parentId: a2!.id });
  });

  it('回答目标时可以顺便补充要求和数量，也可以改提新需求', async () => {
    await send('画 2 个首页', [plan(2), verify(2), icons(shape(3), shape(4))]);
    const ask = [plan(2, { source: 'unclear', targets: ['A1', 'A2'] }), verify(2)];
    await send('把那张改圆一点，出两版', ask);
    await send('第一张，再加个门，出 3 个', [{ source: 'A1', relation: 'refine' }, verify(3), icons(shape(5), shape(6), shape(7))]);
    expect(sent[0]!.system).toContain('RINOVA_SOURCE_V1');
    expect(latest()).toContain('把那张改圆一点，出两版\n第一张，再加个门，出 3 个');
    expect((await detail()).icons.slice(2).map(icon => icon.code)).toEqual(['A1-1', 'A1-2', 'A1-3']);
    await send('把那张改圆一点，出两版', ask);
    await send('算了，画 1 个太阳', [{ source: 'none', relation: 'new' }, plan(1, { source: 'none' }), verify(1), icons(shape(8, '太阳'))]);
    expect(latest()).toContain('用户输入：算了，画 1 个太阳');
    expect((await detail()).icons.at(-1)).toMatchObject({ code: 'B1', parentId: null });
  });

  it('模型漏给来源或指向同名图时独立核对，不一致就让用户选', async () => {
    await send('画 2 个首页', [plan(2), verify(2), icons(shape(3), shape(4))]);
    const { icons: made } = await detail();
    // 开启诊断时能看到为什么多核对了一次。
    const reviewed = (turn: Awaited<ReturnType<typeof send>>) => turn.frames.filter(row => row.data?.type === 'debug')
      .map(row => row.data.step).find(step => step.phase === 'request' && step.task === 'source')?.sourceReview;
    const first = await send({ prompt: '把第一个首页加粗，出 1 个', debug: true }, [plan(1), verify(1), { source: 'A1' }, icons(shape(5))]);
    expect(reviewed(first)).toBe('missing');
    expect((await detail()).icons.at(-1)!.code).toBe('A1-1');
    const second = await send({ prompt: '把第一个首页再加粗，出 1 个', debug: true }, [plan(1, { source: 'A1' }), verify(1), { source: 'A2' }]);
    expect(reviewed(second)).toBe('namesake');
    const { reply } = await detail();
    expect(reply.decision).toMatchObject({ kind: 'source', count: 1, targets: [made[0]!.id, made[1]!.id] });
    // 正在看的图不需要再核对。
    await send({ prompt: '把这张加粗，出 1 个', focusIconId: made[1]!.id }, [
      { source: 'none', relation: 'new' }, plan(1, { source: 'A2' }), verify(1), icons(shape(6))]);
    expect((await detail()).icons.at(-1)!.code).toBe('A2-1');
  });

  it('引用读不到时说明原因，不请求模型，也不用别的图代替，补上引用后继续原要求', async () => {
    await send('画 1 个首页', [plan(1), verify(1), icons(shape(3))]);
    await send('把 @首页#X99 改圆一点，出两版');
    const { reply, icons: made } = await detail();
    expect(sent).toHaveLength(0);
    expect(textOf(reply)).toBe('#X99 暂时无法读取，未用其他图标替代。请重新 @ 选择，或直接描述新需求。');
    expect(reply.decision).toMatchObject({ kind: 'missing', missing: ['#X99'] });
    expect(made).toHaveLength(1);
    await send('@首页#A1', [verify(2), icons(shape(4), shape(5))]);
    expect((await detail()).icons.slice(1).map(icon => icon.code)).toEqual(['A1-1', 'A1-2']);
  });
});

describe('质量、停止与补缺', () => {
  it('未通过和重复的图不计数，补缺只画差额，来源和编号续接', async () => {
    await send('画 1 个首页', [plan(1), verify(1), icons(shape(3))]);
    const partial = await send('把 @首页#A1 改成三个方向，出 3 个', [plan(3, { source: 'A1' }), verify(3),
      icons(shape(3), shape(4), { ...shape(5), svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="20"/></svg>' })]);
    expect(partial.last).toMatchObject({ type: 'error', errorText: 'incomplete' });
    const { reply } = await detail();
    expect(reply).toMatchObject({ status: 'failed', error: 'incomplete', target: 3, rejected: 2, resumable: true });
    expect((await detail()).icons.map(icon => icon.code)).toEqual(['A1', 'A1-1']);
    const { syncs } = await send({ resume: reply.id }, [icons(shape(6), shape(7))]);
    expect(syncs[0]!.messages).toEqual([expect.objectContaining({ id: reply.id, status: 'running', target: 3 })]);
    expect(latest()).toContain('仅补缺，不要重复');
    expect(latest()).toMatch(/上次未通过的规则：.*duplicate/);
    expect(latest()).toContain('来源图标 #A1');
    const after = await detail();
    expect(after.messages).toHaveLength(4);
    expect(after.reply).toMatchObject({ status: 'done', target: 3 });
    expect(after.reply.resumable).toBeUndefined();
    expect(after.reply.error).toBeUndefined();
    expect(after.icons.map(icon => icon.code)).toEqual(['A1', 'A1-1', 'A1-2', 'A1-3']);
    const ids = after.reply.blocks!.flatMap(block => block.type === 'process' ? [block.process.id] : []);
    expect(new Set(ids).size).toBe(ids.length);
    expect(await send({ resume: reply.id })).toMatchObject({ status: 409 });
  });

  it('判断阶段失败时保留用户消息，最后一轮可以原样重试', async () => {
    const failed = await send('画 1 个首页', ['不是约定的格式 {']);
    expect(failed.last?.type).toBe('error');
    const { reply, messages } = await detail();
    expect(messages).toHaveLength(2);
    expect(reply).toMatchObject({ status: 'failed', resumable: true });
    await send({ resume: reply.id }, [plan(1), verify(1), icons(shape(3))]);
    const after = await detail();
    expect(after.messages).toHaveLength(2);
    expect(after.icons.map(icon => icon.code)).toEqual(['A1']);
    await send('再聊一句', [respond, '好']);
    expect(await send({ resume: reply.id })).toMatchObject({ status: 409 });
  });

  it('局部精修另存为新版本，原图不变，框外被改动时不落库', async () => {
    const pair = "<svg viewBox='0 0 24 24'><circle cx='6' cy='6' r='3'/><circle cx='17' cy='17' r='3'/></svg>";
    await send('画 1 个首页', [plan(1), verify(1), { candidates: [{ ...shape(3), svg: pair }] }]);
    const [a1] = (await detail()).icons;
    const input = { iconId: a1!.id, prompt: '左上角的点放大', selection: { x: 1, y: 1, width: 11, height: 11 } };
    const bad = await send(input, [{ action: 'edit', svg: pair.replace("r='3'/></svg>", "r='4'/></svg>"), summary: '放大' }], 'edit-region');
    expect(bad.last).toMatchObject({ type: 'error', errorText: 'region_violation' });
    expect((await detail()).icons).toHaveLength(1);
    const { reply } = await detail();
    expect(reply).toMatchObject({ status: 'failed', target: 1, resumable: true });
    await send({ resume: reply.id }, [{ action: 'edit', svg: pair.replace("cy='6' r='3'", "cy='6' r='4'"), summary: '左上角的点已放大' }]);
    const after = await detail();
    expect(after.icons.map(icon => [icon.code, icon.kind, icon.note])).toEqual([['A1', 'original', ''], ['A1-R1', 'refined', '左上角的点已放大']]);
    expect(after.icons[0]!.svg).toBe(a1!.svg);
    expect(after.messages.at(-2)).toMatchObject({ content: '左上角的点放大', region: { x: 1, width: 11 }, refs: [{ code: 'A1' }] });
    await send(input, [respond, '可以再圆一些。'], 'edit-region');
    expect((await detail()).reply.target).toBeUndefined();
  });
});

describe('停止与占用', () => {
  let service: AiService;
  let runner: ReturnType<typeof createTurnRunner>;
  let conversations: ReturnType<typeof createConversationsService>;
  let actor: AuthUser;
  beforeAll(() => {
    const orm = createOrm(sqlite);
    service = createAiService({ sqlite, orm, secret: 'unit', fetchFn });
    // 共用同一个库，但密钥由另一份服务加密，这里重新保存一次。
    service.updateAdminConfig({ provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'HIDDEN_KEY', baseUrl: 'https://example.invalid' });
    conversations = createConversationsService({ sqlite, orm, iconsService: createIconsService({ sqlite, orm }) });
    runner = createTurnRunner({ aiService: service, conversations });
  });
  beforeEach(async () => {
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    actor = (await call<{ user: AuthUser }>('GET', '/api/auth/me')).body.user;
  });
  afterAll(async () => {
    await call('PUT' as 'POST', '/api/admin/ai-config', { provider: 'anthropic', mode: 'cloud', model: 'unit', apiKey: 'HIDDEN_KEY', baseUrl: 'https://example.invalid' });
    await call('POST', '/api/admin/ai-config/test', {});
    await call('POST', '/api/admin/ai-config/toggle', { enabled: true });
  });
  const metrics = () => ({ phase: 'prepare' as const, requested: 0, accepted: 0, rejected: 0, frames: 0 });

  it('停止后已合格的图保留，过程记录不再走时，按原要求补齐剩下的', async () => {
    const controller = new AbortController();
    // 第一枚已经收全，第二枚只写了一半就停住。
    const half = JSON.stringify(icons(shape(3), shape(4))).split(',"slug":"home-40"')[0]!;
    script = [plan(3), verify(3), [half, hang]];
    const emit = vi.fn();
    const running = runner.send(actor, { projectId, conversationId, prompt: '画 3 个首页' }, { signal: controller.signal, emit, metrics: metrics() });
    const ended = expect(running).rejects.toThrow();
    const target = { projectId, ownerId: actor.id, id: conversationId };
    await vi.waitFor(async () => expect((await conversations.detail(target)).icons).toHaveLength(1));
    // 还在处理时不能归档、删除或再发一条。
    expect((await conversations.detail(target)).conversation.running).toBe(true);
    await expect(conversations.remove(target)).rejects.toMatchObject({ code: 'AI_CONVERSATION_BUSY' });
    await expect(runner.send(actor, { projectId, conversationId, prompt: '再来' }, { signal: new AbortController().signal, emit, metrics: metrics() }))
      .rejects.toMatchObject({ code: 'AI_CONVERSATION_BUSY' });
    controller.abort();
    await ended;
    const stopped = await conversations.detail(target);
    const reply = stopped.messages.at(-1)!;
    expect(stopped.conversation.running).toBe(false);
    expect(stopped.icons.map(icon => icon.code)).toEqual(['A1']);
    expect(reply).toMatchObject({ status: 'stopped', target: 3, resumable: true });
    expect(reply.blocks!.every(block => block.type === 'text' || block.process.state !== 'running')).toBe(true);
    script = [icons(shape(5), shape(6))];
    await runner.send(actor, { projectId, conversationId, resume: reply.id }, { signal: new AbortController().signal, emit, metrics: metrics() });
    const done = await conversations.detail(target);
    expect(done.icons.map(icon => icon.code)).toEqual(['A1', 'A2', 'A3']);
    expect(done.messages).toHaveLength(2);
  });

  it('思考到一半停止时保留已收到的原文', async () => {
    const controller = new AbortController();
    const state: GenerationMetrics = metrics();
    script = [[{ thinking: '先看清' }, { thinking: '要求再画' }, hang]];
    const running = runner.send(actor, { projectId, conversationId, prompt: '画 1 个首页' }, { signal: controller.signal, emit: vi.fn(), metrics: state });
    const ended = expect(running).rejects.toThrow();
    await vi.waitFor(() => expect(state.progressCount).toBe(2));
    controller.abort();
    await ended;
    const { messages } = await conversations.detail({ projectId, ownerId: actor.id, id: conversationId });
    expect(messages.at(-1)).toMatchObject({ status: 'stopped',
      blocks: [{ type: 'process', process: { kind: 'thinking', state: 'stopped', text: '先看清要求再画' } }] });
  });

  it('服务中断留下的进行中回复按已停止读取，可以重试', async () => {
    script = [respond, '好'];
    await runner.send(actor, { projectId, conversationId, prompt: '你好' }, { signal: new AbortController().signal, emit: vi.fn(), metrics: metrics() });
    sqlite.prepare("UPDATE ai_messages SET status = 'running' WHERE conversation_id = ? AND role = 'assistant'").run(conversationId);
    const { messages, conversation } = await conversations.detail({ projectId, ownerId: actor.id, id: conversationId });
    expect(conversation.running).toBe(false);
    expect(messages.at(-1)).toMatchObject({ status: 'stopped', resumable: true });
  });

  it('模型不可用时不落库，对话不会被建立', async () => {
    service.toggleAdminConfig({ enabled: false });
    await expect(runner.send(actor, { projectId, conversationId, prompt: '画 1 个首页' }, { signal: new AbortController().signal, emit: vi.fn(), metrics: metrics() }))
      .rejects.toMatchObject({ code: 'AI_DISABLED' });
    expect(conversations.list(projectId, actor.id)).toEqual([]);
  });
});

describe('对话管理', () => {
  async function draw(...items: ReturnType<typeof shape>[]) {
    await send('画 ' + items.length + ' 个', [plan(items.length), verify(items.length), icons(...items)]);
    return (await detail()).icons;
  }

  it('只有创建者能看到，归档后只读，恢复后继续，删除不影响草稿', async () => {
    const [icon] = await draw(shape(3));
    expect((await call<{ conversations: [] }>('GET', url(), undefined, member)).body.conversations).toEqual([]);
    for (const [method, rest] of [['GET', ''], ['POST', '/archive'], ['DELETE', '']] as const) {
      expect(await call(method, url('/' + conversationId + rest), undefined, member)).toMatchObject({ status: 404, body: { error: { code: 'AI_CONVERSATION_NOT_FOUND' } } });
    }
    expect((await send('继续', [], 'chat', member)).error?.code).toBe('AI_CONVERSATION_NOT_FOUND');
    const items = [{ iconId: icon!.id, displayName: '首页', slug: 'home' }];
    expect((await call<AiCommitResponse>('POST', url(`/${conversationId}/commit`), { items })).body.results[0]!.status).toBe('created');
    const { updatedAt } = (await detail()).conversation;

    const archived = await call<{ conversation: AiConversationSummary }>('POST', url(`/${conversationId}/archive`));
    expect(archived.body.conversation).toMatchObject({ status: 'archived', updatedAt });
    expect((await detail()).icons).toHaveLength(1);
    expect((await send('继续')).error?.code).toBe('AI_CONVERSATION_ARCHIVED');
    const tune = { tune: { stroke: 2, radius: 0, scale: 100, rotate: 90, flip: false } };
    expect((await call('POST', url(`/${conversationId}/icons/${icon!.id}/tune`), tune)).body.error?.code).toBe('AI_CONVERSATION_ARCHIVED');
    expect((await call('POST', url(`/${conversationId}/commit`), { items })).body.error?.code).toBe('AI_CONVERSATION_ARCHIVED');
    expect((await call<{ conversation: AiConversationSummary }>('POST', url(`/${conversationId}/unarchive`))).body.conversation.status).toBe('active');
    await send('继续', [respond, '好']);

    expect((await call('DELETE', url('/' + conversationId))).status).toBe(204);
    expect((await call('GET', url('/' + conversationId))).status).toBe(404);
    expect((await call<{ total: number }>('GET', `/api/projects/${projectId}/icons`)).body.total).toBe(1);
    expect(sqlite.prepare('SELECT count(*) AS n FROM ai_messages WHERE conversation_id = ?').get(conversationId)).toEqual({ n: 0 });
  });

  it('不同项目的对话互不可见，项目删除时一并清除', async () => {
    await draw(shape(3));
    const home = projectId;
    const { body } = await call<{ project: { id: string } }>('POST', '/api/projects', { name: '项目乙 ' + createUlid().slice(-6) });
    projectId = body.project.id;
    expect((await call<{ conversations: [] }>('GET', url())).body.conversations).toEqual([]);
    expect((await call('GET', url('/' + conversationId))).status).toBe(404);
    expect((await send('继续')).error?.code).toBe('AI_CONVERSATION_NOT_FOUND');
    sqlite.prepare('DELETE FROM projects WHERE id = ?').run(home);
    expect(sqlite.prepare('SELECT count(*) AS n FROM ai_conversations WHERE id = ?').get(conversationId)).toEqual({ n: 0 });
  });

  it('跨轮次多选入稿，成功项不重复写入，冲突项说明原因并可单独重试', async () => {
    await draw(shape(3), shape(4));
    const [a1, a2] = (await detail()).icons;
    await send('再画 1 个设置', [plan(1, { source: 'none' }), verify(1), icons(shape(5, '设置'))]);
    const b1 = (await detail()).icon('B1');
    await call('POST', `/api/projects/${projectId}/imports/commit`, { svg: svg(9), displayName: '占用', slug: 'taken' });
    const item = (icon: AiConversationIcon, slug: string) => ({ iconId: icon.id, displayName: icon.name, slug });
    const first = await call<AiCommitResponse>('POST', url(`/${conversationId}/commit`), { items: [item(a1!, 'home'), item(b1, 'taken')] });
    expect(first.body.results).toEqual([
      { iconId: a1!.id, status: 'created' }, expect.objectContaining({ iconId: b1.id, status: 'failed', reason: 'SLUG_CONFLICT' }),
    ]);
    expect(first.body.sync.messages![0]).toMatchObject({ role: 'system', content: '已加入草稿：#A1 首页' });
    expect(first.body.sync.icons!.map(icon => !!icon.committedIconId)).toEqual([true, false]);
    const second = await call<AiCommitResponse>('POST', url(`/${conversationId}/commit`), { items: [item(a1!, 'home-again'), item(b1, 'setting')] });
    expect(second.body.results.map(row => row.status)).toEqual(['existing', 'created']);
    const list = await call<{ total: number; icons: { id: string; slug: string }[] }>('GET', `/api/projects/${projectId}/icons`);
    expect(list.body.icons.map(row => row.slug).sort()).toEqual(['home', 'setting', 'taken']);
    expect((await detail()).icon('A2').committedIconId).toBeNull();

    // 草稿图标被删除后可以重新加入。
    const written = list.body.icons.find(row => row.slug === 'home')!;
    sqlite.prepare('DELETE FROM project_icons WHERE id = ?').run(written.id);
    expect((await detail()).icon('A1').committedIconId).toBeNull();
    // 不属于这段对话的图标一律拒绝。
    expect((await call('POST', url(`/${conversationId}/commit`), { items: [item(a2!, 'x'), { ...item(a2!, 'y'), iconId: 'other' }] })).status).toBe(404);
  });

  it('项目归档后仍可对话，但不能入稿', async () => {
    const [icon] = await draw(shape(3));
    sqlite.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(projectId);
    const result = await call('POST', url(`/${conversationId}/commit`), { items: [{ iconId: icon!.id, displayName: '首页', slug: 'home' }] });
    expect(result).toMatchObject({ status: 403, body: { error: { code: 'PROJECT_ARCHIVED' } } });
    await send('你好', [respond, '好']);
    expect((await detail()).icon('A1').committedIconId).toBeNull();
  });

  it('手调生成独立副本，没被使用前原地更新，被引用后保留原样另存新副本', async () => {
    const [a1] = await draw(shape(3));
    const tune = (id: string, change: object) => call<AiTuneResponse>('POST', url(`/${conversationId}/icons/${id}/tune`),
      { tune: { stroke: 1.75, radius: 0, scale: 100, rotate: 0, flip: false, ...change } });
    expect((await tune(a1!.id, {})).status).toBe(400);
    const first = (await tune(a1!.id, { scale: 110 })).body;
    const copy = first.sync.icons!.find(icon => icon.id === first.iconId)!;
    expect(copy).toMatchObject({ code: 'A1-T1', kind: 'tuned', parentId: a1!.id, messageId: a1!.messageId, locked: false, tune: { scale: 110 } });
    expect(first.sync.icons!.find(icon => icon.id === a1!.id)).toMatchObject({ locked: true, svg: a1!.svg });
    const second = (await tune(copy.id, { scale: 95 })).body;
    expect(second.iconId).toBe(copy.id);
    expect(second.sync.icons![0]!.svg).not.toBe(copy.svg);
    // 越界时保留上一步。
    expect(await tune(copy.id, { stroke: 9 })).toMatchObject({ status: 400 });
    await send('看看 @首页#A1-T1', [respond, '不错']);
    const third = (await tune(copy.id, { scale: 90 })).body;
    const after = await detail();
    expect(after.icon('A1-T2')).toMatchObject({ id: third.iconId, parentId: copy.id, tune: { scale: 90 } });
    expect(after.icon('A1-T1')).toMatchObject({ locked: true, tune: { scale: 95 }, svg: second.sync.icons![0]!.svg });
    // 手调副本不占本轮名额。
    expect(after.messages[1]!.resumable).toBeUndefined();
  });

  // 保存时用真实轮廓引擎复核，每种调整都要能存下来，并得到不同的图形。
  it.each([
    ['单色描边', "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75'><path d='M5 6h14v12H5z'/><path stroke-width='1' d='M8 9h8'/><circle cx='17' cy='16' r='1' fill='currentColor' stroke='none'/></svg>"],
    ['多色填充', "<svg viewBox='0 0 24 24'><path fill='#2563EB' d='M4 5h16v14H4z'/><rect x='7' y='8' width='5' height='4' fill='#F97316'/></svg>"],
    ['基本形状', "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75'><rect x='4' y='4' width='6' height='6'/><polygon points='14 4 20 4 17 10'/><polyline points='4,14 10,14 10,20'/></svg>"],
  ])('%s 的各种微调都能保存', async (_name, source) => {
    const [icon] = await draw({ ...shape(3), svg: source });
    const base = baseTune(icon!.svg);
    const tunes: IconTune[] = [
      { ...base, stroke: 2.4 }, { ...base, radius: 2 }, { ...base, scale: 110 }, rotateTune(base), flipTune({ ...base, scale: 90 }),
      { stroke: 2.6, radius: 3, scale: 85, rotate: 270, flip: true },
    ];
    const shapes = new Set([icon!.svg]);
    for (const tune of tunes) {
      const saved = await call<AiTuneResponse>('POST', url(`/${conversationId}/icons/${icon!.id}/tune`), { tune });
      expect(saved.status).toBe(200);
      shapes.add(saved.body.sync.icons!.find(item => item.id === saved.body.iconId)!.svg);
    }
    expect(shapes.size).toBe(tunes.length + 1);
  });
});
