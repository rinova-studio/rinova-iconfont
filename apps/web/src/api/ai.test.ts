import { expect, it, vi } from 'vitest';
import { readEditStream, readGeneration } from './ai';

function sse(data: string) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode(data)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

it('跨字节和 CRLF 分片读取完整状态，收到 done 后结束', async () => {
  const receive = vi.fn();
  await readGeneration(sse('data: {"type":"concept","text":"用留白勾出虎纹。"}\r\n\r\ndata: {"type":"done","rejectedCount":0}\n\n'), receive);
  expect(receive).toHaveBeenCalledWith({ type: 'concept', text: '用留白勾出虎纹。' });
  expect(receive).toHaveBeenCalledTimes(2);
});

it('流式读取编辑接口的推理摘要、纯文字回复与多色修改提案，识别选区越界错误', async () => {
  const chatEvents: unknown[] = [];
  const chatRes = await readEditStream(
    sse(
      'data: {"type":"reasoning","text":"用户正在询问配色方案，先不改动图标。"}\n\n' +
        'data: {"type":"reply","text":"建议外圈用深蓝，内部用亮黄，需要现在修改吗？"}\n\n' +
        'data: {"type":"done","rejectedCount":0,"mode":"reply"}\n\n',
    ),
    (e) => chatEvents.push(e),
  );
  expect(chatRes).toEqual({
    mode: 'reply',
    reply: '建议外圈用深蓝，内部用亮黄，需要现在修改吗？',
    reasoning: '用户正在询问配色方案，先不改动图标。',
    svg: '',
    summary: '建议外圈用深蓝，内部用亮黄，需要现在修改吗？',
    repaired: false,
  });
  expect(chatEvents).toContainEqual({
    type: 'reasoning',
    text: '用户正在询问配色方案，先不改动图标。',
  });

  const editRes = await readEditStream(
    sse(
      'data: {"type":"reply","text":"已将外圈改为蓝色、中心改为橙色"}\n\n' +
        'data: {"type":"proposal","svg":"<svg viewBox=\\"0 0 24 24\\" fill=\\"none\\"><circle cx=\\"12\\" cy=\\"12\\" r=\\"8\\" stroke=\\"#2563EB\\"/><circle cx=\\"12\\" cy=\\"12\\" r=\\"3\\" fill=\\"#F97316\\"/></svg>","summary":"已改为蓝橙双色","repaired":false}\n\n' +
        'data: {"type":"done","rejectedCount":0,"mode":"edit"}\n\n',
    ),
    vi.fn(),
  );
  expect(editRes.mode).toBe('edit');
  expect(editRes.svg).toContain('#2563EB');
  expect(editRes.svg).toContain('#F97316');

  await expect(
    readEditStream(sse('data: {"type":"error","code":"region_violation"}\n\n'), vi.fn()),
  ).rejects.toThrow('超出了选区');
});

it('区分流中错误和异常断连，不展示上游错误原文', async () => {
  const read = (data: string) => readGeneration(sse(data), vi.fn());
  await expect(read('data: {"type":"started"}\n\n')).rejects.toThrow('连接中断');
  await expect(read('data: {"type":"error","code":"provider","message":"private"}\n\n'))
    .rejects.toThrow('模型服务返回错误');
  await expect(read('data: private\n\n')).rejects.toThrow('响应格式异常');
});

it.each([
  ['effort_incompatible', '不接受所选推理参数'], ['output_limit', '达到输出上限'], ['format', '格式不完整'],
  ['interrupted', '连接中断'], ['invalid', 'SVG 校验'],
])('保留先前的候选并呈现安全终止原因 %s', async (code, hint) => {
  const receive = vi.fn();
  const frames = 'data: {"type":"candidate","candidate":{"id":"1"}}\n\n' +
    'data: ' + JSON.stringify({ type: 'error', code, extra: 'private' }) + '\n\n';
  await expect(readGeneration(sse(frames), receive)).rejects.toThrow(hint);
  expect(receive).toHaveBeenCalledTimes(1);
  expect(receive.mock.calls[0]?.[0].type).toBe('candidate');
});

it('普通聊天只接受有正文的回复终帧，不能把创作或编辑说明当成完成的聊天', async () => {
  const text = 'data: {"type":"reply","text":"这是说明"}\n\n';
  const done = (mode: string) => 'data: ' + JSON.stringify({ type: 'done', mode, rejectedCount: 0 }) + '\n\n';
  const receive = vi.fn();
  await expect(readGeneration(sse(done('reply')), receive)).rejects.toThrow('响应格式异常');
  await expect(readGeneration(sse(text + done('generate')), receive)).rejects.toThrow('响应格式异常');
  await expect(readEditStream(sse(done('reply')), receive)).rejects.toThrow('响应格式异常');
  await expect(readEditStream(sse(text + done('edit')), receive)).rejects.toThrow('响应格式异常');
  expect(receive.mock.calls.some(([event]) => event.type === 'done')).toBe(false);
  await readGeneration(sse(text + done('reply')), receive);
  expect(receive).toHaveBeenLastCalledWith({ type: 'done', mode: 'reply', rejectedCount: 0 });
});

it('聊天异常不提示重新生成方案，不透传错误正文或 JSON 解析细节', async () => {
  for (const read of [readGeneration, readEditStream]) {
    await expect(read(sse('data: {"type":"error","code":"format","message":"private"}\n\n'), vi.fn()))
      .rejects.toThrow(/^模型回复格式不完整或无法解析，请重试$/);
  }
  for (const body of ['private', '{"mode":"edit","reply":"private","svg":""}']) {
    const res = new Response(body, { headers: { 'content-type': 'application/json' } });
    await expect(readEditStream(res, vi.fn())).rejects.toThrow(/^调整服务响应格式异常，已保留原稿$/);
  }
});
