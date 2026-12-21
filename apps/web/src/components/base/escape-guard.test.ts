import { describe, expect, it } from 'vitest';
import { shouldCloseOverlayOnEscape } from './escape-guard';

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
