import { expect, it } from 'vitest';
import { cacheLabel, contextMeter, contextStore, recentMessages } from '@src/web/components/workbench/ai-context';

it('上下文按单次调用显示，未知容量不补数字，预留只扣一次', () => {
  const u = { task: 'generate' as const, call: 4, estimatedInput: 200, reserve: 300, output: 99 };
  expect(contextMeter()).toMatchObject({ ratio: undefined, used: undefined, total: undefined });
  expect(contextMeter(u)).toMatchObject({ used: 200, remaining: undefined, measured: false });
  expect(contextMeter({ ...u, input: 100, capacity: 1000 })).toMatchObject({
    used: 100, ratio: 0.1, remaining: 600, measured: true,
  });
});

it('会话、批次和分支分别保留摘要，最近原话不重复发送，原始聊天仍可回看', () => {
  const store = contextStore();
  const a = {}, b = {}, branch = {};
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 ? 'assistant' as const : 'user' as const, content: '原话' + i,
  }));
  const ctx = store(a);
  const recent = recentMessages(history, ctx);
  expect(recent).toEqual(history.slice(4));
  expect(ctx.memory.pins.map(p => p.text)).toEqual(['原话0', '原话2']);
  expect(recentMessages(history, ctx)).toEqual(recent);
  expect(history).toHaveLength(20);
  const copy = store(branch, ctx);
  copy.memory = { pins: [], through: 6, summary: '分支内容' };
  expect(recentMessages(history, copy)).toEqual(history.slice(12));
  expect(store(a).memory.through).toBe(2);
  expect(store(b).memory.through).toBe(0);
  expect(contextStore()(a).memory.pins).toEqual([]);
});

it('缓存率只用该次上报的输入总数，零与未知明确区分，展示缓存不会重复占用窗口', () => {
  const u = { task: 'summary' as const, call: 1, estimatedInput: 1000, input: 200, reserve: 300,
    cacheRead: 120, noCache: 60, cacheWrite: 20 };
  expect(contextMeter(u, 1000)).toMatchObject({ ratio: 0.2, remaining: 500 });
  expect(cacheLabel(u, u.input)).toBe('缓存命中 120 · 未命中（不含写入）60 · 写入 20 · 输入命中率 60%');
  expect(cacheLabel({ cacheRead: 0, cacheWrite: 0 }, 45)).toContain('写入 0 · 输入命中率 0%');
  expect(cacheLabel({ cacheRead: 0 }, 0)).toContain('输入命中率 未知');
  expect(cacheLabel({ cacheRead: 5 })).not.toContain('%');
  expect(cacheLabel(undefined, 100)).not.toContain('0');
});
