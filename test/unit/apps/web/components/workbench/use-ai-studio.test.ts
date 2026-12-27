import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope } from 'vue';
import type { AiChoice, AiConversationDetail, AiConversationIcon, AiConversationMessage, AiConversationSummary, AiConversationSync } from '@rinova/shared';
import { useAuthStore } from '@src/web/stores/auth';
import { aiApi } from '@src/web/api/ai';
import { aiConversationsApi } from '@src/web/api/ai-conversations';
import { ApiError } from '@src/web/api/client';
import { useAiStudio } from '@src/web/components/workbench/use-ai-studio';

const model: AiChoice = {
  model: 'model', key: 'key', connectionId: 'test', connectionName: '连接', mode: 'cloud', provider: 'openai',
  displayName: '图标模型', initial: null, reasoningEfforts: [],
};
const summary = (id: string, extra: Partial<AiConversationSummary> = {}): AiConversationSummary => ({
  id, projectId: 'p', title: '对话' + id, status: 'active', iconCount: 0, running: false, createdAt: 1, updatedAt: 1, ...extra,
});
const user = (turn: number, content: string): AiConversationMessage => ({
  id: 'u' + turn, seq: turn * 2 - 1, turn, role: 'user', status: 'done', content, createdAt: turn,
});
const assistant = (turn: number, extra: Partial<AiConversationMessage> = {}): AiConversationMessage => ({
  id: 'a' + turn, seq: turn * 2, turn, role: 'assistant', status: 'done', content: '', createdAt: turn, ...extra,
});
const icon = (id: string, extra: Partial<AiConversationIcon> = {}): AiConversationIcon => ({
  id, messageId: 'a1', code: id.toUpperCase(), kind: 'original', parentId: null, name: '图标' + id, slug: id, note: '', topic: '',
  svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 4L20 4"/></svg>',
  tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 1, ...extra,
});
const detail = (id: string, extra: Partial<AiConversationDetail> = {}): AiConversationDetail => ({
  conversation: summary(id), messages: [user(1, '画灯塔'), assistant(1, { target: 1 })], icons: [icon('i1')], memory: { through: 0, pins: [] }, ...extra,
});

const data = (event: object) => ({ type: 'data-rinova', transient: true, data: event });
const sync = (value: AiConversationSync) => data({ type: 'sync', ...value });
const done = { type: 'finish', finishReason: 'stop', messageMetadata: { type: 'done', mode: 'generate', rejectedCount: 0 } };
const headers = { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' };
const encode = (chunk: object) => new TextEncoder().encode('data: ' + JSON.stringify(chunk) + '\n\n');
// 逐段推送的响应，用来核对进行中的状态。
function live() {
  let push!: (...chunks: object[]) => void;
  let end!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (...rows) => rows.forEach(row => c.enqueue(encode(row)));
      end = () => c.close();
    },
  });
  push({ type: 'start', messageId: 'unit' });
  return { push, end, response: new Response(body, { headers }) };
}

let scope: ReturnType<typeof effectScope>;
let storage: Map<string, string>;
let fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;
const api = {
  list: vi.spyOn(aiConversationsApi, 'list'), detail: vi.spyOn(aiConversationsApi, 'detail'), setArchived: vi.spyOn(aiConversationsApi, 'setArchived'),
  remove: vi.spyOn(aiConversationsApi, 'remove'), tune: vi.spyOn(aiConversationsApi, 'tune'), commit: vi.spyOn(aiConversationsApi, 'commit'),
};
beforeEach(() => {
  setActivePinia(createPinia());
  const auth = useAuthStore();
  auth.user = { id: 'me' } as NonNullable<typeof auth.user>;
  scope = effectScope();
  storage = new Map();
  fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('window', { setInterval, clearInterval });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.spyOn(aiApi, 'getStatus').mockResolvedValue({ ...model, enabled: true, models: [model], defaultKey: model.key });
  for (const spy of Object.values(api)) spy.mockReset();
  api.list.mockResolvedValue([]);
  api.detail.mockImplementation(async (_project, id) => detail(id));
});
afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

const body = (i: number) => JSON.parse(String(fetch.mock.calls[i]![1]!.body));
async function setup(list: AiConversationSummary[] = []) {
  api.list.mockResolvedValue(list);
  const studio = scope.run(() => useAiStudio('p'))!;
  await studio.start();
  await vi.waitFor(() => expect(studio.request.model).toBeTruthy());
  return studio;
}

