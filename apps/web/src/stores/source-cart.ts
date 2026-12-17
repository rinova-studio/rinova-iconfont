import type { SourceIconItem } from '@rinova/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { iconResultKey } from '../utils/sources';

export const useSourceCartStore = defineStore('source-cart', () => {
  const items = ref<SourceIconItem[]>([]);

  const count = computed(() => items.value.length);

  function has(sourceId: string, iconKey: string): boolean {
    const key = `${sourceId}:${iconKey}`;
    return items.value.some((item) => iconResultKey(item) === key);
  }

  function isInCart(icon: Pick<SourceIconItem, 'sourceId' | 'iconKey'>): boolean {
    const key = iconResultKey(icon);
    return items.value.some((item) => iconResultKey(item) === key);
  }

  function add(icon: SourceIconItem): void {
    const key = iconResultKey(icon);
    if (items.value.some((item) => iconResultKey(item) === key)) {
      return;
    }
    items.value.push(icon);
  }

  function remove(sourceId: string, iconKey: string): void {
    const key = `${sourceId}:${iconKey}`;
    items.value = items.value.filter((item) => iconResultKey(item) !== key);
  }

  function removeByKey(key: string): void {
    items.value = items.value.filter((item) => iconResultKey(item) !== key);
  }

  function removeMany(keys: string[]): void {
    const target = new Set(keys);
    items.value = items.value.filter((item) => !target.has(iconResultKey(item)));
  }

  function toggle(icon: SourceIconItem): void {
    if (isInCart(icon)) {
      remove(icon.sourceId, icon.iconKey);
    } else {
      add(icon);
    }
  }

  function clear(): void {
    items.value = [];
  }

  return {
    items,
    count,
    has,
    isInCart,
    add,
    remove,
    removeByKey,
    removeMany,
    toggle,
    clear,
  };
});
