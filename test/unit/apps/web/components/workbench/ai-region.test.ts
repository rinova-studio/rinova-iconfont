import { aiRegionSelectionSchema } from '@rinova/shared';
import { expect, it } from 'vitest';
import { DEFAULT_REGION, gridPoint, nudgeRegion, regionBetween, regionLabel } from '@src/web/components/workbench/ai-region';

const box = { left: 100, top: 50, width: 240, height: 240 };

it('指针换算成 24 格坐标，按四分之一格对齐，超出画板时停在边缘', () => {
  expect(gridPoint({ clientX: 100, clientY: 50 }, box)).toEqual({ x: 0, y: 0 });
  expect(gridPoint({ clientX: 221, clientY: 173 }, box)).toEqual({ x: 12, y: 12.25 });
  expect(gridPoint({ clientX: 20, clientY: 900 }, box)).toEqual({ x: 0, y: 24 });
});

it('任意方向拖动得到同一选区，不足一格当作误触', () => {
  const region = { x: 3, y: 4, width: 6, height: 5 };
  expect(regionBetween({ x: 3, y: 4 }, { x: 9, y: 9 })).toEqual(region);
  expect(regionBetween({ x: 9, y: 4 }, { x: 3, y: 9 })).toEqual(region);
  expect(regionBetween({ x: 3, y: 4 }, { x: 3.75, y: 20 })).toBeUndefined();
  expect(regionBetween({ x: 3, y: 4 }, { x: 4, y: 5 })).toEqual({ x: 3, y: 4, width: 1, height: 1 });
});

it('方向键移动和缩放始终留在画板内，其他按键不处理', () => {
  expect(nudgeRegion(DEFAULT_REGION, 'ArrowLeft', false)).toEqual({ x: 5, y: 6, width: 12, height: 12 });
  expect(nudgeRegion(DEFAULT_REGION, 'ArrowDown', true)).toEqual({ x: 6, y: 6, width: 12, height: 13 });
  expect(nudgeRegion({ x: 12, y: 0, width: 12, height: 1 }, 'ArrowRight', false)).toMatchObject({ x: 12 });
  expect(nudgeRegion({ x: 12, y: 0, width: 12, height: 1 }, 'ArrowRight', true)).toMatchObject({ width: 12 });
  expect(nudgeRegion({ x: 12, y: 0, width: 12, height: 1 }, 'ArrowUp', true)).toMatchObject({ height: 1 });
  expect(nudgeRegion(DEFAULT_REGION, 'Enter', false)).toBeUndefined();
  let region = { ...DEFAULT_REGION };
  for (const key of ['ArrowRight', 'ArrowDown']) for (let i = 0; i < 40; i++) region = nudgeRegion(region, key, i % 2 > 0)!;
  expect(aiRegionSelectionSchema.safeParse(region).success).toBe(true);
  expect(region.x + region.width).toBeLessThanOrEqual(24);
  expect(DEFAULT_REGION).toEqual({ x: 6, y: 6, width: 12, height: 12 });
});

it('选区说明写明大小和位置', () => {
  expect(regionLabel(DEFAULT_REGION)).toBe('选区 12 × 12，左上角 6, 6');
});
