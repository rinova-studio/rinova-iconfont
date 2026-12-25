import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearModalLayers,
  consumeModalEscape,
  getModalStackSize,
  handleModalStackEscape,
  pushModalLayer,
  removeModalLayer,
  shouldCloseOverlayOnEscape,
} from '@src/web/components/base/escape-guard';

function mockRoot(matches: string[]): Pick<Document, 'querySelector'> {
  return {
    querySelector(selector: string) {
      const hit = matches.some((item) => selector.includes(item));
      return hit ? ({} as Element) : null;
    },
  };
}

describe('shouldCloseOverlayOnEscape', () => {
  it('returns false for non-Escape keys or defaultPrevented events', () => {
    const empty = mockRoot([]);
    expect(shouldCloseOverlayOnEscape({ key: 'Enter', defaultPrevented: false }, 'drawer', empty)).toBe(false);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: true }, 'modal', empty)).toBe(false);
  });

  it('prevents closing drawer or modal when a popper/listbox/tooltip is open', () => {
    const popper = mockRoot(['[role="listbox"]']);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: false }, 'drawer', popper)).toBe(false);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: false }, 'modal', popper)).toBe(false);
  });

  it('prevents closing drawer when a modal is stacked on top, while allowing the modal to close', () => {
    const withModal = mockRoot(['.modal-mask']);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: false }, 'drawer', withModal)).toBe(false);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: false }, 'modal', withModal)).toBe(true);
  });

  it('allows closing drawer or modal when no higher overlay is active', () => {
    const empty = mockRoot([]);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: false }, 'drawer', empty)).toBe(true);
    expect(shouldCloseOverlayOnEscape({ key: 'Escape', defaultPrevented: false }, 'modal', empty)).toBe(true);
  });
});

it('重连对话框在上层时 Escape 不关闭底层弹窗、抽屉或工作台', () => {
  const root = mockRoot(['dialog[data-auth-reconnect][open]']);
  const key = { key: 'Escape', defaultPrevented: false };
  expect(shouldCloseOverlayOnEscape(key, 'drawer', root)).toBe(false);
  expect(shouldCloseOverlayOnEscape(key, 'modal', root)).toBe(false);
});

function escapeKey() {
  return Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
}

it('管理弹窗关闭后同一次 Esc 不清空底层选择，下一次 Esc 仍可操作', () => {
  const event = escapeKey();
  expect(consumeModalEscape(event, mockRoot(['.modal-mask']))).toBe(true);
  const afterClose = mockRoot([]);
  expect(shouldCloseOverlayOnEscape(event, 'drawer', afterClose)).toBe(false);
  expect(shouldCloseOverlayOnEscape(escapeKey(), 'drawer', afterClose)).toBe(true);
});

it('弹窗不消费属于上层下拉菜单或重连对话框的 Esc', () => {
  for (const layer of ['[role="listbox"]', 'dialog[data-auth-reconnect][open]']) {
    const event = escapeKey();
    expect(consumeModalEscape(event, mockRoot([layer]))).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  }
});

describe('modal escape stack', () => {
  afterEach(() => {
    clearModalLayers();
  });

  it('closes top closable modal stacked above a closable=false modal, then blocks Esc on the bottom modal', () => {
    const bottomId = Symbol('token-modal');
    const topId = Symbol('manual-copy-modal');
    const closeBottom = vi.fn(() => removeModalLayer(bottomId));
    const closeTop = vi.fn(() => removeModalLayer(topId));

    pushModalLayer({ id: bottomId, closable: () => false, onClose: closeBottom });
    pushModalLayer({ id: topId, closable: () => true, onClose: closeTop });
    expect(getModalStackSize()).toBe(2);

    const firstEsc = escapeKey();
    const firstStop = vi.spyOn(firstEsc, 'stopPropagation');
    expect(handleModalStackEscape(firstEsc, mockRoot(['.modal-mask']))).toBe('closed');
    expect(firstEsc.defaultPrevented).toBe(true);
    expect(firstStop).toHaveBeenCalledTimes(1);
    expect(closeTop).toHaveBeenCalledTimes(1);
    expect(closeBottom).not.toHaveBeenCalled();
    expect(getModalStackSize()).toBe(1);

    const secondEsc = escapeKey();
    const secondStop = vi.spyOn(secondEsc, 'stopPropagation');
    expect(handleModalStackEscape(secondEsc, mockRoot(['.modal-mask']))).toBe('blocked');
    expect(secondEsc.defaultPrevented).toBe(true);
    expect(secondStop).toHaveBeenCalledTimes(1);
    expect(closeBottom).not.toHaveBeenCalled();
    expect(getModalStackSize()).toBe(1);
  });

  it('closes stacked closable modals strictly from top to bottom one Esc at a time', () => {
    const firstId = Symbol('first');
    const secondId = Symbol('second');
    const order: string[] = [];

    pushModalLayer({
      id: firstId,
      closable: () => true,
      onClose: () => {
        order.push('first');
        removeModalLayer(firstId);
      },
    });
    pushModalLayer({
      id: secondId,
      closable: () => true,
      onClose: () => {
        order.push('second');
        removeModalLayer(secondId);
      },
    });

    expect(handleModalStackEscape(escapeKey(), mockRoot(['.modal-mask']))).toBe('closed');
    expect(order).toEqual(['second']);
    expect(getModalStackSize()).toBe(1);

    expect(handleModalStackEscape(escapeKey(), mockRoot(['.modal-mask']))).toBe('closed');
    expect(order).toEqual(['second', 'first']);
    expect(getModalStackSize()).toBe(0);
  });

  it('does not swallow Esc when an active popper or reconnect dialog sits above a closable=false modal', () => {
    const bottomId = Symbol('locked');
    pushModalLayer({ id: bottomId, closable: () => false, onClose: vi.fn() });

    for (const layer of ['[role="listbox"]', 'dialog[data-auth-reconnect][open]']) {
      const esc = escapeKey();
      const stop = vi.spyOn(esc, 'stopPropagation');
      expect(handleModalStackEscape(esc, mockRoot(['.modal-mask', layer]))).toBe('ignored');
      expect(esc.defaultPrevented).toBe(false);
      expect(stop).not.toHaveBeenCalled();
    }
  });
});