describe('打开与恢复', () => {
  it('首次进入是空白新对话，不提前写入列表，也不会反复新建', async () => {
    const studio = await setup();
    const id = studio.openId;
    expect([studio.listState, studio.list, studio.messages, studio.state]).toEqual(['ready', [], [], 'ready']);
    await studio.create();
    expect(studio.openId).toBe(id);
    expect(storage.size).toBe(0);
    expect(studio.dirty).toBe(false);
  });

  it('刷新后回到上次的对话并提示已恢复，编号按用户和项目分开记', async () => {
    storage.set('rinova:ai:conversation:' + JSON.stringify(['me', 'p']), 'c1');
    storage.set('rinova:ai:conversation:' + JSON.stringify(['someone', 'p']), 'c2');
    const studio = await setup([summary('c1'), summary('c2')]);
    expect([studio.openId, studio.restored, studio.state]).toEqual(['c1', true, 'ready']);
    expect(studio.messages).toHaveLength(2);
    expect(studio.icons.map(item => item.id)).toEqual(['i1']);
  });

  it('记下的对话已经不在时从新对话开始，不报错', async () => {
    storage.set('rinova:ai:conversation:' + JSON.stringify(['me', 'p']), 'gone');
    const studio = await setup([summary('c1')]);
    expect([studio.conversation, studio.restored, studio.problem]).toEqual([undefined, false, undefined]);
    expect(api.detail).not.toHaveBeenCalled();
  });

  it('列表读取失败可以重试，内容读取失败保留在原对话并可重新读取', async () => {
    api.list.mockRejectedValueOnce(new Error('offline'));
    const studio = scope.run(() => useAiStudio('p'))!;
    await studio.start();
    expect(studio.listState).toBe('failed');
    api.list.mockResolvedValue([summary('c1')]);
    await studio.loadList();
    expect(studio.listState).toBe('ready');
    api.detail.mockRejectedValueOnce(new Error('offline'));
    await studio.open('c1');
    expect([studio.openId, studio.state]).toEqual(['c1', 'failed']);
    await studio.open('c1');
    expect([studio.state, studio.messages.length]).toEqual(['ready', 2]);
  });

  it('打开时发现对话已被删除，移出列表并回到新对话', async () => {
    const studio = await setup([summary('c1')]);
    api.detail.mockRejectedValueOnce(new ApiError(404, 'AI_CONVERSATION_NOT_FOUND', '不存在'));
    await studio.open('c1');
    expect(studio.list).toEqual([]);
    expect(studio.conversation).toBeUndefined();
    expect(studio.problem).toMatchObject({ id: studio.openId, text: expect.stringContaining('已被删除') });
  });

  it('发送时发现对话在别处被删除，刚写的话带到新对话，不会丢失', async () => {
    const studio = await setup([summary('c1')]);
    await studio.open('c1');
    const gone = { error: { code: 'AI_CONVERSATION_NOT_FOUND', message: 'AI_CONVERSATION_NOT_FOUND' } };
    fetch.mockResolvedValueOnce(Response.json(gone, { status: 404 }));
    api.detail.mockRejectedValueOnce(new ApiError(404, 'AI_CONVERSATION_NOT_FOUND', '不存在'));
    studio.draft = '再画一个灯塔';
    await studio.send();
    expect([studio.conversation, studio.messages, studio.draft]).toEqual([undefined, [], '再画一个灯塔']);
    expect(studio.openId).not.toBe('c1');
    expect(studio.problem?.text).toContain('已被删除');
    expect(studio.ready).toBe(true);
  });

  it('连续切换只采用最后一次读取的内容', async () => {
    const studio = await setup([summary('c1'), summary('c2')]);
    let late!: (value: AiConversationDetail) => void;
    api.detail.mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
    const first = studio.open('c1');
    await vi.waitFor(() => expect(api.detail).toHaveBeenCalledOnce());
    await studio.open('c2');
    late(detail('c1', { icons: [icon('stale')] }));
    await first;
    expect(studio.openId).toBe('c2');
    expect(studio.icons.map(item => item.id)).toEqual(['i1']);
  });
});

