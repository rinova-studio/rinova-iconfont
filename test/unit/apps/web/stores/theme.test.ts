import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  THEME_INVERT_KEY,
  THEME_OPTIONS,
  THEME_PALETTE_KEY,
  isThemePalette,
  useThemeStore,
} from '@src/web/stores/theme';

describe('useThemeStore', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    setActivePinia(createPinia());
    storage.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, value);
        },
        removeItem: (key: string) => {
          storage.delete(key);
        },
      },
    });
  });

  it('defines the three Milestone 05 theme palettes and validates ids', () => {
    expect(THEME_OPTIONS.map((item) => [item.id, item.swatch])).toEqual([
      ['slate', '#33599A'],
      ['terracotta', '#AC4933'],
      ['sage', '#2E6B5B'],
    ]);
    expect(isThemePalette('slate')).toBe(true);
    expect(isThemePalette('terracotta')).toBe(true);
    expect(isThemePalette('sage')).toBe(true);
    expect(isThemePalette('violet')).toBe(false);
  });

  it('persists and restores palette and dark mode combinations across reloads', () => {
    const store = useThemeStore();
    store.init();
    expect(store.palette).toBe('slate');
    expect(store.invert).toBe(false);

    store.setPalette('terracotta');
    store.toggle();
    expect(storage.get(THEME_PALETTE_KEY)).toBe('terracotta');
    expect(storage.get(THEME_INVERT_KEY)).toBe('1');

    setActivePinia(createPinia());
    const reloaded = useThemeStore();
    reloaded.init();
    expect(reloaded.palette).toBe('terracotta');
    expect(reloaded.invert).toBe(true);
    expect(reloaded.currentThemeOption.label).toBe('陶土柔砂');
  });
});
