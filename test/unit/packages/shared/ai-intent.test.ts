import { expect, it } from 'vitest';
import { aiActionSchema, aiDecisionSchema, aiSourceReviewSchema, quantityQuestion } from '@src/shared/ai-intent.js';
import { aiGenerateSchema } from '@src/shared/ai.js';

it.each([
  {}, { count: 2 }, { action: 'generate', count: '2' }, { action: 'generate', count: 1, svg: '<svg/>' },
  { action: 'reply', reply: '好的', count: 1 }, { action: 'edit' }, { action: 'edit', svg: '' },
  { action: 'publish' }, { action: 'replace', count: 1 }, { action: 'accept' }, { action: 'recover' },
  { action: 'generate', count: 1, targets: 'A1' }, { action: 'ask_count', source: '' },
  { action: 'reply', reply: ' ', options: ['A', 'B'] }, { action: 'clarify', reply: '选哪个？', options: ['A'] },
])('不允许模型输出越权或混合动作 %#', value => {
  expect(aiActionSchema.safeParse(value).success).toBe(false);
});

it('按钮顺序和枚数由协议固定，讨论单独成类，不再有替换确认', () => {
  expect(aiDecisionSchema.parse(quantityQuestion().decision).options).toEqual(['1 个', '2 个', '3 个', '4 个']);
  expect(aiDecisionSchema.safeParse({ kind: 'count', options: ['2 个', '1 个', '3 个', '4 个'] }).success).toBe(false);
  expect(aiDecisionSchema.safeParse({ kind: 'replace', count: 3, options: ['确认生成', '取消'] }).success).toBe(false);
  expect(aiDecisionSchema.parse({ kind: 'discussion', options: ['1 个', '2 个'] }).kind).toBe('discussion');
  expect(quantityQuestion(5).reply).toBe('单轮最多画 4 个，请调整数量后继续：');
});

it('动作可以带来源编号，目标复核只接受约定字段', () => {
  expect(aiActionSchema.parse({ action: 'generate', count: 2, source: 'unclear', targets: ['A1', 'B1'] })).toMatchObject({ source: 'unclear' });
  expect(aiSourceReviewSchema.parse({ source: 'A1', relation: 'refine' }).relation).toBe('refine');
  for (const value of [{ relation: 'answer' }, { source: 'A1', relation: 'edit' }, { source: 'A1', svg: '<svg/>' }]) {
    expect(aiSourceReviewSchema.safeParse(value).success).toBe(false);
  }
});

it.each([
  { command: 'recover' }, { command: 'recover', count: 1, retained: ['x'] }, { retained: ['x'] },
  { command: 'replace', count: 1 }, { command: 'choose-count', count: '1' },
  { command: 'choose-count', count: 1, chatOnly: true }, { command: 'accept', count: 1 },
])('拒绝矛盾的用户事件 %#', fields => {
  expect(aiGenerateSchema.safeParse({ prompt: '原请求', ...fields }).success).toBe(false);
});
