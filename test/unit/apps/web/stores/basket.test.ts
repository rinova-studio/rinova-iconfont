import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildBasketItemKey, useBasketStore } from '@src/web/stores/basket';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  const storage = makeMemoryStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });
});

describe('useBasketStore', () => {
  it('deduplicates items by project/type/release/icon key and supports removal', () => {
    const basket = useBasketStore();
    basket.bindUser('user-a');

    const input = {
      sourceType: 'draft' as const,
      sourceProjectId: 'proj-1',
      sourceProjectName: '项目一',
      sourceIconId: 'icon-1',
      slug: 'home',
      displayName: '首页',
      svg: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
      expectedSourceUpdatedAt: 1700000000000,
    };

    const first = basket.addMany([input, input]);
    expect(first).toEqual({ added: 1, skipped: 1 });
    expect(basket.count).toBe(1);
    expect(basket.has({ sourceProjectId: 'proj-1', sourceType: 'draft', sourceIconId: 'icon-1' })).toBe(true);

    const key = buildBasketItemKey({
      sourceProjectId: 'proj-1',
      sourceType: 'draft',
      sourceIconId: 'icon-1',
    });
    const removed = basket.removeKeys([key]);
    expect(removed).toHaveLength(1);
    expect(basket.count).toBe(0);

    expect(basket.restoreMany(removed)).toBe(1);
    expect(basket.count).toBe(1);

    const cleared = basket.clear();
    expect(cleared).toHaveLength(1);
    expect(basket.count).toBe(0);
    expect(basket.restoreMany(cleared)).toBe(1);
    expect(basket.count).toBe(1);
  });

  it('isolates basket items per user account', () => {
    const basket = useBasketStore();
    basket.bindUser('user-a');
    basket.addMany([
      {
        sourceType: 'release',
        sourceProjectId: 'proj-1',
        sourceProjectName: '项目一',
        sourceReleaseId: 'rel-1',
        sourceReleaseVersion: 'v1',
        sourceIconId: 'ri-1',
        slug: 'star',
        displayName: '收藏',
        svg: '<svg/>',
      },
    ]);
    expect(basket.count).toBe(1);

    basket.bindUser('user-b');
    expect(basket.count).toBe(0);

    basket.bindUser('user-a');
    expect(basket.count).toBe(1);
    expect(basket.items[0]!.slug).toBe('star');

    basket.bindUser(null);
    expect(basket.count).toBe(0);
  });
});
