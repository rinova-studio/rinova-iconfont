import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export interface BasketIconItem {
  key: string;
  sourceType: 'draft' | 'release';
  sourceProjectId: string;
  sourceProjectName: string;
  sourceReleaseId: string | null;
  sourceReleaseVersion: string | null;
  sourceIconId: string;
  slug: string;
  displayName: string;
  svg: string;
  expectedSourceHash: string | null;
  expectedSourceUpdatedAt: number | null;
  addedAt: string;
}

export interface AddToBasketInput {
  sourceType: 'draft' | 'release';
  sourceProjectId: string;
  sourceProjectName: string;
  sourceReleaseId?: string | null;
  sourceReleaseVersion?: string | null;
  sourceIconId: string;
  slug: string;
  displayName: string;
  svg: string;
  expectedSourceHash?: string | null;
  expectedSourceUpdatedAt?: number | null;
}

export function buildBasketItemKey(input: {
  sourceProjectId: string;
  sourceType: 'draft' | 'release';
  sourceReleaseId?: string | null;
  sourceIconId: string;
}): string {
  return [
    input.sourceProjectId,
    input.sourceType,
    input.sourceReleaseId ?? 'draft',
    input.sourceIconId,
  ].join('::');
}

function storageKeyForUser(userId: string): string {
  return `rinova.icon-basket.v1.${userId}`;
}

export const useBasketStore = defineStore('basket', () => {
  const currentUserId = ref<string | null>(null);
  const items = ref<BasketIconItem[]>([]);
  const drawerOpen = ref(false);

  const count = computed(() => items.value.length);
  const keySet = computed(() => new Set(items.value.map((item) => item.key)));

  function persist(): void {
    if (!currentUserId.value || typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(storageKeyForUser(currentUserId.value), JSON.stringify(items.value));
    } catch {
      void 0;
    }
  }

  function bindUser(userId: string | null): void {
    if (currentUserId.value === userId) {
      return;
    }
    currentUserId.value = userId;
    if (!userId || typeof window === 'undefined') {
      items.value = [];
      drawerOpen.value = false;
      return;
    }
    try {
      const raw = window.localStorage.getItem(storageKeyForUser(userId));
      if (!raw) {
        items.value = [];
        return;
      }
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        items.value = parsed.filter(
          (entry): entry is BasketIconItem =>
            Boolean(entry) &&
            typeof entry === 'object' &&
            typeof (entry as BasketIconItem).key === 'string' &&
            typeof (entry as BasketIconItem).sourceIconId === 'string' &&
            typeof (entry as BasketIconItem).sourceProjectId === 'string',
        );
      } else {
        items.value = [];
      }
    } catch {
      items.value = [];
    }
  }

  function has(input: {
    sourceProjectId: string;
    sourceType: 'draft' | 'release';
    sourceReleaseId?: string | null;
    sourceIconId: string;
  }): boolean {
    return keySet.value.has(buildBasketItemKey(input));
  }

  function addMany(inputs: AddToBasketInput[]): { added: number; skipped: number } {
    let added = 0;
    let skipped = 0;
    const existing = new Set(items.value.map((item) => item.key));
    const next = [...items.value];

    for (const input of inputs) {
      const key = buildBasketItemKey(input);
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      existing.add(key);
      next.unshift({
        key,
        sourceType: input.sourceType,
        sourceProjectId: input.sourceProjectId,
        sourceProjectName: input.sourceProjectName,
        sourceReleaseId: input.sourceReleaseId ?? null,
        sourceReleaseVersion: input.sourceReleaseVersion ?? null,
        sourceIconId: input.sourceIconId,
        slug: input.slug,
        displayName: input.displayName,
        svg: input.svg,
        expectedSourceHash: input.expectedSourceHash ?? null,
        expectedSourceUpdatedAt: input.expectedSourceUpdatedAt ?? null,
        addedAt: new Date().toISOString(),
      });
      added += 1;
    }

    if (added > 0) {
      items.value = next;
      persist();
    }
    return { added, skipped };
  }

  function removeKeys(keys: string[]): BasketIconItem[] {
    const removeSet = new Set(keys);
    const removed = items.value.filter((item) => removeSet.has(item.key));
    if (removed.length === 0) {
      return [];
    }
    items.value = items.value.filter((item) => !removeSet.has(item.key));
    persist();
    return removed;
  }

  function clear(): BasketIconItem[] {
    const removed = [...items.value];
    if (removed.length === 0) {
      return [];
    }
    items.value = [];
    persist();
    return removed;
  }

  function restoreMany(snapshots: BasketIconItem[]): number {
    if (snapshots.length === 0) {
      return 0;
    }
    const existing = new Set(items.value.map((item) => item.key));
    const restored: BasketIconItem[] = [];
    for (const snap of snapshots) {
      if (!existing.has(snap.key)) {
        existing.add(snap.key);
        restored.push(snap);
      }
    }
    if (restored.length > 0) {
      items.value = [...restored, ...items.value];
      persist();
    }
    return restored.length;
  }

  function openDrawer(): void {
    drawerOpen.value = true;
  }

  function closeDrawer(): void {
    drawerOpen.value = false;
  }

  return {
    items,
    count,
    drawerOpen,
    bindUser,
    has,
    addMany,
    removeKeys,
    clear,
    restoreMany,
    openDrawer,
    closeDrawer,
  };
});
