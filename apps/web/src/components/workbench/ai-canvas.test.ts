import {
  DEFAULT_TRANSFORM,
  composeTransformMatrix,
  multiplyMatrices,
  isIdentityMatrix,
} from '@rinova/shared';
import { expect, it } from 'vitest';
import {
  revise,
  restoreVersion,
  atLatest,
  sendsMessage,
  acceptPatch,
  board,
  commit,
  inverse,
  render,
  same,
  travel,
  workspace,
} from './ai-canvas';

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

it('返回初稿再续改保留旧分支、各版手调与其他候选', () => {
  const w = workspace(item),
    other = workspace(item);
  revise(w, '缩小', '小圆', item.svg.replace('r="6"', 'r="3"'));
  commit(w, { ...w.current, transform });
  const hand = render(w.current);
  revise(w, '放大', '大圆', item.svg.replace('r="6"', 'r="7"'));
  travel(w, true);
  expect(w.current.version).toBe(2);
  expect(render(w.current)).toBe(hand);
  travel(w, false);
  expect(w.current.version).toBe(3);
  restoreVersion(w, 1);
  revise(w, '微调', '另一版', item.svg.replace('r="6"', 'r="5"'));
  expect(w.versions.map((v) => v.parent)).toEqual([undefined, 1, 2, 1]);
  restoreVersion(w, 2);
  expect(render(w.current)).toBe(hand);
  expect(w.redo).toEqual([]);
  expect(other.versions).toHaveLength(1);
  expect(render(other.current)).toBe(item.svg);
});
it('最新消息使用两像素容差，组字或换行时不发出请求', () => {
  const el = { clientHeight: 100, scrollTop: 98, scrollHeight: 200 };
  expect(atLatest(el)).toBe(true);
  expect(atLatest({ ...el, scrollTop: 97.9 })).toBe(false);
  expect(atLatest({ ...el, scrollHeight: 90, scrollTop: 0 })).toBe(true);
  const e = { key: 'Enter', shiftKey: false, keyCode: 13, isComposing: false };
  expect(sendsMessage(e)).toBe(true);
  expect(sendsMessage({ ...e, shiftKey: true })).toBe(false);
  expect(sendsMessage({ ...e, keyCode: 229 })).toBe(false);
  expect(sendsMessage({ ...e, isComposing: true })).toBe(false);
});

it('各候选单独维护显示名称与英文标识且保留初始值作为回退', () => {
  const first = workspace(item);
  const second = workspace({ ...item, id: '2', name: '方形', suggestedSlug: 'square' });
  first.candidate.name = '徽章圆';
  first.candidate.suggestedSlug = 'badge-circle';
  first.slugTouched = true;
  expect(first.initialName).toBe('圆形');
  expect(first.initialSlug).toBe('circle');
  expect(first.candidate.name).toBe('徽章圆');
  expect(first.candidate.suggestedSlug).toBe('badge-circle');
  expect(second.candidate.name).toBe('方形');
  expect(second.candidate.suggestedSlug).toBe('square');
  expect(second.slugTouched).toBe(false);
  expect(item.name).toBe('圆形');
  expect(item.suggestedSlug).toBe('circle');
});
