import { expect, it } from 'vitest';
import { toggleVisible } from '@src/web/components/workbench/selection';

it('全选和取消当前结果保留筛选隐藏项并去重', () => {
  const all = toggleVisible(['hidden', 'a'], ['a', 'b', 'b']);
  expect(all).toEqual(['hidden', 'a', 'b']);
  expect(toggleVisible(all, ['a', 'b'])).toEqual(['hidden']);
  expect(toggleVisible(all, [])).toEqual(all);
});
