import { expect, it } from 'vitest';
import { estimateMessage, outputReserve } from '@src/shared/ai-context.js';

it('估算口径为 UTF-8 字节数的一半向上取整再加 6', () => {
  expect(estimateMessage('')).toBe(6);
  expect(estimateMessage('abc')).toBe(8);
  expect(estimateMessage('图标')).toBe(9);
});

it('输出预留按任务给出正文与收尾空间', () => {
  expect(outputReserve('chat')).toBe(1792);
  expect(outputReserve('reply')).toBe(1792);
  expect(outputReserve('generate', '', 3)).toBe(6400);
  expect(outputReserve('summary')).toBe(768);
  expect(outputReserve('verify')).toBe(512);
  expect(outputReserve('scope')).toBe(320);
});

it('修改图形时预留随图形长度增加，短图形有保底', () => {
  expect(outputReserve('edit', 'a'.repeat(100))).toBe(2304);
  expect(outputReserve('edit', 'a'.repeat(10001))).toBe(5257);
});
