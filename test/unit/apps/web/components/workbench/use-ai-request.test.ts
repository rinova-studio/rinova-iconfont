import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope } from 'vue';
import type { AiChoice, AiConversationIcon, AiConversationMessage, AiConversationSummary } from '@rinova/shared';
import { useAuthStore } from '@src/web/stores/auth';
import { aiApi } from '@src/web/api/ai';
import { useAiRequest } from '@src/web/components/workbench/use-ai-request';

const model: AiChoice = {
  model: 'model',
  key: 'key',
  connectionId: 'test',
  connectionName: '连接',
  mode: 'cloud',
  provider: 'openai',
  displayName: '图标模型',
  initial: null,
  reasoningEfforts: ['low', 'medium', 'high', 'off'],
};
const input = { kind: 'patch' as const, svg: '<svg/>', prompt: '加粗线条' };
const conversationId = '01KDCONVERSATION0000000000';
const turnBody = { projectId: 'p', conversationId, prompt: '帮我生成太阳图标' };
const turn = { kind: 'turn' as const, prompt: turnBody.prompt, body: turnBody };
const say = (prompt: string) => ({ ...turn, prompt, body: { ...turnBody, prompt } });

let scope: ReturnType<typeof effectScope>;
beforeEach(() => {
  setActivePinia(createPinia());
  scope = effectScope();
  vi.stubGlobal('window', { setInterval, clearInterval });
  vi.spyOn(aiApi, 'getStatus').mockResolvedValue({
    ...model,
    enabled: true,
    debugEnabled: true,
    models: [model],
    defaultKey: model.key,
  });
});
afterEach(() => {
  scope.stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const data = (event: object) => ({ type: 'data-rinova', data: event });
const transient = (event: object) => ({ ...data(event), transient: true });
const reply = (delta: string) => [
  { type: 'text-start', id: 'reply' }, { type: 'text-delta', id: 'reply', delta },
  { type: 'text-end', id: 'reply' },
];
const done = (mode: string) => ({
  type: 'finish', finishReason: 'stop', messageMetadata: { type: 'done', mode, rejectedCount: 0 },
});
const fail = (errorText: string) => ({ type: 'error', errorText });
function stream(...chunks: object[]) {
  return new Response([{ type: 'start', messageId: 'unit' }, ...chunks]
    .map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}
async function setup() {
  const receive = vi.fn(), propose = vi.fn(), onReply = vi.fn();
  const request = scope.run(() => useAiRequest(receive, propose, onReply))!;
  await request.load();
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const body = (i: number) => JSON.parse(String(fetch.mock.calls[i]![1]!.body));
  return { ...request, receive, propose, onReply, fetch, body };
}
const proposal = (svg: string) => data({ type: 'proposal', svg, summary: '加粗', repaired: false });
const thought = (state: string) => ({ id: 'p1', kind: 'thinking', state, title: '理解要求' });
const started = (target?: number) => data({ type: 'started', target });

const summary: AiConversationSummary = {
  id: conversationId, projectId: 'p', title: '太阳图标', status: 'active', iconCount: 0, running: true, createdAt: 1, updatedAt: 2,
};
const assistant = (extra: Partial<AiConversationMessage> = {}): AiConversationMessage => ({
  id: 'a1', seq: 2, turn: 1, role: 'assistant', status: 'running', content: '', createdAt: 2, ...extra,
});
const drawn = (id: string, extra: Partial<AiConversationIcon> = {}): AiConversationIcon => ({
  id, messageId: 'a1', code: 'A1', kind: 'original', parentId: null, name: '太阳', slug: id, note: '', topic: '太阳',
  svg: '<svg viewBox="0 0 24 24"/>', tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 2, ...extra,
});
const synced = (extra: object = {}) => transient({ type: 'sync', conversation: summary, messages: [assistant({ target: 2 })], ...extra });

it('停止后旧提案迟到不覆盖新一轮，无框请求不传选区，默认不传强度', async () => {
  const r = await setup();
  let resolve!: (r: Response) => void;
  r.fetch.mockImplementationOnce(() => new Promise<Response>(done => { resolve = done; }))
    .mockResolvedValueOnce(stream(proposal('新版'), done('edit')));
  const first = r.submit(input);
  await vi.waitFor(() => expect(r.fetch).toHaveBeenCalledOnce());
  r.stop();
  expect(r.fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
  expect(r.body(0)).toEqual({ process: true, svg: input.svg, prompt: input.prompt, modelKey: 'key' });
  r.setEffort('off');
  await r.submit({ ...input, svg: '当前副本' });
  expect(r.body(1)).toMatchObject({ svg: '当前副本', reasoningEffort: 'off' });
  resolve(stream(proposal('旧版'), done('edit')));
  await first;
  expect(r.propose).toHaveBeenCalledExactlyOnceWith('新版', '加粗');
});

it('框选失败或缺终帧不产生提案，不自动重发或切换接口', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(fail('region_violation'))).mockResolvedValueOnce(stream(proposal('未完成')));
  const selection = { x: 1, y: 2, width: 5, height: 7 };
  await r.submit({ ...input, selection });
  expect(r.fetch).toHaveBeenCalledOnce();
  expect(r.fetch.mock.calls[0]![0]).toBe('/api/ai/edit-region');
  expect(r.body(0).selection).toEqual(selection);
  expect(r.error.value).toContain('超出了选区');
  await r.submit(input);
  expect(r.propose).not.toHaveBeenCalled();
  expect(r.error.value).toContain('连接中断');
});

it('配色讨论回复只用于聊天，停止并切换时丢弃旧问题', async () => {
  const r = await setup();
  const ask = () => stream(data({ type: 'process', process: thought('done') }), ...reply('喜欢哪种？'),
    data({ type: 'decision', decision: { kind: 'discussion', options: ['改成红色', '蓝色'] } }), done('reply'));
  r.fetch.mockResolvedValueOnce(ask()).mockResolvedValueOnce(ask());
  await r.submit({ ...input, prompt: '这四种风格有什么区别' });
  expect(r.onReply).toHaveBeenCalledExactlyOnceWith('喜欢哪种？');
  expect(r.takeBlocks()).toMatchObject([{ type: 'process', process: { state: 'done' } }, { type: 'text', text: '喜欢哪种？' }]);
  await r.submit({ ...input, prompt: '改成红色' }, 0);
  expect(r.body(1).chatOnly).toBe(true);
  r.cancel();
  expect(r.decision.value).toBeUndefined();
  expect(r.propose).not.toHaveBeenCalled();
});

it.each(['format', 'output_limit', 'rate_limit', 'balance', 'interrupted', 'context_limit', 'effort_incompatible', 'invalid'])(
  '异常终帧 %s 保留已收到的正文，不记成功，不重试', async code => {
    const r = await setup();
    r.fetch.mockResolvedValueOnce(stream(...reply('可读部分'), fail(code)));
    await r.submit(say('你好'));
    expect(r.receive).toHaveBeenCalledWith({ type: 'reply', text: '可读部分' });
    expect(r.onReply).not.toHaveBeenCalled();
    expect(r.message.value).toContain('未完成');
    expect(r.error.value).toBeTruthy();
    expect(r.fetch).toHaveBeenCalledOnce();
    expect(r.running.value).toBeUndefined();
  },
);

it.each(['reply', 'generate', 'edit'])('编辑图标时缺少对应结果，拒绝 %s 终帧', async mode => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(done(mode)));
  await r.submit(input);
  expect(r.error.value).toContain('格式');
  expect(r.onReply).not.toHaveBeenCalled();
  expect(r.propose).not.toHaveBeenCalled();
});

