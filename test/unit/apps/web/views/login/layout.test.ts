import { describe, it, expect } from 'vitest';
import { layout, mask } from '@src/web/views/login/layout';

describe('登录页', () => {
  it.each([
    [1440, 900, 409],
    [1280, 800, 425],
    [375, 812, 373],
    [320, 568, 318],
  ])('%i × %i 卡片对齐砖缝', (width, height, expected) => {
    const page = layout(width, height);
    const w = parseFloat(page.card.width);
    expect(Math.round(w)).toBe(expected);
    const edge = (width - w) / 2 + parseFloat(page.card.left) - 1;
    expect(edge / page.size).toBeCloseTo(Math.round(edge / page.size));
    expect(page.tiles.at(-1)!.distance).toBeGreaterThan(page.tiles[0]!.distance);
  });
  it('遮罩只依赖位置，组合字符只占一格', () => {
    expect(mask('ab')).toEqual(mask('👩‍💻好'));
    expect(mask('')).toEqual([]);
    expect(new Set(mask('abcdefghijkl')).size).toBe(12);
  });
});
