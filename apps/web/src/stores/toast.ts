import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastTone = 'default' | 'danger';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export const useToastStore = defineStore('toast', () => {
  const items = ref<ToastItem[]>([]);
  let nextId = 1;

  function dismiss(id: number): void {
    items.value = items.value.filter((item) => item.id !== id);
  }

  function show(message: string, tone: ToastTone = 'default'): void {
    const id = nextId;
    nextId += 1;
    items.value.push({ id, message, tone });
    globalThis.setTimeout(() => dismiss(id), 2400);
  }

  return { items, show, dismiss };
});
