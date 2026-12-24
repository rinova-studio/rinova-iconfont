import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastTone = 'default' | 'ok' | 'warn' | 'danger' | 'ai';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  tone?: ToastTone;
  duration?: number;
  action?: ToastAction;
}

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

export const TOAST_DEFAULT_DURATION_MS = 3600;
export const TOAST_ACTION_DURATION_MS = 6000;

export const useToastStore = defineStore('toast', () => {
  const items = ref<ToastItem[]>([]);
  const timers = new Map<number, ReturnType<typeof globalThis.setTimeout>>();
  let nextId = 1;

  function dismiss(id: number): void {
    const timer = timers.get(id);
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
      timers.delete(id);
    }
    items.value = items.value.filter((item) => item.id !== id);
  }

  function triggerAction(id: number): void {
    const found = items.value.find((item) => item.id === id);
    if (!found?.action) {
      return;
    }
    const fn = found.action.onClick;
    dismiss(id);
    fn();
  }

  function show(message: string, options: ToastTone | ToastOptions = 'default'): number {
    const normalized: ToastOptions =
      typeof options === 'string' ? { tone: options } : options;
    const tone: ToastTone = normalized.tone ?? 'default';
    const duration =
      normalized.duration ??
      (normalized.action ? TOAST_ACTION_DURATION_MS : TOAST_DEFAULT_DURATION_MS);

    const id = nextId;
    nextId += 1;
    items.value.push({
      id,
      message,
      tone,
      ...(normalized.action ? { action: normalized.action } : {}),
    });

    if (duration > 0) {
      const timer = globalThis.setTimeout(() => {
        timers.delete(id);
        dismiss(id);
      }, duration);
      timers.set(id, timer);
    }
    return id;
  }

  return { items, show, dismiss, triggerAction };
});