const debugStep = (extra: object = {}) => data({ type: 'debug', step: {
  phase: 'result', at: 2739, protocol: 'anthropic', task: 'chat', modelCalls: 1, generationCalls: 0,
  requested: 0, accepted: 0, rejected: 0, frames: 474, stop: 'end_turn', outputTokens: 466, ...extra,
} });

it('Debug 默认关闭，开启后可分别查看错误终帧和成功请求，绝不保留正文或输入', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('PRIVATE'), done('reply')))
    .mockResolvedValueOnce(stream(started(0), debugStep({ issue: 'json_syntax', position: 5 }), fail('format')))
    .mockResolvedValueOnce(stream(started(0), debugStep(), ...reply('PRIVATE'), done('reply')));
  await r.submit(turn);
  expect(r.body(0)).not.toHaveProperty('debug');
  expect(r.logs.value).toEqual([]);
  r.debug.value = true;
  await r.submit(say('业界有哪些方案》'));
  expect(r.error.value).toContain('格式');
  expect(r.body(1).debug).toBe(true);
  expect(r.logs.value[0]).toMatchObject({ sequence: 1, model: 'model', outcome: 'format', http: 200,
    steps: [{ issue: 'json_syntax', position: 5, outputTokens: 466, stop: 'end_turn' }] });
  await r.submit(say('业界有哪些方案？'));
  expect(r.logs.value.map(row => row.outcome)).toEqual(['success', 'format']);
  expect(JSON.stringify(r.logs.value)).not.toMatch(/PRIVATE|业界|太阳图标/);
  expect(r.receive.mock.calls.some(([e]) => e.type === 'debug')).toBe(false);
  r.debug.value = false;
  expect(r.logs.value).toEqual([]);
});

