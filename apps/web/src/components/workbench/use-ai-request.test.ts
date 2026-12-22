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
