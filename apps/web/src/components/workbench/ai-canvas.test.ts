import {
  DEFAULT_TRANSFORM,
  composeTransformMatrix,
  multiplyMatrices,
  isIdentityMatrix,
} from '@rinova/shared';
import { expect, it } from 'vitest';
import { acceptPatch, board, commit, inverse, render, same, travel, workspace } from './ai-canvas';

const item = {
  id: '1',
  name: '圆形',
  suggestedSlug: 'circle',
  svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>',
  pathLength: 0,
  repaired: false,
};
const transform = {
  ...DEFAULT_TRANSFORM,
  rotate: 90 as const,
  flipH: true,
  scale: 105,
  offsetX: 5,
};
it('每个候选独立记录，暂存不随新操作变化，撤销后修改清除重做', () => {
  const first = workspace(item),
    second = workspace({ ...item, id: '2' });
  commit(first, { svg: item.svg, transform });
  const staged = render(first.current);
  commit(first, first.initial);
  expect(render(first.current)).not.toEqual(staged);
  travel(first, true);
  expect(render(first.current)).toEqual(staged);
  travel(first, false);
  expect(same(first.current, first.initial)).toBe(true);
  travel(first, true);
  commit(first, { svg: item.svg, transform: { ...transform, scale: 110 } });
  expect(first.redo).toHaveLength(0);
  expect(second.undo).toHaveLength(0);
  expect(second.current).toEqual(second.initial);
});
it('变换后接受局部提案，复位保留局部内容，撤回回到上一份副本', () => {
  const matrix = composeTransformMatrix(board, transform);
  expect(isIdentityMatrix(multiplyMatrices(matrix, inverse(matrix)))).toBe(true);
  const w = workspace(item, transform);
  commit(w, acceptPatch(item.svg.replace('r="6"', 'r="4"'), transform));
  commit(w, { ...w.current, transform: DEFAULT_TRANSFORM });
  expect(render(w.current)).toContain('r="4"');
  travel(w, true);
  travel(w, true);
  expect(same(w.current, w.initial)).toBe(true);
});
it('非标准画板归一到 24 格并保持原比例', () => {
  const rendered = render({
    svg: '<svg viewBox="0 0 48 24"><path d="M0 0"/></svg>',
    transform: DEFAULT_TRANSFORM,
  });
  expect(rendered).toContain('viewBox="0 0 24 24"');
  expect(rendered).toContain('matrix(0.5 0 0 0.5 0 6)');
});