it('网络失败和服务端预算拒绝保留分类，重新登录、关闭和新批次均清除', async () => {
  const r = await setup();
  r.debug.value = true;
  r.fetch.mockRejectedValueOnce(new Error('PRIVATE')).mockResolvedValueOnce(Response.json({
    error: { code: 'AI_PROVIDER_ERROR', message: 'PRIVATE', details: { reason: 'output_limit', raw: 'PRIVATE' } },
  }, { status: 502 })).mockResolvedValueOnce(stream(started(0), debugStep(), fail('invalid')));
  await r.submit(input);
  await r.submit(turn);
  expect(r.logs.value.map(row => row.outcome)).toEqual(['output_limit', 'network']);
  expect(JSON.stringify(r.logs.value)).not.toContain('PRIVATE');
  r.clearLogs();
  expect(r.logs.value).toHaveLength(0);
  await r.submit(turn);
  expect(r.logs.value[0]?.outcome).toBe('invalid');
  const auth = useAuthStore();
  auth.user = { id: 'different' } as NonNullable<typeof auth.user>;
  expect(r.logs.value).toEqual([]);
  expect(r.debug.value).toBe(false);
  r.debug.value = true;
  r.cancel();
  expect(r.debug.value).toBe(false);
});

it('诊断不接受自定义明文字段，不保留上游报错对象', async () => {
  const r = await setup();
  r.debug.value = true;
  r.fetch.mockResolvedValueOnce(stream(started(0), debugStep({ raw: 'PRIVATE', field: 'PRIVATE' }), fail('format')));
  await r.submit(turn);
  expect(r.logs.value[0]?.steps).toEqual([]);
  expect(JSON.stringify(r.logs.value)).not.toContain('PRIVATE');
});

it('停止时保留本次状态，迟到诊断不能进入关闭后重开的面板', async () => {
  const r = await setup();
  r.debug.value = true;
  let late!: (response: Response) => void;
  r.fetch.mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
  const task = r.submit(turn);
  await vi.waitFor(() => expect(r.fetch).toHaveBeenCalledOnce());
  r.stop();
  expect(r.logs.value[0]?.outcome).toBe('cancelled');
  r.debug.value = false;
  r.debug.value = true;
  late(stream(started(0), debugStep(), fail('format')));
  await task;
  expect(r.logs.value).toEqual([]);
});

const debugOutput = (value: string, extra: object = {}) =>
  transient({ type: 'debug-output', output: { state: 'available', call: 1, task: 'chat', chunks: [value], ...extra } });

it('发送前发现平台未授权时清空已有记录并移除调试参数', async () => {
  const r = await setup();
  r.debug.value = true;
  r.fetch.mockResolvedValueOnce(stream(started(0), debugOutput('PRIVATE'), fail('format')))
    .mockResolvedValueOnce(stream(started(0), fail('format')));
  await r.submit(turn);
  expect(r.logs.value).toHaveLength(1);
  vi.mocked(aiApi.getStatus).mockResolvedValue({ ...model, enabled: true, models: [model], defaultKey: model.key });
  await r.submit(turn);
  expect(r.debug.value).toBe(false);
  expect(r.logs.value).toEqual([]);
  expect(r.body(1)).not.toHaveProperty('debug');
  expect(r.body(1)).not.toHaveProperty('debugOutput');
});

