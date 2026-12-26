import type { AiRegionSelection } from '@rinova/shared';

// 局部精修的选区，坐标都在 24 × 24 画板内。
const SIZE = 24;
export const DEFAULT_REGION: Readonly<AiRegionSelection> = { x: 6, y: 6, width: 12, height: 12 };

export interface GridPoint { x: number; y: number }
const clamp = (value: number, max: number, min = 0) => Math.max(min, Math.min(max, value));

// 指针位置换算成画板坐标，按四分之一格对齐。
export function gridPoint(
  pointer: { clientX: number; clientY: number },
  box: { left: number; top: number; width: number; height: number },
): GridPoint {
  const snap = (offset: number, length: number) => clamp(Math.round((offset / length) * SIZE * 4) / 4, SIZE);
  return { x: snap(pointer.clientX - box.left, box.width), y: snap(pointer.clientY - box.top, box.height) };
}

// 不足一格的拖动当作误触，保留原来的选区。
export function regionBetween(a: GridPoint, b: GridPoint): AiRegionSelection | undefined {
  const width = Math.abs(a.x - b.x);
  const height = Math.abs(a.y - b.y);
  if (width < 1 || height < 1) return;
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height };
}

const steps: Record<string, GridPoint> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};
// 方向键移动选区，按住 Shift 改大小，始终留在画板内。
export function nudgeRegion(region: AiRegionSelection, key: string, resize: boolean): AiRegionSelection | undefined {
  const step = steps[key];
  if (!step) return;
  return resize ? {
    ...region,
    width: clamp(region.width + step.x, SIZE - region.x, 1),
    height: clamp(region.height + step.y, SIZE - region.y, 1),
  } : { ...region, x: clamp(region.x + step.x, SIZE - region.width), y: clamp(region.y + step.y, SIZE - region.height) };
}

export function regionLabel(region: AiRegionSelection): string {
  return `选区 ${region.width} × ${region.height}，左上角 ${region.x}, ${region.y}`;
}
