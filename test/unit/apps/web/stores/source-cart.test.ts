import type { SourceIconItem } from '@rinova/shared';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSourceCartStore } from '@src/web/stores/source-cart';

function icon(sourceId: string, iconKey: string): SourceIconItem {
  return {
    sourceId,
    sourceCode: `code:${sourceId}`,
    sourceKind: 'iconify',
    sourceName: sourceId,
    iconKey,
    iconName: iconKey,
    displayName: iconKey,
    svg: '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>',
    width: 24,
    height: 24,
    viewBox: '0 0 24 24',
    author: '',
    license: 'MIT',
    licenseUrl: null,
    sourceUrl: null,
    collectionName: null,
    originalId: `${sourceId}:${iconKey}`,
    local: false,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('useSourceCartStore', () => {
  it('keeps cross-source selections deduplicated and toggles/removes items', () => {
    const cart = useSourceCartStore();
    const a = icon('s1', 'home');
    const b = icon('s2', 'home');
    cart.add(a);
    cart.add(a);
    cart.add(b);
    expect(cart.count).toBe(2);
    expect(cart.has('s1', 'home')).toBe(true);
    expect(cart.isInCart(b)).toBe(true);

    cart.toggle(a);
    expect(cart.count).toBe(1);
    expect(cart.isInCart(a)).toBe(false);
    cart.toggle(a);
    expect(cart.isInCart(a)).toBe(true);

    cart.remove('s2', 'home');
    expect(cart.items.map((item) => `${item.sourceId}:${item.iconKey}`)).toEqual(['s1:home']);

    cart.removeMany(['s1:home']);
    expect(cart.count).toBe(0);
  });

  it('clears all cart items', () => {
    const cart = useSourceCartStore();
    cart.add(icon('s1', 'a'));
    cart.add(icon('s1', 'b'));
    cart.clear();
    expect(cart.count).toBe(0);
    expect(cart.items).toEqual([]);
  });
});
