import type { IconFilter, IconSelection } from '@rinova/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export interface SelectionContextInput {
  q?: string;
  groupId?: string;
}

export interface SelectionContext {
  q: string;
  groupId: string;
}

function normalizeContext(input: SelectionContextInput): SelectionContext {
  const q = (input.q ?? '').trim();
  const rawGroupId = (input.groupId ?? '').trim();
  return {
    q,
    groupId: rawGroupId === 'all' ? '' : rawGroupId,
  };
}

function normalizeTotal(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

function sameContext(left: SelectionContext, right: SelectionContext): boolean {
  return left.q === right.q && left.groupId === right.groupId;
}

export const useSelectionStore = defineStore('selection', () => {
  const selectMode = ref(false);
  const mode = ref<'ids' | 'complement'>('ids');
  const ids = ref<string[]>([]);
  const excludeIds = ref<string[]>([]);
  const filter = ref<SelectionContext>({ q: '', groupId: '' });
  const total = ref(0);

  const idSet = computed(() => new Set(ids.value));
  const excludeSet = computed(() => new Set(excludeIds.value));

  const selectedCount = computed(() => {
    if (mode.value === 'ids') {
      return ids.value.length;
    }
    return Math.max(total.value - excludeIds.value.length, 0);
  });

  const hasSelection = computed(() => selectedCount.value > 0);

  function setSelectMode(next: boolean): void {
    selectMode.value = next;
    if (!next) {
      clear();
    }
  }

  function enterSelectMode(): void {
    selectMode.value = true;
  }

  function exitSelectMode(): void {
    selectMode.value = false;
    clear();
  }

  function toggleSelectMode(): void {
    setSelectMode(!selectMode.value);
  }

  function isSelected(iconId: string): boolean {
    if (mode.value === 'ids') {
      return idSet.value.has(iconId);
    }
    return !excludeSet.value.has(iconId);
  }

  function toggle(iconId: string): void {
    if (!selectMode.value || !iconId) {
      return;
    }
    if (mode.value === 'ids') {
      ids.value = idSet.value.has(iconId)
        ? ids.value.filter((item) => item !== iconId)
        : [...ids.value, iconId];
      return;
    }
    excludeIds.value = excludeSet.value.has(iconId)
      ? excludeIds.value.filter((item) => item !== iconId)
      : [...excludeIds.value, iconId];
  }

  function selectAll(nextTotal?: number): void {
    if (nextTotal !== undefined) {
      total.value = normalizeTotal(nextTotal);
    }
    mode.value = 'complement';
    ids.value = [];
    excludeIds.value = [];
  }

  function invert(nextTotal?: number): void {
    if (nextTotal !== undefined) {
      total.value = normalizeTotal(nextTotal);
    }
    if (mode.value === 'ids') {
      const previousIds = ids.value;
      mode.value = 'complement';
      ids.value = [];
      excludeIds.value = previousIds;
      return;
    }
    const previousExcluded = excludeIds.value;
    mode.value = 'ids';
    ids.value = previousExcluded;
    excludeIds.value = [];
  }

  function clear(): void {
    mode.value = 'ids';
    ids.value = [];
    excludeIds.value = [];
  }

  function resetAll(): void {
    selectMode.value = false;
    clear();
    filter.value = { q: '', groupId: '' };
    total.value = 0;
  }

  function syncContext(input: SelectionContextInput): void {
    const next = normalizeContext(input);
    if (sameContext(next, filter.value)) {
      return;
    }
    filter.value = next;
    clear();
  }

  function setTotal(nextTotal: number): void {
    total.value = normalizeTotal(nextTotal);
  }

  function toSelection(): IconSelection | null {
    if (selectedCount.value <= 0) {
      return null;
    }
    if (mode.value === 'ids') {
      return { mode: 'ids', ids: [...ids.value] };
    }
    const payloadFilter: IconFilter = {};
    if (filter.value.q) {
      payloadFilter.q = filter.value.q;
    }
    if (filter.value.groupId) {
      payloadFilter.groupId = filter.value.groupId;
    }
    if (Object.keys(payloadFilter).length > 0) {
      return {
        mode: 'complement',
        filter: payloadFilter,
        excludeIds: [...excludeIds.value],
      };
    }
    return {
      mode: 'complement',
      excludeIds: [...excludeIds.value],
    };
  }

  return {
    selectMode,
    mode,
    ids,
    excludeIds,
    filter,
    total,
    selectedCount,
    hasSelection,
    setSelectMode,
    enterSelectMode,
    exitSelectMode,
    toggleSelectMode,
    isSelected,
    toggle,
    selectAll,
    invert,
    clear,
    resetAll,
    syncContext,
    setTotal,
    toSelection,
  };
});
