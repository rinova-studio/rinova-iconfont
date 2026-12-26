import { expect, it } from 'vitest';
import type { AiConversationIcon, AiConversationMessage } from '@rinova/shared';
import { cacheLabel, estimateContext, estimateTimeline, tokenLabel, remainingLabel, percentLabel, contextMeter, meterSegments, contextStore, recentMessages } from '@src/web/components/workbench/ai-context';

it('预计剩余扣除指令、对话和输出预留，未知不补数字', () => {
  const estimate = { instructions: 24900, conversation: 424700 };
  expect(contextMeter(estimate, 512000, 5888)).toMatchObject({ used: 449600, reserve: 5888, need: 455488, remaining: 56512 });
  expect(tokenLabel(449600)).toBe('449.6K');
  expect(tokenLabel(512000)).toBe('512K');
  expect(contextMeter(estimate, undefined, 5888)).toMatchObject({ tone: 'unknown', used: 449600, remaining: undefined });
  expect(contextMeter(undefined, 1000)).toMatchObject({ used: undefined, ratio: undefined, tone: 'unknown' });
});

it.each([
  [750, 0, 'normal'], [899, 0, 'normal'], [900, 0, 'warning'], [1000, 0, 'warning'], [1001, 0, 'overflow'],
  [819, 100, 'normal'], [820, 100, 'warning'], [900, 100, 'warning'], [900, 101, 'overflow'],
] as const)('已用 %i、预留 %i、容量 1000 时为 %s，没有中间的关注态', (conversation, reserve, tone) => {
  expect(contextMeter({ instructions: 0, conversation }, 1000, reserve).tone).toBe(tone);
});

it('标尺各段合计铺满，极小占用仍可见，超出时右端留出超出段', () => {
  const widths = (instructions: number, conversation: number, reserve: number, total?: number) =>
    Object.fromEntries(meterSegments(contextMeter({ instructions, conversation }, total, reserve)).map(s => [s.key, s.width]));
  const sum = (row: Record<string, number>) => Object.values(row).reduce((n, v) => n + v, 0);
  const plain = widths(200, 300, 100, 1000);
  expect(plain).toMatchObject({ instructions: 20, conversation: 30, reserve: 10 });
  expect(sum(plain)).toBeCloseTo(100);
  const tiny = widths(2000, 40, 1792, 1048576);
  expect(tiny.instructions).toBe(1.2);
  expect(tiny.conversation).toBe(.8);
  expect(sum(tiny)).toBeCloseTo(100);
  const over = widths(200, 900, 100, 1000);
  expect(over.free).toBeCloseTo(6);
  expect(over.conversation! / over.instructions!).toBeCloseTo(4.5);
  expect(sum(over)).toBeCloseTo(100);
  expect(widths(200, 300, 100)).toEqual({});
});

it('最新回复、压缩、画布及模型分别进入估算，不修改历史', () => {
  const memory = { through: 0, pins: [] };
  const tokens = { create: 12, timeline: 18, canvas: 23, region: 24, discussion: 1, canvasDiscussion: 2, regionDiscussion: 3 };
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

it('对话按未整理的轮次估算，有图标时改用带来源判断的指令，关注和引用只增加清单里的说明', () => {
  const message = (turn: number, role: 'user' | 'assistant', text: string): AiConversationMessage => ({
    id: role + turn, seq: turn * 2, turn, role, status: 'done', content: role === 'user' ? text : '', createdAt: 1,
    ...(role === 'assistant' ? { blocks: [{ type: 'text', text }] } : {}),
  });
  const messages = [1, 2, 3].flatMap(turn => [message(turn, 'user', '第' + turn + '轮要求'), message(turn, 'assistant', '第' + turn + '轮答复'.repeat(60))]);
  const icon: AiConversationIcon = {
    id: 'i1', messageId: 'assistant1', code: 'A1', kind: 'original', parentId: null, name: '太阳', slug: 'sun', note: '', topic: '太阳',
    svg: '<svg/>', tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 1,
  };
  const memory = { through: 0, pins: [] };
  const tokens = { create: 12, timeline: 18, canvas: 23, region: 24, discussion: 1, canvasDiscussion: 2, regionDiscussion: 3 };
  const empty = estimateTimeline([], memory, { icons: [] }, tokens);
  expect(empty).toMatchObject({ instructions: 12, turns: 0 });
  const full = estimateTimeline(messages, memory, { icons: [icon] }, tokens);
  expect(full).toMatchObject({ instructions: 18, turns: 3 });
  expect(full.conversation).toBeGreaterThan(empty.conversation);
  const compressed = estimateTimeline(messages, { through: 2, pins: [], summary: '摘要' }, { icons: [icon] }, tokens);
  expect(compressed.turns).toBe(1);
  expect(compressed.conversation).toBeLessThan(full.conversation);
  expect(estimateTimeline(messages, memory, { icons: [icon], refs: ['i1'], focus: 'i1' }, tokens).conversation).toBeGreaterThan(full.conversation);
  expect(estimateTimeline(messages, memory, { icons: [icon] }).instructions).toBeUndefined();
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
  expect(tokenLabel(-3500)).toBe('-3.5K');
  expect([0, 0.0018, 0.01, 0.19, 1.03, undefined].map(percentLabel)).toEqual(['0%', '<1%', '1%', '19%', '103%', '未知']);
});