it('原文在失败后仍可查看，独立于聊天、消息历史、持久诊断，关闭后释放', async () => {
  const r = await setup();
  const raw = '<img src="NO_LOAD">\r\n**PRIVATE**\\';
  const storage = { setItem: vi.fn(), getItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  r.fetch.mockResolvedValueOnce(stream(started(0), debugOutput(raw), fail('format')))
    .mockResolvedValueOnce(stream(started(0), debugOutput(raw), fail('format')));
  await r.submit(turn);
  expect(r.body(0)).not.toHaveProperty('debugOutput');
  expect(r.logs.value).toEqual([]);
  r.debug.value = true;
  await r.submit(turn);
  expect(r.body(1)).toMatchObject({ debug: true, debugOutput: true });
  const log = r.logs.value[0]!;
  expect(log.outcome).toBe('format');
  expect(log.outputs).toMatchObject([{ chunks: [raw] }]);
  expect(JSON.stringify([storage.setItem.mock.calls, r.chat.value?.messages, r.receive.mock.calls])).not.toContain('PRIVATE');
  r.debug.value = false;
  expect(log.outputs).toEqual([]);
  expect(r.logs.value).toEqual([]);
});

it('拒绝越界、额外字段与错序输出，换用户或销毁后清除引用', async () => {
  const r = await setup();
  r.debug.value = true;
  r.fetch.mockResolvedValueOnce(stream(started(0), debugOutput('bad', { call: 2 }),
    debugOutput('bad', { secret: 'SECRET' }), debugOutput('bad', { input: { kind: 'json', start: 0, end: 8 } }),
    debugOutput('ok'), ...reply('公开'), done('reply')));
  await r.submit(turn);
  const log = r.logs.value[0]!;
  expect(log.outputs).toEqual([{ state: 'available', call: 1, task: 'chat', chunks: ['ok'] }]);
  const auth = useAuthStore();
  auth.user = { id: 'new-account' } as NonNullable<typeof auth.user>;
  expect(log.outputs).toEqual([]);
  r.debug.value = true;
  r.fetch.mockResolvedValueOnce(stream(started(0), debugOutput('output'), fail('format')));
  await r.submit(turn);
  const last = r.logs.value[0]!;
  expect(last.outputs).toHaveLength(1);
  scope.stop();
  expect(last.outputs).toEqual([]);
});

it('Debug 关闭重开后，即使原请求继续正常完成也不能恢复原文', async () => {
  const r = await setup();
  r.debug.value = true;
  let late!: (response: Response) => void;
  r.fetch.mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
  const task = r.submit(turn);
  await vi.waitFor(() => expect(r.fetch).toHaveBeenCalledOnce());
  r.debug.value = false;
  r.debug.value = true;
  late(stream(started(0), debugOutput('PRIVATE'), ...reply('正常聊天'), done('reply')));
  await task;
  expect(r.receive).toHaveBeenCalledWith({ type: 'reply', text: '正常聊天' });
  expect(r.logs.value).toEqual([]);
});

it('图形检查、渠道消息和流前拦截均有独立证据，补缺单独记一条，关闭后清理', async () => {
  const r = await setup();
  r.debug.value = true;
  const request = { model: 'unit', task: 'generate', call: 1, messages: [{ role: 'user', content: '本次要求' }],
    stream: true, outputField: 'max_tokens', budget: 16384 };
  const check = { source: 'candidate', index: 0, call: 1, rule: 'bounds', actual: 25, min: 0, max: 24 };
  // 渠道拒绝额度后调低重发，同一次调用只留最后一份请求。
  r.fetch.mockResolvedValueOnce(stream(started(1), transient({ type: 'debug-request', request: { ...request, budget: 262144 } }),
    transient({ type: 'debug-request', request }),
    transient({ type: 'debug-check', check }), data({ type: 'rejected', rule: 'bounds' }), fail('invalid')))
    .mockResolvedValueOnce(Response.json({ error: { code: 'AI_PROVIDER_ERROR', message: '已拦截', details: {
      reason: 'output_limit', debug: { phase: 'result', at: 2, limitSource: 'output_plan', outputLimit: 100,
        modelCalls: 0, generationCalls: 0, accepted: 0, rejected: 0, requested: 0, frames: 0 },
    } } }, { status: 502 }));
  await r.submit(turn);
  const first = r.logs.value[0]!;
  expect(first.requests).toEqual([request]);
  expect(first.checks).toEqual([check]);
  expect(r.submitted.value.get(first.sequence)).toBe(turn.prompt);
  await r.submit({ ...turn, body: { projectId: 'p', conversationId, resume: 'a1' } });
  expect(r.logs.value[0]).toMatchObject({ source: 'recover', outcome: 'output_limit',
    steps: [{ limitSource: 'output_plan', modelCalls: 0 }] });
  expect(first.outcome).toBe('invalid');
  expect(JSON.stringify(r.chat.value?.messages)).not.toContain('本次要求');
  r.debug.value = false;
  expect(first.requests).toHaveLength(0);
  expect(r.submitted.value.size).toBe(0);
});

// 只推送、不结束的响应，用来观察进行中的画面。
function open(...chunks: object[]) {
  let push!: (...chunks: object[]) => void;
  let end!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (...rows) => rows.forEach(row => c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(row) + '\n\n')));
      end = () => c.close();
    },
  });
  push({ type: 'start', messageId: 'unit' }, ...chunks);
  return { push, end, response: new Response(body, {
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  }) };
}
const progressed = (elapsed: number, writing?: boolean) => transient({ type: 'progress', elapsed, writing });

