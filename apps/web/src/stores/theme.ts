import { defineStore } from 'pinia';
import { ref } from 'vue';

export const THEME_STORAGE_KEY = 'rinova:invert';

export const useThemeStore = defineStore('theme', () => {
  const invert = ref(false);

  function apply(): void {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('invert', invert.value);
    }
  }

  function init(): void {
    try {
      invert.value = globalThis.localStorage?.getItem(THEME_STORAGE_KEY) === '1';
    } catch {
      invert.value = false;
    }
    apply();
  }

  function toggle(): void {
    invert.value = !invert.value;
    try {
      globalThis.localStorage?.setItem(THEME_STORAGE_KEY, invert.value ? '1' : '0');
    } catch {
      void 0;
    }
    apply();
  }

  return { invert, init, toggle, apply };
});
