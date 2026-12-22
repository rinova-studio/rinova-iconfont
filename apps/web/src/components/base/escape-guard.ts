export type OverlayKind = 'drawer' | 'modal';

export const ACTIVE_POPPER_SELECTOR =
  '[data-reka-popper-content-wrapper], [role="listbox"], [role="tooltip"], .near-popover';

export function hasActivePopperLayer(root: Pick<Document, 'querySelector'> | null): boolean {
  if (!root) {
    return false;
  }
  return Boolean(root.querySelector(ACTIVE_POPPER_SELECTOR));
}

export function hasActiveModalLayer(root: Pick<Document, 'querySelector'> | null): boolean {
  if (!root) {
    return false;
  }
  return Boolean(root.querySelector('.modal-mask'));
}

export function shouldCloseOverlayOnEscape(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented'>,
  kind: OverlayKind,
  root: Pick<Document, 'querySelector'> | null = typeof document !== 'undefined' ? document : null,
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) {
    return false;
  }
  if (root?.querySelector('dialog[data-auth-reconnect][open]') || hasActivePopperLayer(root)) {
    return false;
  }
  if (kind === 'drawer' && hasActiveModalLayer(root)) {
    return false;
  }
  return true;
}

// 捕获阶段先消费这次按键，再通知父级关闭。冒泡时弹窗节点可能已卸载。
export function consumeModalEscape(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'preventDefault'>,
  root?: Pick<Document, 'querySelector'> | null,
): boolean {
  if (!shouldCloseOverlayOnEscape(event, 'modal', root)) return false;
  event.preventDefault();
  return true;
}
