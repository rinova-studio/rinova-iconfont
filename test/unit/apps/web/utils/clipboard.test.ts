import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeClipboardText } from '@src/web/utils/clipboard';

describe('writeClipboardText', () => {
  const originalNavigator = globalThis.navigator;
  const originalDocument = globalThis.document;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
    });
  });

  it('prefers navigator.clipboard.writeText in secure contexts', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { writeText } },
      configurable: true,
    });

    const ok = await writeClipboardText('rn_pat_example_secret');
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('rn_pat_example_secret');
  });

  it('falls back to ephemeral textarea copy on HTTP/non-secure contexts and clears secret value', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
    });

    const removed = vi.fn();
    const appended: Array<{ value: string; attrs: Record<string, string> }> = [];
    const fakeTextarea = {
      value: '',
      attrs: {} as Record<string, string>,
      style: {} as Record<string, string>,
      setAttribute(name: string, val: string) {
        this.attrs[name] = val;
      },
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
      remove: removed,
    };

    Object.defineProperty(globalThis, 'document', {
      value: {
        activeElement: null,
        body: {
          appendChild(el: typeof fakeTextarea) {
            appended.push(el);
          },
        },
        createElement: vi.fn(() => fakeTextarea),
        execCommand: vi.fn(() => true),
      },
      configurable: true,
    });

    const ok = await writeClipboardText('rn_pat_http_secret');
    expect(ok).toBe(true);
    expect(appended).toHaveLength(1);
    expect(fakeTextarea.attrs.autocomplete).toBe('off');
    expect(fakeTextarea.attrs.spellcheck).toBe('false');
    expect(fakeTextarea.attrs['aria-hidden']).toBe('true');
    // 复制完成后立即清空并从 DOM 移除，不残留敏感明文
    expect(fakeTextarea.value).toBe('');
    expect(removed).toHaveBeenCalledTimes(1);
  });

  it('returns false when both Clipboard API and execCommand fallback fail', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        clipboard: {
          writeText: vi.fn(async () => {
            throw new Error('blocked');
          }),
        },
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: undefined,
      configurable: true,
    });

    const ok = await writeClipboardText('rn_pat_blocked');
    expect(ok).toBe(false);
  });
});