describe('切换对话', () => {
  it('关注、对比、待入选择和风格不带到别的对话，未发送的文字各自保留', async () => {
    const studio = await setup([summary('c1'), summary('c2')]);
    await studio.open('c1');
    studio.view.focusId = 'i1';
    studio.toggleCompare('i1');
    studio.togglePick('i1');
    studio.view.style = '圆润';
    studio.dark = true;
    studio.draft = '还没发出去';
    await studio.open('c2');
    expect(studio.view).toMatchObject({ focusId: undefined, compareIds: [], pickIds: [], style: '' });
    // 底色是查看习惯，不属于某一段对话。
    expect(studio.dark).toBe(true);
    expect([studio.draft, studio.dirty]).toEqual(['', true]);
    await studio.open('c1');
    expect(studio.draft).toBe('还没发出去');
    expect(studio.view.pickIds).toEqual([]);
  });

  it('对比最多 4 个，超出时不加入并告知调用方，已入稿的不能再勾选', async () => {
    const studio = await setup([summary('c1')]);
    api.detail.mockResolvedValue(detail('c1', { icons: ['i1', 'i2', 'i3', 'i4', 'i5'].map(id => icon(id, id === 'i5' ? { committedIconId: 'x' } : {})) }));
    await studio.open('c1');
    expect(['i1', 'i2', 'i3', 'i4', 'i5'].map(id => studio.toggleCompare(id))).toEqual([true, true, true, true, false]);
    expect(studio.view.compareIds).toEqual(['i1', 'i2', 'i3', 'i4']);
    expect(studio.toggleCompare('i1')).toBe(true);
    expect(studio.toggleCompare('i5')).toBe(true);
    studio.togglePick('i5');
    studio.togglePick('i2');
    expect(studio.view.pickIds).toEqual(['i2']);
  });
});

