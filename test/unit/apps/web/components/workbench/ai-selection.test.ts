import { expect, it } from 'vitest';
import { availableSlug, exitCandidateMulti, pickCandidate } from '@src/web/components/workbench/ai-selection';

it('单选切换不累计，纯预览后点回保留，再点当前取消', () => {
  expect(pickCandidate([], 0, 0, false)).toEqual([0]);
  expect(pickCandidate([0], 0, 1, false)).toEqual([1]);
  expect(pickCandidate([1], 2, 1, false)).toEqual([1]);
  expect(pickCandidate([1], 1, 1, false)).toEqual([]);
});
it('多选追加，跳回已有项不误删，只取消当前项', () => {
  const pair = pickCandidate([0], 0, 2, true);
  expect(pair).toEqual([0, 2]);
  expect(pickCandidate(pair, 2, 0, true)).toEqual(pair);
  expect(pickCandidate(pair, 0, 0, true)).toEqual([2]);
});
it('退出多选清空批选并回到当前单项预览，已加入草稿项不重复勾选', () => {
  expect(exitCandidateMulti(1, 3, false)).toEqual([1]);
  expect(exitCandidateMulti(1, 3, true)).toEqual([]);
  expect(exitCandidateMulti(0, 0, false)).toEqual([]);
});
it('同名新版本不覆盖原草稿或同批项目', () => {
  const taken = new Set(['hill']);
  expect(availableSlug('hill', taken)).toBe('hill-v2');
  expect(availableSlug('hill', taken)).toBe('hill-v3');
});
