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

export interface ModalLayerEntry {
  id: symbol;
  closable: () => boolean;
  onClose: () => void;
}

const modalStack: ModalLayerEntry[] = [];
let modalEscapeListenerAttached = false;

function onModalStackKeydown(event: KeyboardEvent): void {
  handleModalStackEscape(event);
}

function syncModalStackSideEffects(): void {
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('no-scroll', modalStack.length > 0);
  }
  if (typeof window === 'undefined') {
    return;
  }
  if (modalStack.length > 0 && !modalEscapeListenerAttached) {
    window.addEventListener('keydown', onModalStackKeydown, true);
    modalEscapeListenerAttached = true;
  } else if (modalStack.length === 0 && modalEscapeListenerAttached) {
    window.removeEventListener('keydown', onModalStackKeydown, true);
    modalEscapeListenerAttached = false;
  }
}

export function pushModalLayer(entry: ModalLayerEntry): void {
  const existingIndex = modalStack.findIndex((item) => item.id === entry.id);
  if (existingIndex !== -1) {
    modalStack.splice(existingIndex, 1);
  }
  modalStack.push(entry);
  syncModalStackSideEffects();
}

export function removeModalLayer(id: symbol): void {
  const existingIndex = modalStack.findIndex((item) => item.id === id);
  if (existingIndex === -1) {
    return;
  }
  modalStack.splice(existingIndex, 1);
  syncModalStackSideEffects();
}

export function clearModalLayers(): void {
  modalStack.length = 0;
  syncModalStackSideEffects();
}

export function getModalStackSize(): number {
  return modalStack.length;
}

export function handleModalStackEscape(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'preventDefault' | 'stopPropagation'>,
  root: Pick<Document, 'querySelector'> | null = typeof document !== 'undefined' ? document : null,
): 'closed' | 'blocked' | 'ignored' {
  if (modalStack.length === 0) {
    return 'ignored';
  }
  if (!shouldCloseOverlayOnEscape(event, 'modal', root)) {
    return 'ignored';
  }
  const top = modalStack[modalStack.length - 1];
  if (!top) {
    return 'ignored';
  }
  event.preventDefault();
  event.stopPropagation();
  if (!top.closable()) {
    return 'blocked';
  }
  top.onClose();
  return 'closed';
}
