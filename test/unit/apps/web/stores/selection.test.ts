import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSelectionStore } from '@src/web/stores/selection';

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('useSelectionStore', () => {
  it('toggles exact ids in select mode and builds ids selection payload', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.toggle('i1');
    selection.toggle('i2');

    expect(selection.selectedCount).toBe(2);
    expect(selection.hasSelection).toBe(true);
    expect(selection.isSelected('i1')).toBe(true);
    expect(selection.isSelected('i3')).toBe(false);
    expect(selection.toSelection()).toEqual({ mode: 'ids', ids: ['i1', 'i2'] });

    selection.toggle('i1');
    expect(selection.selectedCount).toBe(1);
    expect(selection.isSelected('i1')).toBe(false);
    expect(selection.toSelection()).toEqual({ mode: 'ids', ids: ['i2'] });

    selection.clear();
    expect(selection.selectedCount).toBe(0);
    expect(selection.hasSelection).toBe(false);
    expect(selection.toSelection()).toBeNull();
  });

  it('ignores toggles outside select mode and clears selection when exiting', () => {
    const selection = useSelectionStore();
    selection.toggle('i1');
    expect(selection.selectedCount).toBe(0);
    expect(selection.toSelection()).toBeNull();

    selection.toggleSelectMode();
    expect(selection.selectMode).toBe(true);
    selection.toggle('i1');
    expect(selection.selectedCount).toBe(1);

    selection.toggleSelectMode();
    expect(selection.selectMode).toBe(false);
    expect(selection.selectedCount).toBe(0);
    expect(selection.toSelection()).toBeNull();
  });

  it('selects all matching icons across pages with complement exclusions', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.syncContext({ q: '首页', groupId: 'g1' });
    selection.setTotal(25);
    selection.selectAll();

    expect(selection.mode).toBe('complement');
    expect(selection.selectedCount).toBe(25);
    expect(selection.isSelected('icon-on-page-3')).toBe(true);
    expect(selection.toSelection()).toEqual({
      mode: 'complement',
      filter: { q: '首页', groupId: 'g1' },
      excludeIds: [],
    });

    selection.toggle('icon-on-page-3');
    expect(selection.selectedCount).toBe(24);
    expect(selection.isSelected('icon-on-page-3')).toBe(false);
    expect(selection.toSelection()).toEqual({
      mode: 'complement',
      filter: { q: '首页', groupId: 'g1' },
      excludeIds: ['icon-on-page-3'],
    });

    selection.toggle('icon-on-page-3');
    expect(selection.selectedCount).toBe(25);
    expect(selection.excludeIds).toEqual([]);

    selection.selectAll(25);
    expect(selection.selectedCount).toBe(25);
    expect(selection.excludeIds).toEqual([]);
  });

  it('inverts across all pages from ids to complement and back', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.syncContext({ q: '', groupId: 'ungrouped' });
    selection.setTotal(25);
    selection.toggle('a');
    selection.toggle('b');
    selection.toggle('c');
    expect(selection.selectedCount).toBe(3);

    selection.invert();
    expect(selection.mode).toBe('complement');
    expect(selection.selectedCount).toBe(22);
    expect(selection.isSelected('a')).toBe(false);
    expect(selection.isSelected('z')).toBe(true);
    expect(selection.toSelection()).toEqual({
      mode: 'complement',
      filter: { groupId: 'ungrouped' },
      excludeIds: ['a', 'b', 'c'],
    });

    selection.invert();
    expect(selection.mode).toBe('ids');
    expect(selection.selectedCount).toBe(3);
    expect(selection.isSelected('a')).toBe(true);
    expect(selection.isSelected('z')).toBe(false);
    expect(selection.toSelection()).toEqual({ mode: 'ids', ids: ['a', 'b', 'c'] });
  });

  it('omits empty filter in project-wide complement selection', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.syncContext({ q: '   ', groupId: 'all' });
    selection.selectAll(12);

    expect(selection.toSelection()).toEqual({
      mode: 'complement',
      excludeIds: [],
    });
  });

  it('returns null payload when no icon matches or nothing is selected', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.selectAll(0);
    expect(selection.selectedCount).toBe(0);
    expect(selection.toSelection()).toBeNull();

    selection.setTotal(3);
    expect(selection.selectedCount).toBe(3);
    selection.invert();
    expect(selection.selectedCount).toBe(0);
    expect(selection.toSelection()).toBeNull();
  });

  it('resets selection when the filter context changes', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.syncContext({ q: '', groupId: 'all' });
    selection.toggle('a');
    expect(selection.selectedCount).toBe(1);

    selection.syncContext({ q: '   ', groupId: 'all' });
    expect(selection.selectedCount).toBe(1);

    selection.syncContext({ q: ' 首页 ', groupId: 'all' });
    expect(selection.filter).toEqual({ q: '首页', groupId: '' });
    expect(selection.selectedCount).toBe(0);
    expect(selection.mode).toBe('ids');
    expect(selection.toSelection()).toBeNull();

    selection.setTotal(10);
    selection.selectAll();
    expect(selection.selectedCount).toBe(10);
    selection.syncContext({ q: '首页', groupId: 'g2' });
    expect(selection.selectedCount).toBe(0);
    expect(selection.excludeIds).toEqual([]);
    expect(selection.toSelection()).toBeNull();
  });

  it('recomputes complement count when total updates and resets everything', () => {
    const selection = useSelectionStore();
    selection.enterSelectMode();
    selection.syncContext({ q: '', groupId: '' });
    selection.setTotal(10);
    selection.selectAll();
    selection.toggle('x');
    expect(selection.selectedCount).toBe(9);

    selection.setTotal(8);
    expect(selection.selectedCount).toBe(7);

    selection.resetAll();
    expect(selection.selectMode).toBe(false);
    expect(selection.mode).toBe('ids');
    expect(selection.selectedCount).toBe(0);
    expect(selection.filter).toEqual({ q: '', groupId: '' });
    expect(selection.total).toBe(0);
    expect(selection.toSelection()).toBeNull();
  });
});
