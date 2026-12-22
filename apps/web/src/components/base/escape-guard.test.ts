import { describe, expect, it } from 'vitest';
import { consumeModalEscape, shouldCloseOverlayOnEscape } from './escape-guard';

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
