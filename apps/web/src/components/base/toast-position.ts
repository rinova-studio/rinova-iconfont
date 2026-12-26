export interface RectBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ToastPositionInput {
  viewportWidth: number;
  viewportHeight: number;
  toastHeight: number;
  obstacles: RectBox[];
  baseBottom?: number;
  clearance?: number;
}

const DEFAULT_BASE_BOTTOM = 20;
const DEFAULT_CLEARANCE = 12;
const MOBILE_BREAKPOINT = 860;
const AI_MOBILE_BREAKPOINT = 760;

export function getToastHorizontalBounds(viewportWidth: number): { left: number; right: number } {
  if (viewportWidth <= MOBILE_BREAKPOINT) {
    return {
      left: 12,
      right: Math.max(12, viewportWidth - 12),
    };
  }
  const width = Math.min(380, Math.max(0, viewportWidth - 24));
  const right = Math.max(0, viewportWidth - 20);
  return {
    left: Math.max(0, right - width),
    right,
  };
}

export function computeToastBottomOffset(input: ToastPositionInput): number {
  const baseBottom = input.baseBottom ?? DEFAULT_BASE_BOTTOM;
  const clearance = input.clearance ?? DEFAULT_CLEARANCE;
  const { viewportWidth, viewportHeight } = input;
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return baseBottom;
  }

  const toastHeight = Math.max(input.toastHeight, 48);
  const { left: toastLeft, right: toastRight } = getToastHorizontalBounds(viewportWidth);
  const maxBottom = Math.max(baseBottom, Math.floor(viewportHeight * 0.4));

  const visibleOverlapping = input.obstacles
    .filter((rect) => {
      const width = rect.right - rect.left;
      const height = rect.bottom - rect.top;
      if (width <= 0 || height <= 0) {
        return false;
      }
      if (rect.bottom <= 0 || rect.top >= viewportHeight) {
        return false;
      }
      return rect.right > toastLeft && rect.left < toastRight;
    })
    .sort((a, b) => b.bottom - a.bottom);

  let bottom = baseBottom;
  for (const rect of visibleOverlapping) {
    const toastBottomY = viewportHeight - bottom;
    const toastTopY = toastBottomY - toastHeight;
    const intersectsVertically = toastTopY < rect.bottom + clearance && toastBottomY > rect.top - clearance;
    if (!intersectsVertically) {
      continue;
    }
    const candidateBottom = Math.ceil(viewportHeight - rect.top + clearance);
    if (candidateBottom > bottom) {
      bottom = Math.min(maxBottom, candidateBottom);
    }
  }

  return bottom;
}

export function collectBottomToolbarObstacles(
  doc: Document,
  viewportWidth: number,
): RectBox[] {
  const modalMasks = doc.querySelectorAll<HTMLElement>('.modal-mask');
  const elements: HTMLElement[] = [];

  if (modalMasks.length > 0) {
    const topMask = modalMasks[modalMasks.length - 1];
    if (topMask) {
      elements.push(...topMask.querySelectorAll<HTMLElement>('.modal-foot'));
    }
  } else {
    const selectors = [
      '.selection-dock.dock',
      '.basket-drawer .basket-foot',
      '.drawer .drawer-foot',
    ];
    // AI 创作的底部工具条在宽窄屏都可能与提示重叠。收起的面板已移出视口，不会被计入。
    for (const bar of ['.draft-tray-bar', '.tl-compare-drawer', '.inline-ruler-dock', '.composer-box', '.insp-footer']) {
      selectors.push('.ai-workspace ' + bar);
    }
    if (viewportWidth <= AI_MOBILE_BREAKPOINT) {
      selectors.push('.studio .composer');
    } else {
      selectors.push('.studio .samples', '.studio .bottom');
    }
    elements.push(...doc.querySelectorAll<HTMLElement>(selectors.join(', ')));
  }

  const rects: RectBox[] = [];
  for (const el of elements) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      rects.push({
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
      });
    }
  }
  return rects;
}