it('停止时仍在进行的思考按已停止归档，失败码不留到下一轮', async () => {
  const r = await setup();
  const live = open(started(0), data({ type: 'process', process: thought('running') }));
  r.fetch.mockResolvedValueOnce(live.response);
  const task = r.submit(turn);
  await vi.waitFor(() => expect(r.blocks.value).toHaveLength(1));
  expect(r.blocks.value[0]).toMatchObject({ type: 'process', process: { state: 'running' }, since: expect.any(Number) });
  r.stop();
  expect(r.failure.value).toBe('');
  expect(r.takeBlocks()).toMatchObject([{ process: { state: 'stopped', elapsed: expect.any(Number) } }]);
  live.end();
  await task;
  r.fetch.mockResolvedValueOnce(stream(fail('context_limit')));
  await r.submit(turn);
  expect(r.failure.value).toBe('context_limit');
  expect(r.error.value).toContain('容量');
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('好'), done('reply')));
  await r.submit(turn);
  expect(r.failure.value).toBe('');
});

it('还没有内容时照实说明，等久了给出办法，收到正文后才说正在接收', async () => {
  const r = await setup();
  const live = open(started(0));
  r.fetch.mockResolvedValueOnce(live.response);
  const now = vi.spyOn(performance, 'now');
  const task = r.submit(turn);
  await vi.waitFor(() => expect(r.phase.value).toBe('正在理解要求'));
  live.push(progressed(6000));
  await vi.waitFor(() => expect(r.phase.value).toBe('模型仍在处理，还没有输出内容'));
  const at = performance.now();
  now.mockReturnValue(at + 30_000);
  live.push(progressed(30_000));
  await vi.waitFor(() => expect(r.phase.value).toContain('思考不设时限'));
  live.push({ type: 'text-start', id: 'reply' }, { type: 'text-delta', id: 'reply', delta: '可以' });
  await vi.waitFor(() => expect(r.phase.value).toBe('正在接收正文'));
  live.push(progressed(31_000, true), { type: 'text-end', id: 'reply' }, done('reply'));
  live.end();
  await task;
  expect(r.phase.value).toBe('');
  expect(r.receive).toHaveBeenLastCalledWith({ type: 'done', mode: 'reply', rejectedCount: 0 });
});

