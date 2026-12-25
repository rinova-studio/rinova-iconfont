import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope } from 'vue';
import type { AiChoice, AiEditRegionResponse } from '@rinova/shared';
import { aiApi } from '../../api/ai';
import { useAiRequest } from './use-ai-request';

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
const response = { svg: '新版', summary: '已加粗', repaired: false };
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

it('停止后旧提案迟到不覆盖新一轮，默认不传参数，无框请求不传选区', async () => {
  const propose = vi.fn();
  const request = scope.run(() => useAiRequest(vi.fn(), propose))!;
  await request.load();
  let finish!: (r: AiEditRegionResponse) => void;
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const edit = vi
    .spyOn(aiApi, 'editIcon')
    .mockImplementationOnce(() => {
      started();
      return new Promise((resolve) => {
        finish = resolve;
      });
    })
    .mockResolvedValue(response);
  const first = request.submit(input);
  await ready;
  request.stop();
  expect(edit.mock.calls[0]![1]?.aborted).toBe(true);
  expect(edit.mock.calls[0]![0]).toStrictEqual({
    svg: input.svg,
    prompt: input.prompt,
    modelKey: 'key',
  });
  request.setEffort('off');
  await request.submit({ ...input, svg: '当前副本' });
  expect(edit.mock.calls[1]![0]).toMatchObject({ svg: '当前副本', reasoningEffort: 'off' });
  finish({ ...response, svg: '旧版' });
  await first;
  expect(propose).toHaveBeenCalledTimes(1);
  expect(propose).toHaveBeenCalledWith(response.svg, response.summary);
});
it('框选失败不自动重发、不降级成无框续改', async () => {
  const propose = vi.fn();
  const request = scope.run(() => useAiRequest(vi.fn(), propose))!;
  await request.load();
  const globalEdit = vi.spyOn(aiApi, 'editIcon').mockResolvedValue(response);
  const region = vi.spyOn(aiApi, 'editRegion').mockRejectedValue(new Error('选区越界'));
  const selection = { x: 1, y: 2, width: 5, height: 7 };
  await request.submit({ ...input, selection });
  expect(region).toHaveBeenCalledTimes(1);
  expect(region.mock.calls[0]![0].selection).toEqual(selection);
  expect(globalEdit).not.toHaveBeenCalled();
  expect(propose).not.toHaveBeenCalled();
  expect(request.error.value).toBeTruthy();
});

it.each([1, 2, 3, 4])('生成按本轮数量 %i 请求，不覆盖成固定值', async count => {
  const request = scope.run(() => useAiRequest(vi.fn(), vi.fn()))!;
  const send = vi.spyOn(aiApi, 'streamGeneration').mockResolvedValue(undefined);
  await request.load();
  await request.submit({ kind: 'create', projectId: 'p', prompt: '山峰', count });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0]).toMatchObject({ count, projectId: 'p', prompt: '山峰' });
});

it('自由聊天纯文字回复触发 onReply 且不伪造“正在思考”状态、不生成空提案', async () => {
  const events: unknown[] = [];
  const propose = vi.fn();
  const onReply = vi.fn();
  const request = scope.run(() => useAiRequest((e) => events.push(e), propose, onReply))!;
  await request.load();

  vi.spyOn(aiApi, 'streamGeneration').mockImplementationOnce(async (_input, _signal, receive) => {
    expect(request.message.value).toBe('');
    receive({ type: 'started' });
    receive({ type: 'connected' });
    receive({ type: 'activity' });
    expect(request.message.value).toBe('');
    receive({ type: 'reply', text: '今天天气不错！想聊点什么或者设计图标都可以。' });
    receive({ type: 'done', rejectedCount: 0, mode: 'reply' });
  });
  await request.submit({ kind: 'create', projectId: 'p', prompt: '今天天气怎么样', count: 1 });
  expect(onReply).toHaveBeenCalledWith('今天天气不错！想聊点什么或者设计图标都可以。', undefined);
  expect(propose).not.toHaveBeenCalled();
  expect(request.message.value).toBe('');

  vi.spyOn(aiApi, 'editIcon').mockImplementationOnce(async (_input, _signal, receive) => {
    receive?.({ type: 'reasoning', text: '用户正在讨论配色方向，暂不改动当前图标。' });
    receive?.({ type: 'reply', text: '可以用蓝绿双色，需要我现在上色吗？' });
    return {
      mode: 'reply',
      reply: '可以用蓝绿双色，需要我现在上色吗？',
      reasoning: '用户正在讨论配色方向，暂不改动当前图标。',
      svg: '',
      summary: '可以用蓝绿双色，需要我现在上色吗？',
      repaired: false,
    };
  });
  await request.submit({
    kind: 'patch',
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>',
    prompt: '这枚图标改什么颜色好看？',
    messages: [{ role: 'user', content: '你好' }, { role: 'assistant', content: '你好！' }],
  });
  expect(onReply).toHaveBeenLastCalledWith(
    '可以用蓝绿双色，需要我现在上色吗？',
    '用户正在讨论配色方向，暂不改动当前图标。',
  );
  expect(propose).not.toHaveBeenCalled();
});

it('聊天只记录最终累计正文一次，断流时不把临时文字写入历史或覆盖画布', async () => {
  const propose = vi.fn();
  const onReply = vi.fn();
  const request = scope.run(() => useAiRequest(vi.fn(), propose, onReply))!;
  await request.load();
  const chat = { kind: 'create' as const, projectId: 'p', prompt: '你好', count: 1 };
  vi.spyOn(aiApi, 'streamGeneration')
    .mockImplementationOnce(async (_, _signal, receive) => {
      receive({ type: 'reply', text: '你好' });
      receive({ type: 'reply', text: '你好，今天过得怎么样？' });
      receive({ type: 'done', mode: 'reply', rejectedCount: 0 });
    })
    .mockImplementationOnce(async (_, _signal, receive) => {
      receive({ type: 'reply', text: '半截' });
      throw new Error('模型连接中断，请稍后重试');
    });
  await request.submit(chat);
  await request.submit(chat);
  expect(onReply).toHaveBeenCalledOnce();
  expect(onReply).toHaveBeenCalledWith('你好，今天过得怎么样？', undefined);
  expect(request.error.value).toContain('连接中断');
  expect(propose).not.toHaveBeenCalled();
});