describe('发送与停止', () => {
  it('先显示用户的话，落库后换成正式记录，结束时更新列表并允许继续发送', async () => {
    const studio = await setup();
    const id = studio.openId;
    const stream = live();
    fetch.mockResolvedValueOnce(stream.response);
    studio.draft = '  画灯塔 ';
    studio.view.style = '圆润';
    studio.view.referenceId = 'draft-1';
    const sending = studio.send();
    expect([studio.draft, studio.working, studio.ready]).toEqual(['', true, false]);
    expect(studio.outgoing).toMatchObject({ content: '画灯塔', turn: 1, role: 'user' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(body(0)).toEqual({ projectId: 'p', conversationId: id, prompt: '画灯塔', style: '圆润', referenceIconId: 'draft-1', modelKey: 'key' });
    stream.push(sync({ conversation: summary(id, { running: true }), messages: [user(1, '画灯塔'), assistant(1, { status: 'running', target: 1 })] }));
    await vi.waitFor(() => expect(studio.messages).toHaveLength(2));
    expect(studio.outgoing).toBeUndefined();
    expect(studio.list.map(item => item.id)).toEqual([id]);
    expect([...storage.values()]).toEqual([id]);
    stream.push(sync({ conversation: summary(id, { iconCount: 1 }), messages: [assistant(1, { target: 1 })], icons: [icon('i1')] }), done);
    stream.end();
    await sending;
    expect([studio.working, studio.ready, studio.icons.length]).toEqual([false, true, 1]);
    // 正常结束不必再读一遍。
    expect(api.detail).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(live().response);
    studio.view.focusId = 'i1';
    studio.toggleCompare('i1');
    void studio.send('再来一个');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    // 风格和参考只随首条消息发送，之后只说明正在看什么。
    expect(body(1)).toEqual({ projectId: 'p', conversationId: id, prompt: '再来一个', focusIconId: 'i1', compareIconIds: ['i1'], modelKey: 'key' });
  });

  it('没有受理时把话还给输入栏，写了新内容就放到找回位置，不留下空消息', async () => {
    const studio = await setup();
    fetch.mockImplementation(async () => Response.json({ error: { code: 'AI_CONVERSATION_BUSY', message: 'AI_CONVERSATION_BUSY' } }, { status: 409 }));
    studio.draft = '画灯塔';
    await studio.send();
    expect([studio.draft, studio.outgoing, studio.messages]).toEqual(['画灯塔', undefined, []]);
    expect(studio.problem?.text).toContain('正在处理');
    const sending = studio.send();
    studio.draft = '新的想法';
    await sending;
    expect([studio.draft, studio.view.recall]).toEqual(['新的想法', '画灯塔']);
  });

  it('停止后立即显示已停止，保留已画好的图标，原话可以找回', async () => {
    const studio = await setup();
    const id = studio.openId;
    const stream = live();
    fetch.mockResolvedValueOnce(stream.response);
    const running = summary(id, { running: true, iconCount: 1 });
    api.detail.mockResolvedValue(detail(id, { conversation: summary(id, { iconCount: 1 }), messages: [user(1, '画两个灯塔'), assistant(1, { status: 'stopped', target: 2, resumable: true })] }));
    studio.draft = '画两个灯塔';
    const sending = studio.send();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    stream.push(sync({ conversation: running, messages: [user(1, '画两个灯塔'), assistant(1, { status: 'running', target: 2 })], icons: [icon('i1')] }));
    await vi.waitFor(() => expect(studio.icons).toHaveLength(1));
    studio.stop();
    await sending;
    expect(studio.messages[1]).toMatchObject({ status: 'stopped', resumable: true });
    expect([studio.working, studio.icons.length, studio.view.recall]).toEqual([false, 1, '画两个灯塔']);
    expect(studio.list[0]).toMatchObject({ running: false });
  });

  it('处理中切到别的对话时继续画，结果只进原对话，别处不能同时发送', async () => {
    const studio = await setup([summary('c2')]);
    const id = studio.openId;
    const stream = live();
    fetch.mockResolvedValueOnce(stream.response);
    studio.draft = '画灯塔';
    const sending = studio.send();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    stream.push(sync({ conversation: summary(id, { running: true, updatedAt: 5 }), messages: [user(1, '画灯塔'), assistant(1, { status: 'running', target: 1 })] }));
    await vi.waitFor(() => expect(studio.list).toHaveLength(2));
    await studio.open('c2');
    expect([studio.working, studio.elsewhere, studio.ready]).toEqual([false, id, false]);
    await studio.send('不会发出');
    expect(fetch).toHaveBeenCalledOnce();
    stream.push(sync({ conversation: summary(id, { iconCount: 1, updatedAt: 6 }), icons: [icon('late')] }), done);
    stream.end();
    await sending;
    expect(studio.icons.map(item => item.id)).toEqual(['i1']);
    expect(studio.list.find(item => item.id === id)).toMatchObject({ iconCount: 1, running: false });
    expect([studio.elsewhere, studio.ready]).toEqual([undefined, true]);
  });

  it('连接中断按失败显示，随后以库中的结果为准', async () => {
    const studio = await setup();
    const id = studio.openId;
    const stream = live();
    fetch.mockResolvedValueOnce(stream.response);
    let settle!: (value: AiConversationDetail) => void;
    api.detail.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const sending = studio.send('画灯塔');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    stream.push(sync({ conversation: summary(id, { running: true }), messages: [user(1, '画灯塔'), assistant(1, { status: 'running', target: 1 })] }));
    await vi.waitFor(() => expect(studio.messages).toHaveLength(2));
    stream.end();
    await vi.waitFor(() => expect(studio.messages[1]).toMatchObject({ status: 'failed', error: 'interrupted' }));
    settle(detail(id));
    await sending;
    expect(studio.messages[1]).toMatchObject({ status: 'done' });
    expect(studio.icons).toHaveLength(1);
  });

  it('点选、补齐和精修带上对应编号，不占用输入栏里的草稿', async () => {
    const studio = await setup([summary('c1')]);
    await studio.open('c1');
    studio.draft = '还在写';
    const selection = { x: 6, y: 6, width: 12, height: 12 };
    const sends = [
      () => studio.answer({ kind: 'count', messageId: 'a1', count: 3 }), () => studio.answer({ kind: 'source', messageId: 'a1', iconId: 'i1' }),
      () => studio.resume('a1'), () => studio.refine('i1', selection, '屋顶加高'),
    ];
    for (const send of sends) {
      fetch.mockResolvedValueOnce(new Response('data: ' + JSON.stringify({ type: 'start', messageId: 'unit' }) + '\n\ndata: ' + JSON.stringify(sync({ conversation: summary('c1') })) +
        '\n\ndata: ' + JSON.stringify(done) + '\n\ndata: [DONE]\n\n', { headers }));
      await send();
    }
    const base = { projectId: 'p', conversationId: 'c1', modelKey: 'key' };
    expect(fetch.mock.calls.map(call => call[0])).toEqual(['/api/ai/chat', '/api/ai/chat', '/api/ai/chat', '/api/ai/edit-region']);
    expect([0, 1, 2, 3].map(body)).toEqual([
      { ...base, answer: { kind: 'count', messageId: 'a1', count: 3 } }, { ...base, answer: { kind: 'source', messageId: 'a1', iconId: 'i1' } },
      { ...base, resume: 'a1' }, { ...base, prompt: '屋顶加高', iconId: 'i1', selection },
    ]);
    expect(studio.draft).toBe('还在写');
  });

  it('超出字数、空白内容和归档对话都不发送', async () => {
    const studio = await setup([summary('c1', { status: 'archived' })]);
    await studio.send('   ');
    await studio.send('字'.repeat(401));
    api.detail.mockResolvedValue(detail('c1', { conversation: summary('c1', { status: 'archived' }) }));
    await studio.open('c1');
    expect([studio.archived, studio.ready]).toEqual([true, false]);
    await studio.send('继续');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('同一对话在别的页面处理时持续跟进，结束后可以继续', async () => {
    vi.useFakeTimers();
    try {
      const studio = scope.run(() => useAiStudio('p'))!;
      api.list.mockResolvedValue([summary('c1', { running: true })]);
      await studio.start();
      await vi.advanceTimersByTimeAsync(0);
      api.detail.mockResolvedValueOnce(detail('c1', { conversation: summary('c1', { running: true }) }));
      const opening = studio.open('c1');
      await vi.advanceTimersByTimeAsync(0);
      expect([studio.remote, studio.ready]).toEqual([true, false]);
      await vi.advanceTimersByTimeAsync(500);
      await opening;
      expect(api.detail).toHaveBeenCalledTimes(2);
      expect([studio.remote, studio.ready]).toEqual([false, true]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('归档与删除', () => {
  it('归档当前对话后回到新对话，恢复后留在原处继续', async () => {
    const studio = await setup([summary('c1')]);
    await studio.open('c1');
    studio.draft = '没写完';
    api.setArchived.mockImplementation(async (_project, id, archived) => summary(id, { status: archived ? 'archived' : 'active' }));
    await studio.setArchived('c1', true);
    expect([studio.conversation, studio.messages, studio.draft]).toEqual([undefined, [], '']);
    expect(studio.list[0]!.status).toBe('archived');
    api.detail.mockResolvedValue(detail('c1', { conversation: summary('c1', { status: 'archived' }) }));
    await studio.open('c1');
    expect(studio.draft).toBe('没写完');
    await studio.setArchived('c1', false);
    expect([studio.openId, studio.archived, studio.ready]).toEqual(['c1', false, true]);
  });

  it('归档别的对话不影响当前内容，失败时列表保持原样', async () => {
    const studio = await setup([summary('c1'), summary('c2')]);
    await studio.open('c1');
    api.setArchived.mockResolvedValueOnce(summary('c2', { status: 'archived' })).mockRejectedValueOnce(new ApiError(409, 'AI_CONVERSATION_BUSY', '正在处理'));
    await studio.setArchived('c2', true);
    expect([studio.openId, studio.messages.length]).toEqual(['c1', 2]);
    await expect(studio.setArchived('c1', true)).rejects.toThrow('正在处理');
    expect(studio.list.find(item => item.id === 'c1')!.status).toBe('active');
    expect(studio.openId).toBe('c1');
  });

  it('删除当前对话清空输入并回到新对话，删除失败时不移除', async () => {
    const studio = await setup([summary('c1'), summary('c2')]);
    await studio.open('c1');
    studio.draft = '没写完';
    api.remove.mockRejectedValueOnce(new ApiError(409, 'AI_CONVERSATION_BUSY', '正在处理')).mockResolvedValue(undefined);
    await expect(studio.remove('c1')).rejects.toThrow('正在处理');
    expect(studio.list).toHaveLength(2);
    await studio.remove('c1');
    expect(studio.conversation).toBeUndefined();
    expect(studio.list.map(item => item.id)).toEqual(['c2']);
    expect([studio.draft, studio.dirty, storage.size]).toEqual(['', false, 0]);
    await studio.remove('c2');
    expect(studio.list).toEqual([]);
  });

  it('对话已在别处删除时，归档会说明原因并移出列表，删除按成功处理', async () => {
    const studio = await setup([summary('c1'), summary('c2')]);
    const gone = new ApiError(404, 'AI_CONVERSATION_NOT_FOUND', '不存在');
    api.setArchived.mockRejectedValueOnce(gone);
    await expect(studio.setArchived('c1', true)).rejects.toBe(gone);
    expect(studio.list.map(item => item.id)).toEqual(['c2']);
    api.remove.mockRejectedValueOnce(gone);
    await studio.remove('c2');
    expect(studio.list).toEqual([]);
  });
});

describe('微调与入稿', () => {
  it('微调另存副本后关注新副本，切走前把没存的调整存进原对话', async () => {
    const studio = await setup([summary('c1'), summary('c2')]);
    await studio.open('c1');
    studio.view.focusId = 'i1';
    api.tune.mockImplementation(async (_project, _id, iconId, tune) => ({
      iconId: 't1', sync: { conversation: summary('c1', { iconCount: 2 }), icons: [icon('t1', { kind: 'tuned', parentId: iconId, tune })] },
    }));
    studio.tuning.adjust({ stroke: 2 });
    await studio.tuning.flush();
    expect([studio.view.focusId, studio.icons.length]).toEqual(['t1', 2]);
    studio.tuning.adjust({ scale: 110 });
    await studio.open('c2');
    expect(api.tune.mock.calls.map(call => [call[1], call[2]])).toEqual([['c1', 'i1'], ['c1', 't1']]);
    expect(studio.icons.map(item => item.id)).toEqual(['i1']);
  });

  it('发送前先存好微调，服务端看到的就是画面上的图形', async () => {
    const studio = await setup([summary('c1')]);
    await studio.open('c1');
    studio.view.focusId = 'i1';
    const order: string[] = [];
    api.tune.mockImplementation(async () => {
      order.push('tune');
      return { iconId: 't1', sync: { conversation: summary('c1'), icons: [icon('t1', { kind: 'tuned', parentId: 'i1' })] } };
    });
    fetch.mockImplementation(async () => {
      order.push('send');
      return live().response;
    });
    studio.tuning.adjust({ stroke: 2 });
    void studio.send('换个屋顶');
    await vi.waitFor(() => expect(order).toEqual(['tune', 'send']));
    expect(body(0)).toMatchObject({ focusIconId: 't1' });
  });

  it('入稿成功后标为已加入并移出待入草稿，其余选择保留', async () => {
    const studio = await setup([summary('c1')]);
    api.detail.mockResolvedValue(detail('c1', { icons: [icon('i1'), icon('i2')] }));
    await studio.open('c1');
    studio.togglePick('i1');
    studio.togglePick('i2');
    studio.toggleCompare('i1');
    api.commit.mockResolvedValue({ results: [{ iconId: 'i1', status: 'created' }], sync: { conversation: summary('c1'), icons: [icon('i1', { committedIconId: 'draft-1', locked: true })] } });
    expect(await studio.commit({ items: [{ iconId: 'i1', displayName: '灯塔', slug: 'lighthouse' }] })).toEqual([{ iconId: 'i1', status: 'created' }]);
    expect([studio.view.pickIds, studio.view.compareIds]).toEqual([['i2'], ['i1']]);
    expect(studio.icons[0]!.committedIconId).toBe('draft-1');
  });
});

it('离开前确认后停止处理并清空所有未发送的文字', async () => {
  const studio = await setup([summary('c1'), summary('c2')]);
  await studio.open('c1');
  studio.draft = '一';
  await studio.open('c2');
  studio.draft = '二';
  const stream = live();
  fetch.mockResolvedValueOnce(stream.response);
  void studio.send('画灯塔');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(studio.dirty).toBe(true);
  studio.discard();
  await vi.waitFor(() => expect(studio.working).toBe(false));
  expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
  await studio.open('c1');
  expect(studio.draft).toBe('');
});
