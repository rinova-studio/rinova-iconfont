import { expect, it } from 'vitest';
import { availableSlug } from '@src/web/components/workbench/ai-selection';

it('同名新版本不覆盖原草稿或同批项目', () => {
  const taken = new Set(['hill']);
  expect(availableSlug('hill', taken)).toBe('hill-v2');
  expect(availableSlug('hill', taken)).toBe('hill-v3');
  expect(availableSlug('lake', taken)).toBe('lake');
  expect(availableSlug('lake', taken)).toBe('lake-v2');
});

it('标识过长时先截短再加编号，不留下连续的连字符', () => {
  const long = 'a'.repeat(53) + '-tail-name';
  const taken = new Set([long]);
  expect(availableSlug(long, taken)).toBe('a'.repeat(53) + '-v2');
});
