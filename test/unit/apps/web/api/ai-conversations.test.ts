import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { baseTune } from '@rinova/shared';
import { aiConversationsApi } from '@src/web/api/ai-conversations';
import { formatErrorMessage } from '@src/web/utils/error-messages';

const fetch = vi.fn<typeof globalThis.fetch>();
beforeEach(() => {
  fetch.mockReset();
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => vi.unstubAllGlobals());
const call = (i = 0) => {
  const [url, init] = fetch.mock.calls[i]!;
  return [init?.method ?? 'GET', String(url), init?.body ? JSON.parse(String(init.body)) : undefined];
};

it('读取、归档、恢复和删除使用各自路径，编号写入路径前先转义', async () => {
  const conversation = { id: 'c/1' };
  fetch.mockImplementation(async (_url, init) => init?.method === 'DELETE' ? new Response(null, { status: 204 })
    : Response.json({ conversations: [conversation], conversation, messages: [] }));
  expect(await aiConversationsApi.list('p 1')).toEqual([conversation]);
  expect(await aiConversationsApi.detail('p 1', 'c/1')).toMatchObject({ messages: [] });
  expect(await aiConversationsApi.setArchived('p 1', 'c/1', true)).toEqual(conversation);
  await aiConversationsApi.setArchived('p 1', 'c/1', false);
  await aiConversationsApi.remove('p 1', 'c/1');
  const path = '/api/projects/p%201/ai-conversations';
  expect([0, 1, 2, 3, 4].map(i => call(i).slice(0, 2))).toEqual([
    ['GET', path], ['GET', path + '/c%2F1'], ['POST', path + '/c%2F1/archive'], ['POST', path + '/c%2F1/unarchive'], ['DELETE', path + '/c%2F1'],
  ]);
});

it('微调只传参数，入稿带超时且不自动重发', async () => {
  const tune = baseTune('<svg/>');
  fetch.mockImplementation(async () => Response.json({ iconId: 'i2', results: [], sync: {} }));
  await aiConversationsApi.tune('p', 'c1', 'i1', tune);
  expect(call()).toEqual(['POST', '/api/projects/p/ai-conversations/c1/icons/i1/tune', { tune }]);
  const items = [{ iconId: 'i1', displayName: '灯塔', slug: 'lighthouse' }];
  await aiConversationsApi.commit('p', 'c1', { items });
  expect(call(1)).toEqual(['POST', '/api/projects/p/ai-conversations/c1/commit', { items }]);
  expect(fetch.mock.calls[1]![1]?.signal).toBeInstanceOf(AbortSignal);
  fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(aiConversationsApi.commit('p', 'c1', { items })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([
  ['AI_CONVERSATION_BUSY', 409, '正在处理'], ['AI_CONVERSATION_ARCHIVED', 409, '已归档'],
  ['AI_QUESTION_EXPIRED', 409, '已经失效'], ['AI_CONVERSATION_NOT_FOUND', 404, '已被删除'],
])('对话错误 %s 用中文说明', async (code, status, text) => {
  fetch.mockResolvedValueOnce(Response.json({ error: { code, message: code } }, { status }));
  const error = await aiConversationsApi.remove('p', 'c1').catch(value => value);
  expect(error).toMatchObject({ status, code });
  expect(formatErrorMessage(error)).toContain(text);
});
