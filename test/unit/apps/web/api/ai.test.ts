import { afterEach, expect, it, vi } from 'vitest';
import { beginTrace } from '@src/web/api/diagnostics';
import { createAiChat, messageText } from '@src/web/api/ai';

afterEach(() => vi.unstubAllGlobals());

it('Vue SDK 按字节接收 CRLF、多字节正文与累计摘要，消息和历史各一份', async () => {
  const receive = vi.fn();
  const session = createAiChat('/api/ai/chat', [
    { role: 'user', content: '太阳' }, { role: 'assistant', content: '暖黄' },
  ], beginTrace(), receive);
  const chunks = [
    { type: 'start', messageId: 'turn-2' },
    { type: 'data-rinova', id: 'reasoning', data: { type: 'reasoning', text: '配' } },
    { type: 'data-rinova', id: 'reasoning', data: { type: 'reasoning', text: '配色' } },
    { type: 'text-start', id: 'reply' },
    { type: 'text-delta', id: 'reply', delta: '蓝绿' },
    { type: 'text-delta', id: 'reply', delta: '双色' },
    { type: 'text-end', id: 'reply' },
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
  expect(session.lastMessage?.parts).toHaveLength(2);
  expect(messageText(session.lastMessage)).toBe('蓝绿双色');
  expect(receive).toHaveBeenLastCalledWith({ type: 'reasoning', text: '配色' });
});

it.each(['application/json', 'text/event-stream'])('拒绝无协议版本的旧响应 %s', async type => {
  vi.stubGlobal('fetch', async () => new Response('private', { headers: { 'content-type': type } }));
  const session = createAiChat('/api/ai/edit-icon', [], beginTrace(), vi.fn());
  await session.sendMessage({ text: '上色' });
  expect(session.status).toBe('error');
  expect(session.error?.message).toBe('format');
});
