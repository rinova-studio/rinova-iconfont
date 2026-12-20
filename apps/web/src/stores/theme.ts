import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export type ThemePalette = 'slate' | 'terracotta' | 'sage';

export const THEME_PALETTE_KEY = 'rinova_theme';
export const THEME_INVERT_KEY = 'rinova_invert';
const LEGACY_INVERT_KEY = 'rinova:invert';

export const THEME_OPTIONS: ReadonlyArray<{
  id: ThemePalette;
  code: string;
  label: string;
  swatch: string;
}> = [
  { id: 'slate', code: '01', label: '雾蓝石青', swatch: '#33599A' },
  { id: 'terracotta', code: '02', label: '陶土柔砂', swatch: '#B5533C' },
  { id: 'sage', code: '03', label: '鼠尾草玉', swatch: '#2E6B5B' },
];

export function isThemePalette(value: unknown): value is ThemePalette {
  return value === 'slate' || value === 'terracotta' || value === 'sage';
}

export const useThemeStore = defineStore('theme', () => {
  const palette = ref<ThemePalette>('slate');
  const invert = ref(false);

  const currentThemeOption = computed(
    () => THEME_OPTIONS.find((item) => item.id === palette.value) ?? THEME_OPTIONS[0]!,
  );

  function apply(): void {
    if (typeof document === 'undefined') {
      return;
    }
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue;
      el.classList.remove('theme-slate', 'theme-terracotta', 'theme-sage');
      el.classList.add(`theme-${palette.value}`);
      el.classList.toggle('invert', invert.value);
    }
  }

  function init(): void {
    try {
      const savedPalette = globalThis.localStorage?.getItem(THEME_PALETTE_KEY);
      palette.value = isThemePalette(savedPalette) ? savedPalette : 'slate';
      const savedInvert =
        globalThis.localStorage?.getItem(THEME_INVERT_KEY) ??
        globalThis.localStorage?.getItem(LEGACY_INVERT_KEY);
      invert.value = savedInvert === '1';
    } catch {
      palette.value = 'slate';
      invert.value = false;
    }
    apply();
  }

  function setPalette(next: ThemePalette): void {
    if (!isThemePalette(next)) {
      return;
    }
    palette.value = next;
    try {
      globalThis.localStorage?.setItem(THEME_PALETTE_KEY, next);
    } catch {
      void 0;
    }
    apply();
  }

  function toggle(): void {
    invert.value = !invert.value;
    try {
      globalThis.localStorage?.setItem(THEME_INVERT_KEY, invert.value ? '1' : '0');
    } catch {
      void 0;
    }
    apply();
  }

  return {
    palette,
    invert,
    currentThemeOption,
    init,
    setPalette,
    toggle,
    apply,
  };
});
