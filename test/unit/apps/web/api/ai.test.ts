import { afterEach, expect, it, vi } from 'vitest';
import { beginTrace } from '@src/web/api/diagnostics';
import { createAiChat, messageBlocks, messageText } from '@src/web/api/ai';

afterEach(() => vi.unstubAllGlobals());

it('Vue SDK 按字节接收 CRLF、多字节正文与过程记录，按到达顺序排列，消息和历史各一份', async () => {
  const receive = vi.fn();
  const session = createAiChat('/api/ai/chat', [
    { role: 'user', content: '太阳' }, { role: 'assistant', content: '暖黄' },
  ], beginTrace(), receive);
  const thought = { id: 'p1', kind: 'thinking', state: 'running', title: '理解要求' };
  const check = { id: 'p2', kind: 'tool', state: 'running', title: '动作与枚数复核', tool: 'action_guard', input: { action: 'respond' } };
  const chunks = [
    { type: 'start', messageId: 'turn-2' },
    { type: 'data-rinova', id: 'process-p1', data: { type: 'process', process: thought } },
    { type: 'data-rinova', id: 'process-p1', data: { type: 'process', process: { ...thought, state: 'done', elapsed: 40, text: '配色' } } },
    { type: 'text-start', id: 'reply' },
    { type: 'text-delta', id: 'reply', delta: '蓝绿' },
    { type: 'text-end', id: 'reply' },
    { type: 'data-rinova', id: 'process-p2', data: { type: 'process', process: check } },
    { type: 'text-start', id: 'reply-2' },
    { type: 'text-delta', id: 'reply-2', delta: '双色' },
    { type: 'text-end', id: 'reply-2' },
    { type: 'data-rinova', id: 'process-p2', data: { type: 'process', process: { ...check, state: 'done', elapsed: 9 } } },
    { type: 'finish', finishReason: 'stop', messageMetadata: { type: 'done', mode: 'reply', rejectedCount: 0 } },
  ];
  const raw = chunks.map(c => 'data: ' + JSON.stringify(c) + '\r\n\r\n').join('') + 'data: [DONE]\r\n\r\n';
  const fetch = vi.fn(async (_url, init) => {
    expect(JSON.parse(init.body)).toEqual({ prompt: '再推荐一种', messages: [
      { role: 'user', content: '太阳' }, { role: 'assistant', content: '暖黄' },
    ] });
    return new Response(new ReadableStream({
      start(c) {
        for (const byte of new TextEncoder().encode(raw)) c.enqueue(Uint8Array.of(byte));
        c.close();
      },
    }), { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
  });
  vi.stubGlobal('fetch', fetch);
  await session.sendMessage({ text: '再推荐一种' });
  expect(fetch).toHaveBeenCalledOnce();
  expect(session.status).toBe('ready');
  expect(session.messages).toHaveLength(4);
  expect(session.lastMessage?.parts).toHaveLength(4);
  expect(messageText(session.lastMessage)).toBe('蓝绿双色');
  // 后到的更新留在原位，不把先发生的记录挪到正文后面。
  expect(messageBlocks(session.lastMessage)).toMatchObject([
    { id: 'turn-2-0', type: 'process', process: { id: 'p1', state: 'done', text: '配色' } },
    { id: 'turn-2-1', type: 'text', text: '蓝绿' },
    { id: 'turn-2-2', type: 'process', process: { id: 'p2', state: 'done', elapsed: 9 } },
    { id: 'turn-2-3', type: 'text', text: '双色' },
  ]);
  expect(receive).toHaveBeenLastCalledWith({ type: 'process', process: { ...check, state: 'done', elapsed: 9 } });
});

it.each(['application/json', 'text/event-stream'])('拒绝无协议版本的旧响应 %s', async type => {
  vi.stubGlobal('fetch', async () => new Response('private', { headers: { 'content-type': type } }));
  const session = createAiChat('/api/ai/edit-icon', [], beginTrace(), vi.fn());
  await session.sendMessage({ text: '上色' });
  expect(session.status).toBe('error');
  expect(session.error?.message).toBe('format');
});

it('对话请求不附带历史，只发送业务字段，落库变化先过白名单再交给界面', async () => {
  const receive = vi.fn();
  const session = createAiChat('/api/ai/chat', undefined, beginTrace(), receive);
  const conversation = { id: 'c1', projectId: 'p', title: '灯塔', status: 'active', iconCount: 0, running: true, createdAt: 1, updatedAt: 1 };
  const chunks = [
    { type: 'start', messageId: 'unit' },
    { type: 'data-rinova', transient: true, data: { type: 'sync', conversation } },
    { type: 'data-rinova', data: { type: 'sync', conversation: { ...conversation, title: '未标为瞬时' } } },
    { type: 'data-rinova', transient: true, data: { type: 'sync', conversation: { ...conversation, status: 'deleted' } } },
    { type: 'data-rinova', transient: true, data: { type: 'sync', conversation, internal: 'PRIVATE' } },
    { type: 'finish', finishReason: 'stop', messageMetadata: { type: 'done', mode: 'reply', rejectedCount: 0 } },
  ];
  const fetch = vi.fn(async (_url, init) => {
    expect(JSON.parse(init.body)).toEqual({ conversationId: 'c1', prompt: '画灯塔' });
    return new Response(chunks.map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
  });
  vi.stubGlobal('fetch', fetch);
  await session.sendMessage({ text: '画灯塔' }, { body: { conversationId: 'c1', prompt: '画灯塔' } });
  expect(receive.mock.calls.map(([event]) => event)).toEqual([{ type: 'sync', conversation }, { type: 'sync', conversation }]);
});
