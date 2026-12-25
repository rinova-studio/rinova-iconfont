import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TOAST_ACTION_DURATION_MS,
  TOAST_DEFAULT_DURATION_MS,
  useToastStore,
} from '@src/web/stores/toast';

describe('useToastStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-dismisses standard notifications after 3.6s and supports manual dismissal', () => {
    const toast = useToastStore();
    const firstId = toast.show('已复制 SVG');
    const secondId = toast.show('连接失败', 'danger');
    expect(toast.items).toHaveLength(2);
    expect(toast.items[1]?.tone).toBe('danger');

    toast.dismiss(firstId);
    expect(toast.items.map((item) => item.id)).toEqual([secondId]);

    vi.advanceTimersByTime(TOAST_DEFAULT_DURATION_MS - 1);
    expect(toast.items).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toast.items).toHaveLength(0);
  });

  it('keeps action notifications for 6s and runs action callback once when triggered', () => {
    const toast = useToastStore();
    const onUndo = vi.fn();
    const id = toast.show('已从图标篮移除 2 枚图标', {
      tone: 'ok',
      action: { label: '撤销', onClick: onUndo },
    });

    vi.advanceTimersByTime(TOAST_DEFAULT_DURATION_MS + 500);
    expect(toast.items).toHaveLength(1);

    toast.triggerAction(id);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(toast.items).toHaveLength(0);

    vi.advanceTimersByTime(TOAST_ACTION_DURATION_MS);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
