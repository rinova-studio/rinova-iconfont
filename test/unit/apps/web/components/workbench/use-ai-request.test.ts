import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope } from 'vue';
import type { AiChoice } from '@rinova/shared';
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

let scope: ReturnType<typeof effectScope>;
beforeEach(() => {
  setActivePinia(createPinia());
  scope = effectScope();
  vi.stubGlobal('window', { setInterval, clearInterval });
  vi.spyOn(aiApi, 'getStatus').mockResolvedValue({
    ...model,
    enabled: true,
    models: [model],
    defaultKey: model.key,
  });
});
afterEach(() => {
  scope.stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const create = { kind: 'create' as const, projectId: 'p', prompt: '帮我生成太阳图标' };
const data = (event: object) => ({ type: 'data-rinova', data: event });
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
const candidate = (id: string) => data({ type: 'candidate', candidate: { id, svg: id, suggestedSlug: id, name: id, repaired: false, pathLength: 10 } });
const thought = (state: string) => ({ id: 'p1', kind: 'thinking', state, title: '理解要求' });
const started = (target: number) => data({ type: 'started', target });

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

it.each([1, 2, 3, 4])('自然语言指定 %i 枚时直接生成', async count => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(count),
    ...Array.from({ length: count }, (_, i) => candidate(String(i))), done('generate')));
  await r.submit({ ...create, prompt: '请生成' + count + '枚山峰' });
  expect(r.fetch).toHaveBeenCalledOnce();
  expect(r.fetch.mock.calls[0]![0]).toBe('/api/ai/chat');
  expect(r.body(0).count).toBeUndefined();
  expect(r.recovery.value).toBeUndefined();
  expect(r.error.value).toBe('');
});

it('配色数不改变四枚目标，原始需求只发送一次', async () => {
  const r = await setup();
  const prompt = '帮我生成三种配色的四枚太阳图标';
  r.fetch.mockResolvedValueOnce(stream(started(4), ...['a', 'b', 'c', 'd'].map(candidate), done('generate')));
  await r.submit({ ...create, prompt });
  expect(r.fetch).toHaveBeenCalledOnce();
  expect(r.fetch.mock.calls[0]![0]).toBe('/api/ai/chat');
  expect(r.body(0).prompt).toBe(prompt);
  expect(r.body(0).count).toBeUndefined();
  expect(r.progress.value).toContain('4/4');
  expect(r.recovery.value).toBeUndefined();
  expect(r.error.value).toBe('');
});

it.each([
  ['2 枚', 2, create.prompt], ['做三枚', 3, create.prompt], ['做两枚', 2, '生成24像素的太阳图标'],
] as const)('选项与文字回答沿用原需求，只提交一次 %s', async (answer, count, prompt) => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(...reply('几枚？'),
    data({ type: 'decision', decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }),
    done('reply'))).mockResolvedValueOnce(stream(started(count), candidate('1'), fail('output_limit')));
  await r.submit({ ...create, prompt });
  expect(r.fetch).toHaveBeenCalledOnce();
  expect(r.fetch.mock.calls[0]![0]).toBe('/api/ai/chat');
  expect(r.body(0)).not.toHaveProperty('count');
  expect(r.decision.value?.options).toHaveLength(4);
  const choice = answer === '2 枚' ? 1 : undefined;
  await Promise.all([r.submit({ ...create, prompt: answer }, choice), r.submit({ ...create, prompt: answer }, choice)]);
  expect(r.fetch).toHaveBeenCalledTimes(2);
  expect(r.body(1)).toMatchObject(choice === undefined ? { prompt, answer } : { prompt, count, command: 'choose-count' });
  if (choice === undefined) expect(r.body(1).count).toBeUndefined();
  expect(r.decision.value).toBeUndefined();
  expect(r.progress.value).toContain('1/' + count);
  expect(r.recovery.value).toMatchObject({ retained: ['1'], count });
});

