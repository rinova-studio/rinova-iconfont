import { expect, it } from 'vitest';
import { aiActionSchema, aiDecisionSchema, quantityQuestion, replacementQuestion } from '@src/shared/ai-intent.js';
import { aiGenerateSchema } from '@src/shared/ai.js';

it.each([
  {}, { count: 2 }, { action: 'generate', count: '2' }, { action: 'generate', count: 1, svg: '<svg/>' },
  { action: 'reply', reply: '好的', count: 1 }, { action: 'edit' }, { action: 'edit', svg: '' },
  { action: 'publish' }, { action: 'replace', count: 1 }, { action: 'accept' }, { action: 'recover' },
  { action: 'reply', reply: ' ', options: ['A', 'B'] }, { action: 'clarify', reply: '选哪个？', options: ['A'] },
])('不允许模型输出越权或混合动作 %#', value => {
  expect(aiActionSchema.safeParse(value).success).toBe(false);
});

it('按钮顺序和枚数由协议固定，替换与讨论各有独立类型', () => {
  expect(aiDecisionSchema.parse(quantityQuestion().decision).options).toEqual(['1 枚', '2 枚', '3 枚', '4 枚']);
  expect(aiDecisionSchema.safeParse({ kind: 'count', options: ['2 枚', '1 枚', '3 枚', '4 枚'] }).success).toBe(false);
  expect(aiDecisionSchema.parse(replacementQuestion(3).decision)).toMatchObject({ kind: 'replace', count: 3 });
  expect(aiDecisionSchema.safeParse(replacementQuestion(5).decision).success).toBe(false);
  expect(aiDecisionSchema.parse({ kind: 'discussion', options: ['1 枚', '2 枚'] }).kind).toBe('discussion');
});

it.each([
  { command: 'recover' }, { command: 'recover', count: 1, retained: ['x'] }, { retained: ['x'] },
  { command: 'replace', count: 1, replacePending: true }, { command: 'choose-count', count: '1' },
  { command: 'choose-count', count: 1, chatOnly: true }, { command: 'accept', count: 1 },
])('拒绝矛盾的用户事件 %#', fields => {
  expect(aiGenerateSchema.safeParse({ prompt: '原请求', ...fields }).success).toBe(false);
});