it('对话请求只带这次说的话和对话编号，历史、图形与过程开关都不由界面发送', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('好的'), done('reply')))
    .mockResolvedValueOnce(stream(started(1), done('edit')));
  await r.submit(turn);
  expect(r.fetch.mock.calls[0]![0]).toBe('/api/ai/chat');
  expect(r.body(0)).toEqual({ ...turnBody, modelKey: 'key' });
  const selection = { x: 2, y: 2, width: 6, height: 6 };
  r.setEffort('low');
  await r.submit({ kind: 'turn', prompt: '加粗', body: { projectId: 'p', conversationId, prompt: '加粗', iconId: 'i1', selection } });
  expect(r.fetch.mock.calls[1]![0]).toBe('/api/ai/edit-region');
  expect(r.body(1)).toEqual({ projectId: 'p', conversationId, prompt: '加粗', iconId: 'i1', selection, modelKey: 'key', reasoningEffort: 'low' });
  // 结果由服务端落库后送回，不走编辑器的提案和回复。
  expect(r.propose).not.toHaveBeenCalled();
  expect(r.onReply).not.toHaveBeenCalled();
  expect(r.error.value).toBe('');
});

it('点选和补缺只带答案或消息编号，不附带空的输入内容', async () => {
  const r = await setup();
  r.debug.value = true;
  const base = { projectId: 'p', conversationId };
  const answer = { kind: 'count' as const, messageId: 'a1', count: 2 };
  for (const body of [{ ...base, answer }, { ...base, resume: 'a1' }, turnBody]) {
    r.fetch.mockResolvedValueOnce(stream(started(2), done('generate')));
    await r.submit({ kind: 'turn', prompt: '2 个', body });
  }
  expect(r.body(0)).toEqual({ ...base, answer, modelKey: 'key', debug: true, debugOutput: true });
  expect(r.body(1)).toEqual({ ...base, resume: 'a1', modelKey: 'key', debug: true, debugOutput: true });
  expect(r.logs.value.map(row => row.source)).toEqual(['chat', 'recover', 'answer']);
});

it('落库的变化原样交给对话，未标为瞬时、字段不全或带未知图形状态的不采用', async () => {
  const r = await setup();
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem });
  const first = synced({ icons: [drawn('i1')] });
  const last = synced({ messages: [assistant({ status: 'done', target: 2, rejected: 1 })], icons: [drawn('i2', { code: 'A2' })],
    conversation: { ...summary, running: false, iconCount: 2 } });
  r.fetch.mockResolvedValueOnce(stream(started(2), first, data(first.data), synced({ conversation: { id: conversationId } }),
    synced({ icons: [{ ...drawn('i9'), kind: 'unknown' }] }), last, done('generate')));
  await r.submit(turn);
  expect(r.receive.mock.calls.map(([event]) => event).filter(event => event.type === 'sync')).toEqual([first.data, last.data]);
  // 图标数量按落库结果计，供诊断记录使用。
  expect(JSON.parse(setItem.mock.calls.at(-1)![1]).at(-1)).toMatchObject({ stage: 'ai.generate', result: 'success', accepted: 2, rejected: 1 });
  expect(JSON.stringify(setItem.mock.calls)).not.toContain('太阳');
});

it('对话被拒绝时说明原因，不当作已受理，也不重发', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(Response.json({ error: { code: 'AI_CONVERSATION_BUSY', message: 'AI_CONVERSATION_BUSY' } }, { status: 409 }));
  await r.submit(turn);
  expect(r.error.value).toContain('正在处理');
  expect(r.receive).not.toHaveBeenCalled();
  expect(r.fetch).toHaveBeenCalledOnce();
  expect(r.running.value).toBeUndefined();
  // 编辑器的选项点选不会被当成对话里的回答。
  await r.submit(turn, 0);
  expect(r.fetch).toHaveBeenCalledOnce();
});

it('同一时间只处理一次发送，停止后迟到的结果不再送达', async () => {
  const r = await setup();
  let late!: (response: Response) => void;
  r.fetch.mockImplementationOnce(() => new Promise<Response>(resolve => { late = resolve; }));
  const sending = r.submit(turn);
  expect(r.phase.value).toBe('正在检查服务状态');
  expect(r.pending.value).toBe('turn');
  await vi.waitFor(() => expect(r.phase.value).toBe('正在发送请求'));
  await r.submit(say('再来一次'));
  expect(r.fetch).toHaveBeenCalledOnce();
  r.stop();
  expect(r.phase.value).toBe('');
  expect(r.pending.value).toBeUndefined();
  late(stream(started(1), synced({ icons: [drawn('old')] }), done('generate')));
  await sending;
  expect(r.receive).not.toHaveBeenCalled();
});
