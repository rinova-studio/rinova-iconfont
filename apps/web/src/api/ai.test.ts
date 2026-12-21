import { expect, it, vi } from 'vitest';
import { readGeneration } from './ai';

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
