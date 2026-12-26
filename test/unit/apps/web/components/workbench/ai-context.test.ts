import { expect, it } from 'vitest';
import { cacheLabel, estimateContext, tokenLabel, remainingLabel, usageLabel, contextMeter, contextStore, recentMessages } from '@src/web/components/workbench/ai-context';

it('用量按会话两项相加，余量不扣缓存或回复预留，未知不补数字', () => {
  const estimate = { instructions: 24900, conversation: 424700 };
  expect(contextMeter(estimate, 512000)).toMatchObject({ used: 449600, remaining: 62400 });
  expect(tokenLabel(449600)).toBe('449.6K');
  expect(tokenLabel(512000)).toBe('512K');
  expect(contextMeter(estimate)).toMatchObject({ tone: 'unknown', remaining: undefined });
  expect(contextMeter(undefined, 1000)).toMatchObject({ used: undefined, ratio: undefined });
});

it.each([[699, 'normal'], [700, 'yellow'], [899, 'yellow'], [900, 'warning'], [1010, 'warning']] as const)(
  '已用 %i / 1000 的颜色为 %s', (conversation, tone) => {
    expect(contextMeter({ instructions: 0, conversation }, 1000).tone).toBe(tone);
  });

it('最新回复、压缩、画布及模型分别进入估算，不修改历史', () => {
  const memory = { through: 0, pins: [] };
  const tokens = { create: 12, canvas: 23, region: 24, discussion: 1, canvasDiscussion: 2, regionDiscussion: 3 };
  const history = [{ role: 'user' as const, content: '最近' }, { role: 'assistant' as const, content: '回复'.repeat(400) }];
  const full = estimateContext(history, memory, tokens);
  expect(full.instructions).toBe(12);
  expect(full.conversation).toBeGreaterThan(estimateContext([], memory).conversation + 1000);
  const compressed = estimateContext(history, { ...memory, through: 1, summary: '摘要' }, tokens);
  expect(compressed.conversation).toBeLessThan(full.conversation);
  expect(compressed.conversation).toBeGreaterThan(estimateContext([], memory).conversation);
  const canvas = estimateContext(history, memory, tokens, { svg: '<svg/>', view: { version: 1, pending: false, description: '示例' } });
  expect(canvas.instructions).toBe(23);
  expect(canvas.conversation).toBeGreaterThan(full.conversation);
  estimateContext(Array(10).fill(history).flat(), memory, tokens);
  expect(memory.through).toBe(0);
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
  expect(cacheLabel(u, u.input)).toBe('缓存命中 120 · 未命中（不含写入）60 · 写入 20 · 输入命中率 60%');
  expect(cacheLabel({ cacheRead: 0, cacheWrite: 0 }, 45)).toContain('写入 0 · 输入命中率 0%');
  expect(cacheLabel({ cacheRead: 0 }, 0)).toContain('输入命中率 未知');
  expect(cacheLabel({ cacheRead: 5 })).not.toContain('%');
  expect(cacheLabel(undefined, 100)).not.toContain('0');
});

it('紧凑单位、剩余舍入和低占用比例不会掩盖实际使用', () => {
  expect([0, 34, 999, 1000, 1900, 999900, 1000000, 1048576, 1500000].map(tokenLabel))
    .toEqual(['0', '34', '999', '1K', '1.9K', '999.9K', '1M', '1M', '1.5M']);
  expect(remainingLabel(1046676, 1048576)).toBe('1M − 1.9K');
  expect(remainingLabel(512000, 512000)).toBe('512K');
  expect(remainingLabel(511999, 512000)).toBe('512K − 1');
  expect(usageLabel(0)).toBe('预计已用 0%');
  expect(usageLabel(0.0018)).toBe('预计已用不足 1%');
  expect(usageLabel(0.01)).toBe('预计已用 1%');
  expect(usageLabel(1.01)).toBe('预计已用 101%');
  expect(usageLabel(undefined)).toBe('预计已用占比未知');
});
