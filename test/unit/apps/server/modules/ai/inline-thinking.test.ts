import { expect, it } from 'vitest';
import { thinkingFilter, withoutThinking } from '@src/server/modules/ai/inline-thinking.js';

function read(pieces: string[]) {
  const filter = thinkingFilter();
  return [...pieces.flatMap(piece => filter.push(piece)), ...filter.finish()];
}
const split = (text: string, size: number) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [];

it.each([
  ['<think>先想一想</think>{"action":"respond"}', '{"action":"respond"}'],
  ['\n <THINKING>\n一段 <svg> 和 </thin 残片\n</Thinking>\n\n正文', '正文'],
  ['<think>第一段</think>\n<think>第二段</think>  正文\n第二行', '正文\n第二行'],
  ['<think></think>正文', '正文'],
  ['<think>只想没说', ''],
  ['<think>只想没说</think>', ''],
])('只剥离开头的思考块，任意分片结果一致 %#', (raw, expected) => {
  for (const size of [1, 2, 3, 7, 1000]) expect(read(split(raw, size)).join('')).toBe(expected);
  expect(withoutThinking(raw)).toBe(expected);
});

it.each([
  ['<think>先想一想</think>{"action":"respond"}', '先想一想'],
  ['\n <THINKING>\n一段 <svg> 和 </thin 残片\n</Thinking>\n\n正文', '\n一段 <svg> 和 </thin 残片\n'],
  ['<think>第一段</think>\n<think>第二段</think>  正文\n第二行', '第一段\n\n第二段'],
  ['<think>只想没说，也没有写结束标签', '只想没说，也没有写结束标签'],
  ['正文里的 <think>标签</think> 保持原样', ''],
])('思考文字单独取出，任意分片结果一致 %#', (raw, expected) => {
  for (const size of [1, 2, 3, 7, 1000]) {
    const filter = thinkingFilter();
    let thought = '';
    for (const piece of split(raw, size)) {
      filter.push(piece);
      thought += filter.takeThought();
    }
    filter.finish();
    expect(thought + filter.takeThought()).toBe(expected);
    expect(filter.takeThought()).toBe('');
  }
});

it.each([
  ' \n{"action":"respond"}',
  '正文里的 <think>标签</think> 保持原样',
  '</think>孤立的结束标签',
  '<thin line="1">不是思考标签',
  '<thinker>也不是',
  '<svg viewBox="0 0 24 24"/>',
  '以半个标签结束 <thi',
  '<thi',
  '  ',
  '',
])('没有开头思考块时原样交付，不改变片段边界 %#', raw => {
  for (const size of [1, 2, 3, 7, 1000]) expect(read(split(raw, size))).toEqual(split(raw, size));
  expect(withoutThinking(raw)).toBe(raw);
});