it.each(['1 枚', '一枚就好。'])('接受推荐后用 %s 确认数量，沿用原方案和附加要求', async answer => {
  const r = await setup();
  const prompt = '好，就按你推荐的画吧，别加文字。';
  const messages = [
    { role: 'user' as const, content: '就亮灯的小屋吧，暖色的。可我有点担心它看上去像首页，你会怎么区分？' },
    { role: 'assistant' as const, content: '推荐用圆润小屋、亮窗、右下角对勾。要按这个方向生成吗？' },
  ];
  r.fetch.mockResolvedValueOnce(stream(...reply('这次想生成几枚图标？'),
    data({ type: 'decision', decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }),
    done('reply'))).mockResolvedValueOnce(stream(started(1), candidate('house'), done('generate')));
  await r.submit({ ...create, prompt, messages });
  expect(r.decision.value?.options).toHaveLength(4);
  const clicked = answer === '1 枚';
  await r.submit({ ...create, prompt: answer }, clicked ? 0 : undefined);
  expect(r.fetch.mock.calls.map(call => call[0])).toEqual(['/api/ai/chat', clicked ? '/api/ai/generate' : '/api/ai/chat']);
  expect(r.body(1)).toMatchObject(clicked ? { messages, prompt, command: 'choose-count', count: 1 } : { messages, prompt, answer });
  expect(r.decision.value).toBeUndefined();
  expect(r.progress.value).toContain('1/1');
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

it('截断后通过原链路只补缺项，多次断流也保留既有顺序', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(4), candidate('a'), candidate('b'), fail('output_limit')))
    .mockResolvedValueOnce(stream(started(4), candidate('a'), candidate('c'), fail('interrupted')))
    .mockResolvedValueOnce(stream(started(4), candidate('d'), done('generate')));
  await r.submit({ ...create, prompt: '生成四枚太阳' });
  expect(r.progress.value).toContain('2/4');
  await r.submit(r.recovery.value!);
  expect(r.body(1).retained).toEqual(['a', 'b']);
  await r.submit(r.recovery.value!);
  expect(r.body(2).retained).toEqual(['a', 'b', 'c']);
  expect(r.progress.value).toContain('4/4');
  expect(r.recovery.value).toBeUndefined();
  expect(r.error.value).toBe('');
});

it.each(['format', 'output_limit', 'rate_limit', 'balance', 'interrupted', 'context_limit', 'effort_incompatible', 'invalid'])(
  '异常终帧 %s 保留已收到的正文，不记成功，不重试', async code => {
    const r = await setup();
    r.fetch.mockResolvedValueOnce(stream(...reply('可读部分'), fail(code)));
    await r.submit({ ...create, prompt: '你好' });
    expect(r.receive).toHaveBeenCalledWith({ type: 'reply', text: '可读部分' });
    expect(r.onReply).not.toHaveBeenCalled();
    expect(r.message.value).toContain('未完成');
    expect(r.error.value).toBeTruthy();
    expect(r.fetch).toHaveBeenCalledOnce();
    expect(r.running.value).toBeUndefined();
  },
);

it.each(['reply', 'generate', 'edit'])('缺少对应结果时拒绝 %s 终帧', async mode => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(done(mode)));
  await r.submit(mode === 'edit' ? input : create);
  expect(r.error.value).toContain('格式');
  expect(r.onReply).not.toHaveBeenCalled();
  expect(r.propose).not.toHaveBeenCalled();
});

it('省略人称时连续调整范围、全角超限和零枚，最终仍使用最初方案和确认数量', async () => {
  const r = await setup();
  const prompt = '按推荐画，不加文字。';
  const messages = [{ role: 'assistant' as const, content: '夜读建议用台灯。' }];
  const ask = () => stream(...reply('想生成几枚图标？'), data({ type: 'decision',
    decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply'));
  for (const value of [prompt, '2 到 3 枚', '５枚', '0 枚']) {
    r.fetch.mockResolvedValueOnce(ask());
    await r.submit({ ...create, prompt: value, messages });
    expect(r.decision.value?.options).toHaveLength(4);
    expect(r.body(r.fetch.mock.calls.length - 1)).toMatchObject({ prompt, messages });
  }
  r.fetch.mockResolvedValueOnce(stream(started(1), candidate('lamp'), done('generate')));
  await r.submit({ ...create, prompt: '一枚就好。' });
  expect(r.fetch.mock.calls.map(call => call[0])).toEqual(Array(5).fill('/api/ai/chat'));
  expect(r.body(4)).toMatchObject({ prompt, messages, answer: '一枚就好。' });
  expect(r.decision.value).toBeUndefined();
});

it('提交时显示真实阶段，确认后连接前停止可重选，退出后旧请求不能带回选择或候选', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(...reply('几枚？'), data({ type: 'decision',
    decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply')));
  await r.submit(create);
  let late!: (response: Response) => void;
  r.fetch.mockImplementationOnce(() => new Promise<Response>(resolve => { late = resolve; }));
  const sending = r.submit({ ...create, prompt: '一枚就好。' });
  expect(r.phase.value).toBe('正在检查服务状态');
  await vi.waitFor(() => expect(r.phase.value).toBe('正在发送请求'));
  await r.submit({ ...create, prompt: '再来一次' });
  expect(r.fetch).toHaveBeenCalledTimes(2);
  r.stop();
  expect(r.phase.value).toBe('');
  expect(r.decision.value?.request.prompt).toBe(create.prompt);
  r.cancel();
  r.resetTurn();
  r.fetch.mockResolvedValueOnce(stream(...reply('新会话'), done('reply')));
  await r.submit({ ...create, prompt: '你好' });
  late(stream(started(1), candidate('old'), done('generate')));
  await sending;
  expect(r.decision.value).toBeUndefined();
  expect(r.recovery.value).toBeUndefined();
  expect(r.progress.value).toBe('');
  expect(r.onReply).toHaveBeenLastCalledWith('新会话');
  expect(r.receive.mock.calls.some(([event]) => event.type === 'candidate')).toBe(false);
});

it('同名文字仍走模型判断，不能冒充点选或沿用旧数量', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('几枚？'),
    data({ type: 'decision', decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply')))
    .mockResolvedValueOnce(stream(started(0), started(2), candidate('a'), candidate('b'), done('generate')));
  await r.submit(create);
  await r.submit({ ...create, prompt: '2 枚' });
  expect(r.body(1)).toMatchObject({ prompt: create.prompt, answer: '2 枚' });
  expect(r.body(1)).not.toHaveProperty('command');
  expect(r.body(1)).not.toHaveProperty('count');
  expect(r.progress.value).toContain('2/2');
  expect(r.recovery.value).toBeUndefined();
});

it.each(['确认生成', '取消', '文字'])('原批次替换需要明确按钮，保留真实原题 %s', async mode => {
  const r = await setup();
  const input = { ...create, replacePending: true, prompt: '画一枚星星' };
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('确认替换吗？'),
    data({ type: 'decision', decision: { kind: 'replace', options: ['确认生成', '取消'], count: 1 } }), done('reply')));
  await r.submit(input);
  expect(r.progress.value).toBe('');
  expect(r.decision.value?.kind).toBe('replace');
  if (mode === '取消') {
    await r.submit({ ...input, prompt: mode }, 1);
    expect(r.fetch).toHaveBeenCalledOnce();
    expect(r.decision.value).toBeUndefined();
  } else if (mode === '文字') {
    r.fetch.mockResolvedValueOnce(stream(started(0), started(1), candidate('unconfirmed'), done('generate')));
    await r.submit({ ...input, prompt: '确认生成' });
    expect(r.body(1)).not.toHaveProperty('command');
    expect(r.error.value).not.toBe('');
    expect(r.receive.mock.calls.some(([item]) => item.type === 'candidate')).toBe(false);
    expect(r.recovery.value).toBeUndefined();
  } else {
    r.fetch.mockResolvedValueOnce(stream(started(1), candidate('star'), done('generate')));
    await r.submit({ ...input, prompt: mode }, 0);
    expect(r.body(1)).toMatchObject({ command: 'replace', count: 1, prompt: input.prompt, replacePending: false });
    expect(r.progress.value).toContain('1/1');
  }
});

it.each([create, input])('能力说明和判断失败都不产生补缺或编辑提案 %#', async context => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('仅支持 SVG 图标'), done('reply')))
    .mockResolvedValueOnce(stream(started(0), fail('format')));
  const prompt = '请生成一张普通照片，不要图标。';
  await r.submit({ ...context, prompt });
  expect(r.onReply).toHaveBeenCalledOnce();
  expect(r.body(0).prompt).toBe(prompt);
  expect(r.error.value).toBe('');
  await r.submit({ ...context, prompt: '换个话题' });
  expect(r.error.value).toContain('格式');
  expect(r.propose).not.toHaveBeenCalled();
  expect(r.recovery.value).toBeUndefined();
  expect(r.progress.value).toBe('');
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
  await r.submit(create);
  expect(r.body(0)).not.toHaveProperty('debug');
  expect(r.logs.value).toEqual([]);
  r.debug.value = true;
  await r.submit({ ...create, prompt: '业界有哪些方案》' });
  expect(r.error.value).toContain('格式');
  expect(r.body(1).debug).toBe(true);
  expect(r.logs.value[0]).toMatchObject({ sequence: 1, model: 'model', outcome: 'format', http: 200,
    steps: [{ issue: 'json_syntax', position: 5, outputTokens: 466, stop: 'end_turn' }] });
  await r.submit({ ...create, prompt: '业界有哪些方案？' });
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
  await r.submit(create);
  expect(r.logs.value.map(row => row.outcome)).toEqual(['output_limit', 'network']);
  expect(JSON.stringify(r.logs.value)).not.toContain('PRIVATE');
  r.clearLogs();
  expect(r.logs.value).toHaveLength(0);
  await r.submit(create);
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
  await r.submit(create);
  expect(r.logs.value[0]?.steps).toEqual([]);
  expect(JSON.stringify(r.logs.value)).not.toContain('PRIVATE');
  expect(r.recovery.value).toBeUndefined();
});

it('停止时保留本次状态，迟到诊断不能进入关闭后重开的面板', async () => {
  const r = await setup();
  r.debug.value = true;
  let late!: (response: Response) => void;
  r.fetch.mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
  const task = r.submit(create);
  await vi.waitFor(() => expect(r.fetch).toHaveBeenCalledOnce());
  r.stop();
  expect(r.logs.value[0]?.outcome).toBe('cancelled');
  r.debug.value = false;
  r.debug.value = true;
  late(stream(started(0), debugStep(), fail('format')));
  await task;
  expect(r.logs.value).toEqual([]);
});

const debugOutput = (value: string, extra: object = {}) => ({
  ...data({ type: 'debug-output', output: { state: 'available', call: 1, task: 'chat', chunks: [value], ...extra } }),
  transient: true,
});

it('原文在失败后仍可查看，独立于聊天、消息历史、持久诊断，关闭后释放', async () => {
  const r = await setup();
  const raw = '<img src="NO_LOAD">\r\n**PRIVATE**\\';
  const storage = { setItem: vi.fn(), getItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  r.fetch.mockResolvedValueOnce(stream(started(0), debugOutput(raw), fail('format')))
    .mockResolvedValueOnce(stream(started(0), debugOutput(raw), fail('format')));
  await r.submit(create);
  expect(r.body(0)).not.toHaveProperty('debugOutput');
  expect(r.logs.value).toEqual([]);
  r.debug.value = true;
  await r.submit(create);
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
  await r.submit(create);
  const log = r.logs.value[0]!;
  expect(log.outputs).toEqual([{ state: 'available', call: 1, task: 'chat', chunks: ['ok'] }]);
  const auth = useAuthStore();
  auth.user = { id: 'new-account' } as NonNullable<typeof auth.user>;
  expect(log.outputs).toEqual([]);
  r.debug.value = true;
  r.fetch.mockResolvedValueOnce(stream(started(0), debugOutput('output'), fail('format')));
  await r.submit(create);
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
  const task = r.submit(create);
  await vi.waitFor(() => expect(r.fetch).toHaveBeenCalledOnce());
  r.debug.value = false;
  r.debug.value = true;
  late(stream(started(0), debugOutput('PRIVATE'), ...reply('正常聊天'), done('reply')));
  await task;
  expect(r.onReply).toHaveBeenCalledWith('正常聊天');
  expect(r.logs.value).toEqual([]);
});

it.each(['new', 'latest'] as const)('QA07-09 多次澄清后绑定最新太阳主题，点选和文字均不夹带星星 %s', async context => {
  for (const button of [true, false]) {
    const r = await setup();
    const star = '生成五枚星星图标';
    const sun = '生成24像素的太阳图标';
    const ask = (mode?: string) => stream(started(0), ...reply('这次几枚？'),
      data({ type: 'decision', decision: { kind: 'count', context: mode, options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply'));
    r.fetch.mockResolvedValueOnce(ask()).mockResolvedValueOnce(ask('continue')).mockResolvedValueOnce(ask(context))
      .mockResolvedValueOnce(stream(started(0), started(2), candidate('a'), fail('output_limit')))
      .mockResolvedValueOnce(stream(started(2), candidate('b'), done('generate')));
    await r.submit({ ...create, prompt: star });
    const messages = [{ role: 'user' as const, content: star }, { role: 'assistant' as const, content: '几枚？' }];
    await r.submit({ ...create, prompt: '两到三枚', messages });
    expect(r.decision.value?.request.prompt).toBe(star);
    await r.submit({ ...create, prompt: sun, messages });
    expect(r.decision.value?.request.prompt).toBe(sun);
    await r.submit({ ...create, prompt: button ? '2 枚' : '两枚。', messages }, button ? 1 : undefined);
    expect(r.body(3)).toMatchObject(button ? { prompt: sun, count: 2, command: 'choose-count' } : { prompt: sun, answer: '两枚。' });
    expect(JSON.stringify(r.body(3))).not.toContain('星星');
    await r.submit(r.recovery.value!);
    expect(r.body(4)).toMatchObject({ command: 'recover', count: 2, retained: ['a'], prompt: sun });
    expect(JSON.stringify(r.body(4))).not.toContain('星星');
    expect(r.progress.value).toContain('2/2');
  }
});

it('QA07-10 零成果首段超时无静默重发，仅手动逐枚恢复，原总数不变', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(2), fail('first_text_timeout')))
    .mockResolvedValueOnce(stream(started(2), candidate('first'), fail('incomplete')))
    .mockResolvedValueOnce(stream(started(2), candidate('next'), done('generate')));
  await r.submit({ ...create, prompt: '两枚图标，每枚各三架飞机。' });
  expect(r.error.value).toContain('25 秒');
  expect(r.fetch).toHaveBeenCalledTimes(1);
  expect(r.recovery.value).toMatchObject({ count: 2, singleRecovery: true });
  await r.submit(r.recovery.value!);
  expect(r.error.value).toBe('');
  expect(r.message.value).toContain('本次已补齐 1 枚');
  expect(r.progress.value).toContain('1/2');
  await r.submit(r.recovery.value!);
  expect(r.body(2)).toMatchObject({ count: 2, retained: ['first'], singleRecovery: true });
  expect(r.progress.value).toContain('2/2');
});

it('逐枚规则回传补缺，输入、渠道消息、停止与流前拦截均有独立证据，切换后清理', async () => {
  const r = await setup();
  r.debug.value = true;
  const request = { model: 'unit', task: 'generate', call: 1, messages: [{ role: 'user', content: '本次要求' }],
    stream: true, outputField: 'max_tokens', budget: 16384 };
  const check = { source: 'candidate', index: 0, call: 1, rule: 'bounds', actual: 25, min: 0, max: 24 };
  const transient = (value: object) => ({ ...data(value), transient: true });
  // 渠道拒绝额度后调低重发，同一次调用只留最后一份请求。
  r.fetch.mockResolvedValueOnce(stream(started(1), transient({ type: 'debug-request', request: { ...request, budget: 262144 } }),
    transient({ type: 'debug-request', request }),
    transient({ type: 'debug-check', check }), data({ type: 'rejected', rule: 'bounds' }), fail('invalid')))
    .mockResolvedValueOnce(Response.json({ error: { code: 'AI_PROVIDER_ERROR', message: '已拦截', details: {
      reason: 'output_limit', debug: { phase: 'result', at: 2, limitSource: 'output_plan', outputLimit: 100,
        modelCalls: 0, generationCalls: 0, accepted: 0, rejected: 0, requested: 0, frames: 0 },
    } } }, { status: 502 }));
  await r.submit(create);
  const first = r.logs.value[0]!;
  expect(first.requests).toEqual([request]);
  expect(first.checks).toEqual([check]);
  expect(r.submitted.value.get(first.sequence)).toBe(create.prompt);
  await r.submit(r.recovery.value!);
  expect(r.body(1).repairRules).toEqual(['bounds']);
  expect(r.logs.value[0]).toMatchObject({ source: 'recover', outcome: 'output_limit',
    steps: [{ limitSource: 'output_plan', modelCalls: 0 }] });
  expect(first.outcome).toBe('invalid');
  expect(JSON.stringify(r.chat.value?.messages)).not.toContain('本次要求');
  r.debug.value = false;
  expect(first.requests).toHaveLength(0);
  expect(r.submitted.value.size).toBe(0);
});

it.each(['empty_output', 'candidate_action'])('QA07-11 长聊只绑定选中的建议，%s 单次失败后手动按枚补齐', async reason => {
  const r = await setup();
  r.debug.value = true;
  const messages = ['照片', '视频', '推荐夜航纸飞机'].flatMap(content => [
    { role: 'user' as const, content }, { role: 'assistant' as const, content: content + '答复' },
  ]);
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('选择数量'), data({ type: 'decision',
    decision: { kind: 'count', historyTurns: 1, options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply')))
    .mockResolvedValueOnce(stream(started(0), started(2), fail(reason)))
    .mockResolvedValueOnce(stream(started(2), candidate('first'), fail('incomplete')))
    .mockResolvedValueOnce(stream(started(2), candidate('second'), done('generate')));
  await r.submit({ ...create, prompt: '按推荐画，不加文字。', messages });
  expect(r.decision.value?.request.messages).toEqual(messages.slice(-2));
  await r.submit({ ...create, prompt: '两枚。', messages });
  expect(r.fetch).toHaveBeenCalledTimes(2);
  expect(r.error.value).toContain(reason === 'empty_output' ? '没有收到候选正文' : '其他动作');
  expect(r.recovery.value).toMatchObject({ singleRecovery: true, count: 2, retained: [], messages: messages.slice(-2) });
  await r.submit(r.recovery.value!);
  await r.submit(r.recovery.value!);
  expect(r.body(3)).toMatchObject({ retained: ['first'], prompt: '按推荐画，不加文字。', answer: '两枚。', messages: messages.slice(-2) });
  expect(r.logs.value.map(row => row.outcome)).toEqual(['success', 'incomplete', reason, 'success']);
});

it('摘要和用量为瞬时数据，答数和恢复沿用整理后上下文，不再压缩同一段', async () => {
  const r = await setup();
  const memory = { through: 0, pins: [] };
  const messages = Array.from({ length: 16 }, (_, i) => ({
    role: i % 2 ? 'assistant' as const : 'user' as const, content: '轮次' + i,
  }));
  const next = { through: 4, pins: [{ turn: 1, text: '轮次0' }], summary: '已整理早期方案' };
  const transient = (value: object) => ({ ...data(value), transient: true });
  r.fetch.mockResolvedValueOnce(stream(transient({ type: 'compressing' }),
    transient({ type: 'usage', usage: { call: 1, task: 'summary', estimatedInput: 300, reserve: 1200, input: 30, cacheRead: 20, cacheWrite: 0, noCache: 10 } }),
    transient({ type: 'memory', memory: next, drop: 8 }), started(0), ...reply('要几枚？'),
    data({ type: 'decision', decision: { kind: 'count', historyTurns: 8, options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply')))
    .mockResolvedValueOnce(stream(started(2), candidate('A'), fail('idle_timeout')))
    .mockResolvedValueOnce(stream(started(2), candidate('B'), done('generate')));
  await r.submit({ ...create, messages, memory });
  expect(r.receive.mock.calls.some(([e]) => e.type === 'memory')).toBe(true);
  expect(r.receive.mock.calls.some(([e]) => e.type === 'usage' && e.usage.cacheRead === 20 && e.usage.cacheWrite === 0)).toBe(true);
  expect(JSON.stringify(r.chat.value?.messages)).not.toContain('已整理早期方案');
  await r.submit({ ...create, prompt: '2 枚' }, 1);
  expect(r.body(1)).toMatchObject({ command: 'choose-count', memory: next, messages: messages.slice(8), boundTurns: 8 });
  await r.submit(r.recovery.value!);
  expect(r.body(2)).toMatchObject({ command: 'recover', memory: next, messages: messages.slice(8), retained: ['A'] });
  expect(r.progress.value).toContain('2/2');
});

const pendingSun = {
  ...create, prompt: '生成三种配色的太阳图标。',
  memory: { through: 1, pins: [], summary: '太阳摘要' },
  messages: [{ role: 'user' as const, content: '太阳原稿' }, { role: 'assistant' as const, content: '太阳参考' }],
};
const pendingCount = (context?: string, historyTurns?: number) => stream(started(0), ...reply('这次几枚？'),
  data({ type: 'decision', decision: { kind: 'count', context, historyTurns, options: ['1 枚', '2 枚', '3 枚', '4 枚'] } }), done('reply'));

it.each(['new', 'continue', 'refine'])('QA07-09 范围再超限，待画标题、按钮及补缺共用主题 %s', async mode => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(pendingCount(undefined, 1)).mockResolvedValueOnce(pendingCount('continue'))
    .mockResolvedValueOnce(pendingCount(mode, mode === 'new' ? 0 : undefined))
    .mockResolvedValueOnce(stream(started(2), candidate('A'), fail('output_limit')))
    .mockResolvedValueOnce(stream(started(2), candidate('B'), done('generate')));
  await r.submit(pendingSun);
  await r.submit({ ...create, prompt: '两至四枚吧。' });
  expect(r.decision.value?.request).toMatchObject({ ...pendingSun, boundTurns: 1 });
  const prompt = mode === 'new' ? '生成五枚星星图标' : mode === 'refine' ? '改为五枚，线宽 2px' : '改成五枚吧';
  await r.submit({ ...create, prompt });
  const expected = mode === 'new' ? prompt : mode === 'refine' ? pendingSun.prompt + '\n' + prompt : pendingSun.prompt;
  expect(r.decision.value?.request.prompt).toBe(expected);
  await r.submit({ ...pendingSun, prompt: '2 枚' }, 1);
  await r.submit(r.recovery.value!);
  for (const index of [3, 4]) {
    const body = r.body(index);
    expect(body).toMatchObject({ prompt: expected, command: index === 3 ? 'choose-count' : 'recover', count: 2,
      boundTurns: mode === 'new' ? 0 : 1 });
    expect(body).not.toHaveProperty('answer');
    if (mode === 'new') expect(JSON.stringify(body)).not.toContain('太阳');
    else expect(body).toMatchObject({ memory: pendingSun.memory, messages: pendingSun.messages });
  }
});

it.each([true, false])('QA07-09 文字直接换题后确认替换和补缺不回退到旧题 replace=%s', async replacePending => {
  const r = await setup();
  const prompt = '改画两枚星星';
  r.fetch.mockResolvedValueOnce(pendingCount(undefined, 1));
  if (replacePending) r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('确认？'),
    data({ type: 'decision', decision: { kind: 'replace', context: 'new', historyTurns: 0, count: 2, options: ['确认生成', '取消'] } }), done('reply')));
  r.fetch.mockResolvedValueOnce(stream(data({ type: 'started', target: 2, context: 'new', historyTurns: 0 }), candidate('A'), fail('output_limit')))
    .mockResolvedValueOnce(stream(started(2), candidate('B'), done('generate')));
  await r.submit({ ...pendingSun, replacePending });
  await r.submit({ ...create, prompt });
  if (replacePending) {
    await r.submit({ ...create, prompt: '确认生成' }, 0);
    expect(r.body(2)).toMatchObject({ command: 'replace', count: 2, prompt });
    expect(JSON.stringify(r.body(2))).not.toContain('太阳');
  }
  await r.submit(r.recovery.value!);
  const body = r.body(replacePending ? 3 : 2);
  expect(body).toMatchObject({ command: 'recover', count: 2, retained: ['A'], prompt });
  expect(JSON.stringify(body)).not.toContain('太阳');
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
const progressed = (elapsed: number, writing?: boolean) =>
  ({ type: 'data-rinova', transient: true, data: { type: 'progress', elapsed, writing } });

it('停止时仍在进行的思考按已停止归档，失败码不留到下一轮', async () => {
  const r = await setup();
  const live = open(started(0), data({ type: 'process', process: thought('running') }));
  r.fetch.mockResolvedValueOnce(live.response);
  const task = r.submit(create);
  await vi.waitFor(() => expect(r.blocks.value).toHaveLength(1));
  expect(r.blocks.value[0]).toMatchObject({ type: 'process', process: { state: 'running' }, since: expect.any(Number) });
  r.stop();
  expect(r.failure.value).toBe('');
  expect(r.takeBlocks()).toMatchObject([{ process: { state: 'stopped', elapsed: expect.any(Number) } }]);
  live.end();
  await task;
  r.fetch.mockResolvedValueOnce(stream(fail('context_limit')));
  await r.submit(create);
  expect(r.failure.value).toBe('context_limit');
  expect(r.error.value).toContain('容量');
  r.fetch.mockResolvedValueOnce(stream(started(0), ...reply('好'), done('reply')));
  await r.submit(create);
  expect(r.failure.value).toBe('');
});

it('还没有内容时照实说明，等久了给出办法，收到正文后才说正在接收', async () => {
  const r = await setup();
  const live = open(started(0));
  r.fetch.mockResolvedValueOnce(live.response);
  const now = vi.spyOn(performance, 'now');
  const task = r.submit(create);
  await vi.waitFor(() => expect(r.phase.value).toBe('正在理解请求'));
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
  expect(r.onReply).toHaveBeenCalledExactlyOnceWith('可以');
});

it('全部完成后不再显示还缺 0 枚', async () => {
  const r = await setup();
  r.fetch.mockResolvedValueOnce(stream(started(2), candidate('a'), fail('incomplete')))
    .mockResolvedValueOnce(stream(started(2), candidate('b'), done('generate')));
  await r.submit({ ...create, count: 2 });
  expect(r.progress.value).toBe('已完成 1/2，还缺 1 枚');
  await r.submit(r.recovery.value!);
  expect(r.progress.value).toBe('已完成 2/2');
});

it('换了要画的内容但仍要参考前文时，重试和补缺继续带上那几轮对话', async () => {
  const r = await setup();
  const messages = ['推荐两个方案', '一、热气。二、杯盖。', '第二个好', '好的'].map((content, i) =>
    ({ role: i % 2 ? 'assistant' as const : 'user' as const, content }));
  const memory = { through: 0, pins: [] };
  r.fetch.mockResolvedValueOnce(pendingCount())
    .mockResolvedValueOnce(stream(data({ type: 'started', target: 2, context: 'new', historyTurns: 1 }), candidate('a'), fail('incomplete')));
  await r.submit({ ...create, messages, memory });
  await r.submit({ ...create, prompt: '改成按第二个方案画咖啡杯，2 枚', messages, memory });
  expect(r.recovery.value).toMatchObject({ prompt: '改成按第二个方案画咖啡杯，2 枚', boundTurns: 1, messages: messages.slice(-2), memory });
});
