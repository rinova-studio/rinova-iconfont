<script setup lang="ts">
import type {
  CopyAnalyzeItemResult,
  CopyCommitResponse,
  ProjectSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { projectsApi } from '../../api/projects';
import { type BasketIconItem, useBasketStore } from '../../stores/basket';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import AppIcon from '../base/AppIcon.vue';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';
import NearPopover from '../base/NearPopover.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';

const router = useRouter();
const basket = useBasketStore();
const toast = useToastStore();

const search = ref('');
const selectedKeys = ref<string[]>([]);
const targetQuery = ref('');
const projects = ref<ProjectSummary[]>([]);
const targetProjectId = ref('');

const analyzing = ref(false);
const committing = ref(false);
const analyzeResults = ref<CopyAnalyzeItemResult[] | null>(null);
const commitResult = ref<CopyCommitResponse | null>(null);
const copyError = ref('');
const itemActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});

const removePopoverKey = ref<string | null>(null);
const removePopoverAnchor = ref<HTMLElement | null>(null);
const batchRemoveOpen = ref(false);
const batchRemoveAnchor = ref<HTMLElement | null>(null);
const clearPopoverOpen = ref(false);
const clearPopoverAnchor = ref<HTMLElement | null>(null);

let precheckTimer: number | null = null;
let precheckSeq = 0;

function copyActionOptions(status: CopyAnalyzeItemResult['status']): SelectOption[] {
  const options: SelectOption[] = [];
  if (status === 'duplicate_graphic' || status === 'history_slug') {
    options.push({ value: 'copy', label: '确认继续复制' });
  }
  options.push({ value: 'rename', label: '改名复制' });
  options.push({ value: 'skip', label: '跳过此项' });
  return options;
}

const filteredItems = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) {
    return basket.items;
  }
  return basket.items.filter(
    (item) =>
      item.slug.toLowerCase().includes(q) ||
      item.displayName.toLowerCase().includes(q) ||
      item.sourceProjectName.toLowerCase().includes(q) ||
      (item.sourceReleaseVersion?.toLowerCase().includes(q) ?? false),
  );
});

// trimScope: intersect selectedKeys with visible items when search narrows
watch(filteredItems, (visible) => {
  if (selectedKeys.value.length === 0) return;
  const visibleSet = new Set(visible.map((i) => i.key));
  const next = selectedKeys.value.filter((k) => visibleSet.has(k));
  if (next.length !== selectedKeys.value.length) {
    selectedKeys.value = next;
  }
});

const groupedItems = computed(() => {
  const map = new Map<
    string,
    { groupKey: string; label: string; badge: string; items: BasketIconItem[] }
  >();
  for (const item of filteredItems.value) {
    const groupKey = `${item.sourceProjectId}::${item.sourceType}::${item.sourceReleaseId ?? 'draft'}`;
    if (!map.has(groupKey)) {
      map.set(groupKey, {
        groupKey,
        label: item.sourceProjectName,
        badge:
          item.sourceType === 'release'
            ? item.sourceReleaseVersion ?? '已发布版本'
            : '草稿区',
        items: [],
      });
    }
    map.get(groupKey)!.items.push(item);
  }
  return Array.from(map.values());
});

const visibleKeys = computed(() => filteredItems.value.map((item) => item.key));
const selectedVisibleCount = computed(
  () => visibleKeys.value.filter((key) => selectedKeys.value.includes(key)).length,
);
const allVisibleSelected = computed(
  () => visibleKeys.value.length > 0 && selectedVisibleCount.value === visibleKeys.value.length,
);
const someVisibleSelected = computed(
  () => selectedVisibleCount.value > 0 && !allVisibleSelected.value,
);

const selectedItems = computed(() => {
  const set = new Set(selectedKeys.value);
  return filteredItems.value.filter((item) => set.has(item.key));
});

const selectedSourceProjectIds = computed(
  () => new Set(selectedItems.value.map((item) => item.sourceProjectId)),
);

// Automatically exclude archived projects AND all source projects of currently selected icons
const editableProjects = computed(() => {
  const q = targetQuery.value.trim().toLowerCase();
  const excludedSources = selectedSourceProjectIds.value;
  return projects.value.filter((p) => {
    if (p.status !== 'active') return false;
    if (excludedSources.has(p.id)) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q);
  });
});

const targetSelectOptions = computed<SelectOption[]>(() =>
  editableProjects.value.map((p) => ({
    value: p.id,
    label: `${p.name} (${p.slug})`,
  })),
);

const selectedTargetProject = computed(
  () => projects.value.find((p) => p.id === targetProjectId.value) ?? null,
);

const itemByKey = computed(() => new Map(selectedItems.value.map((item) => [item.key, item])));

function rowKey(item: CopyAnalyzeItemResult): string {
  return item.clientKey || `${item.sourceProjectId}::${item.sourceIconId}`;
}

function isResolvableCopyConflict(status: CopyAnalyzeItemResult['status']): boolean {
  return (
    status === 'slug_conflict' ||
    status === 'batch_slug_conflict' ||
    status === 'history_slug' ||
    status === 'duplicate_graphic'
  );
}

const conflictItems = computed(() =>
  (analyzeResults.value ?? []).filter((row) => row.status !== 'ready'),
);

const readyCount = computed(() => {
  if (!analyzeResults.value) return 0;
  let count = 0;
  for (const row of analyzeResults.value) {
    if (row.status === 'ready') {
      count += 1;
      continue;
    }
    if (isResolvableCopyConflict(row.status)) {
      const dec = itemActions.value[rowKey(row)];
      if (dec && dec.action !== 'skip') {
        if (dec.action === 'rename' && !dec.slug.trim()) continue;
        count += 1;
      }
    }
  }
  return count;
});

async function loadProjects(): Promise<void> {
  try {
    const res = await projectsApi.list('');
    projects.value = res.projects.filter((p) => p.status === 'active');
  } catch {
    void 0;
  }
}

watch(
  () => basket.drawerOpen,
  (open) => {
    if (open) {
      selectedKeys.value = basket.items.map((item) => item.key);
      analyzeResults.value = null;
      commitResult.value = null;
      copyError.value = '';
      void loadProjects();
    }
  },
);

watch(editableProjects, (list) => {
  if (!list.some((p) => p.id === targetProjectId.value)) {
    targetProjectId.value = list[0]?.id ?? '';
  }
});

watch(
  () => basket.items.map((i) => i.key).join(','),
  () => {
    const valid = new Set(basket.items.map((i) => i.key));
    selectedKeys.value = selectedKeys.value.filter((k) => valid.has(k));
  },
);

async function runPrecheck(overrideSlugs?: Record<string, string>): Promise<void> {
  if (!basket.drawerOpen || !targetProjectId.value || selectedItems.value.length === 0) {
    analyzeResults.value = null;
    copyError.value = '';
    return;
  }
  const seq = ++precheckSeq;
  analyzing.value = true;
  copyError.value = '';
  try {
    const res = await projectsApi.analyzeCopy(targetProjectId.value, {
      items: selectedItems.value.map((item) => ({
        clientKey: item.key,
        sourceType: item.sourceType,
        sourceProjectId: item.sourceProjectId,
        sourceReleaseId: item.sourceReleaseId ?? undefined,
        sourceIconId: item.sourceIconId,
        slug: overrideSlugs?.[item.key] || undefined,
        expectedSourceHash: item.expectedSourceHash ?? undefined,
        expectedSourceUpdatedAt: item.expectedSourceUpdatedAt ?? undefined,
      })),
    });
    if (seq !== precheckSeq) return;
    analyzeResults.value = res.items;
    const nextActions: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }> = {};
    for (const row of res.items) {
      const key = rowKey(row);
      const prev = itemActions.value[key];
      if (row.status === 'ready') {
        nextActions[key] = {
          action: 'copy',
          slug: overrideSlugs?.[key] || row.targetSlug || row.sourceSlug || '',
        };
      } else if (isResolvableCopyConflict(row.status)) {
        nextActions[key] = prev ?? {
          action: row.status === 'duplicate_graphic' || row.status === 'history_slug' ? 'copy' : 'rename',
          slug:
            row.status === 'slug_conflict' || row.status === 'batch_slug_conflict'
              ? `${row.targetSlug || row.sourceSlug || 'icon'}-copy`
              : row.targetSlug || row.sourceSlug || '',
        };
      } else {
        nextActions[key] = { action: 'skip', slug: '' };
      }
    }
    itemActions.value = nextActions;
  } catch (error) {
    if (seq !== precheckSeq) return;
    copyError.value = formatErrorMessage(error, '跨项目复制预检失败');
  } finally {
    if (seq === precheckSeq) {
      analyzing.value = false;
    }
  }
}

watch(
  () => [selectedKeys.value.join(','), targetProjectId.value, basket.drawerOpen],
  () => {
    commitResult.value = null;
    itemActions.value = {};
    if (precheckTimer !== null) window.clearTimeout(precheckTimer);
    precheckTimer = window.setTimeout(() => {
      void runPrecheck();
    }, 150);
  },
);

function recheckRenames(): void {
  const overrides: Record<string, string> = {};
  for (const [k, dec] of Object.entries(itemActions.value)) {
    if (dec.action === 'rename' && dec.slug.trim()) {
      overrides[k] = dec.slug.trim();
    }
  }
  void runPrecheck(overrides);
}

function toggleSelectAllVisible(): void {
  if (allVisibleSelected.value) {
    const visibleSet = new Set(visibleKeys.value);
    selectedKeys.value = selectedKeys.value.filter((key) => !visibleSet.has(key));
  } else {
    const merged = new Set([...selectedKeys.value, ...visibleKeys.value]);
    selectedKeys.value = Array.from(merged);
  }
}

function toggleItem(key: string): void {
  if (selectedKeys.value.includes(key)) {
    selectedKeys.value = selectedKeys.value.filter((k) => k !== key);
  } else {
    selectedKeys.value = [...selectedKeys.value, key];
  }
}

function openRemoveConfirm(key: string, event: MouseEvent): void {
  event.stopPropagation();
  removePopoverKey.value = key;
  removePopoverAnchor.value = event.currentTarget as HTMLElement;
}

function confirmRemoveSingle(): void {
  if (!removePopoverKey.value) return;
  basket.removeKeys([removePopoverKey.value]);
  selectedKeys.value = selectedKeys.value.filter((k) => k !== removePopoverKey.value);
  removePopoverKey.value = null;
  toast.show('已从图标篮移除');
}

function openBatchRemoveConfirm(event: MouseEvent): void {
  batchRemoveAnchor.value = event.currentTarget as HTMLElement;
  batchRemoveOpen.value = true;
}

function confirmBatchRemove(): void {
  const count = selectedKeys.value.length;
  basket.removeKeys(selectedKeys.value);
  selectedKeys.value = [];
  batchRemoveOpen.value = false;
  toast.show(`已从图标篮移除 ${count} 枚图标`);
}

function openClearConfirm(event: MouseEvent): void {
  clearPopoverAnchor.value = event.currentTarget as HTMLElement;
  clearPopoverOpen.value = true;
}

function confirmClearBasket(): void {
  basket.clear();
  selectedKeys.value = [];
  analyzeResults.value = null;
  commitResult.value = null;
  clearPopoverOpen.value = false;
  toast.show('已清空图标篮');
}

async function runCommit(): Promise<void> {
  if (!targetProjectId.value || !analyzeResults.value || readyCount.value === 0) {
    return;
  }
  committing.value = true;
  copyError.value = '';
  try {
    const commitItems = analyzeResults.value
      .map((row) => {
        const key = rowKey(row);
        const src = itemByKey.value.get(key);
        const decision = itemActions.value[key] ?? { action: 'skip', slug: '' };
        if (!src) return null;
        const blocked = row.status !== 'ready' && !isResolvableCopyConflict(row.status);
        const shouldSkip = blocked || decision.action === 'skip';
        return {
          clientKey: src.key,
          sourceType: src.sourceType,
          sourceProjectId: src.sourceProjectId,
          sourceReleaseId: src.sourceReleaseId ?? undefined,
          sourceIconId: src.sourceIconId,
          expectedSourceHash: src.expectedSourceHash ?? undefined,
          expectedSourceUpdatedAt: src.expectedSourceUpdatedAt ?? undefined,
          slug: decision.slug.trim() || undefined,
          skip: shouldSkip || undefined,
          allowDuplicateGraphic: row.status === 'duplicate_graphic' && !shouldSkip ? true : undefined,
          confirmHistoryReuse: row.status === 'history_slug' && !shouldSkip ? true : undefined,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

    const res = await projectsApi.commitCopy(targetProjectId.value, { items: commitItems });
    commitResult.value = res;
    const succeededKeys = res.results
      .filter((r) => r.status === 'created')
      .map((r) => r.clientKey)
      .filter((k): k is string => Boolean(k));
    if (res.createdCount > 0) {
      basket.removeKeys(succeededKeys);
      selectedKeys.value = selectedKeys.value.filter((k) => !succeededKeys.includes(k));
      toast.show(`已复制 ${res.createdCount} 枚图标到「${selectedTargetProject.value?.name ?? '目标项目'}」草稿`);
    }
    if (res.failedCount === 0) {
      analyzeResults.value = null;
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '复制提交失败，请重试');
  } finally {
    committing.value = false;
  }
}

function openTargetDraft(): void {
  if (!targetProjectId.value) return;
  const id = targetProjectId.value;
  basket.closeDrawer();
  void router.push(`/workbench/${id}/draft`);
}

function onKeydown(event: KeyboardEvent): void {
  if (!basket.drawerOpen) {
    return;
  }
  if (clearPopoverOpen.value || batchRemoveOpen.value || removePopoverKey.value) {
    return;
  }
  if (shouldCloseOverlayOnEscape(event, 'drawer')) {
    basket.closeDrawer();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
  if (precheckTimer !== null) window.clearTimeout(precheckTimer);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="basket.drawerOpen"
      class="drawer-mask"
      @click.self="basket.closeDrawer()"
    >
      <aside class="drawer basket-drawer" role="dialog" aria-label="跨项目图标篮">
        <!-- Header -->
        <div class="drawer-head">
          <div class="basket-head-title">
            <AppIcon name="cart" :size="18" />
            <h3>图标篮 <span class="mono">({{ basket.count }})</span></h3>
            <span class="basket-session-note">当前账号 · 刷新保留，移除不影响来源</span>
          </div>
          <div class="basket-head-actions">
            <div class="search-box basket-search">
              <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
              <input
                v-model="search"
                type="text"
                class="input"
                placeholder="筛选名称、标识或来源项目..."
              />
              <button
                v-if="search"
                type="button"
                class="search-box-clear"
                aria-label="清空筛选"
                @click="search = ''"
              >
                <AppIcon name="close" :size="12" />
              </button>
            </div>
            <button
              type="button"
              class="btn btn-sm btn-flat btn-icon"
              aria-label="关闭图标篮"
              @click="basket.closeDrawer()"
            >
              <AppIcon name="close" :size="15" />
            </button>
          </div>
        </div>

        <!-- Body: Cross-project multi-column continuous grids -->
        <div class="drawer-body basket-body">
          <div v-if="basket.count === 0" class="basket-empty">
            <AppIcon name="cart" :size="28" />
            <strong>图标篮为空</strong>
            <p class="field-hint">
              在已发布图标库或项目草稿中勾选图标并加入图标篮，可跨页面暂存后原地复制到可写目标项目。
            </p>
          </div>

          <div v-else-if="filteredItems.length === 0" class="basket-empty">
            <strong>未找到匹配的暂存图标</strong>
            <p class="field-hint">调整筛选词，或清空搜索查看全部 {{ basket.count }} 枚图标。</p>
          </div>

          <div v-else class="basket-groups">
            <section
              v-for="group in groupedItems"
              :key="group.groupKey"
              class="basket-group"
            >
              <header class="basket-group-head">
                <span class="basket-group-name">{{ group.label }}</span>
                <span class="tag">{{ group.badge }}</span>
                <span class="mono basket-group-count">{{ group.items.length }} 枚</span>
              </header>

              <div class="basket-grid">
                <div
                  v-for="item in group.items"
                  :key="item.key"
                  class="basket-tile wave-surface"
                  :class="{ 'is-selected': selectedKeys.includes(item.key) }"
                  role="button"
                  tabindex="0"
                  :aria-pressed="selectedKeys.includes(item.key)"
                  @click="toggleItem(item.key)"
                  @keydown.enter.prevent="toggleItem(item.key)"
                  @keydown.space.prevent="toggleItem(item.key)"
                >
                  <span
                    v-if="selectedKeys.includes(item.key)"
                    class="tile-check"
                    aria-hidden="true"
                  >
                    <AppIcon name="check" :size="11" />
                  </span>
                  <button
                    type="button"
                    class="tile-remove"
                    title="移出图标篮"
                    :aria-label="`移出 ${item.displayName}`"
                    @click="openRemoveConfirm(item.key, $event)"
                  >
                    <AppIcon name="close" :size="12" />
                  </button>

                  <div class="tile-glyph">
                    <SvgGlyph :svg="item.svg" :size="32" />
                  </div>
                  <div class="tile-name">{{ item.displayName || item.slug }}</div>
                  <div class="tile-slug mono">{{ item.slug }}</div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <!-- Sticky Unified 2-row #cartBar -->
        <footer v-if="basket.count > 0 || commitResult" class="cart-bar">
          <!-- Row 1: Tri-state select-all + batch remove + clear -->
          <div class="cart-row">
            <div class="cart-left">
              <RCheckbox
                :model-value="someVisibleSelected ? 'indeterminate' : allVisibleSelected"
                :disabled="filteredItems.length === 0"
                @change="toggleSelectAllVisible"
              >
                <span>{{ allVisibleSelected ? '取消全选' : '全选' }}</span>
              </RCheckbox>
              <b class="mono cart-count" aria-live="polite">
                已选 {{ selectedKeys.length }} / 当前筛选 {{ filteredItems.length }} 枚
              </b>
            </div>

            <div class="cart-actions">
              <button
                type="button"
                class="btn btn-sm btn-danger"
                :disabled="selectedKeys.length === 0"
                @click="openBatchRemoveConfirm"
              >
                <AppIcon name="trash" :size="13" />
                <span>批量移除</span>
              </button>
              <button
                type="button"
                class="btn btn-sm"
                :disabled="basket.count === 0"
                @click="openClearConfirm"
              >
                <span>清空图标篮</span>
              </button>
            </div>
          </div>

          <!-- Row 2: Inline target search + writable RSelect (excluding source projects) + precheck + copy -->
          <div class="cart-route-line">
            <div class="search-box">
              <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
              <input
                v-model="targetQuery"
                type="text"
                class="input"
                placeholder="搜索目标项目"
              />
            </div>

            <RSelect
              v-model="targetProjectId"
              :options="targetSelectOptions"
              placeholder="选择目标项目（已自动排除来源与归档项目）"
              empty-text="暂无可写目标项目"
              aria-label="选择目标项目"
            />

            <span class="mono precheck-stat" aria-live="polite">
              <template v-if="selectedItems.length === 0">未选择图标</template>
              <template v-else-if="analyzing">预检中...</template>
              <template v-else>可复制 {{ readyCount }} · 待处理 {{ conflictItems.length }}</template>
            </span>

            <button
              type="button"
              class="btn btn-blue"
              :disabled="selectedItems.length === 0 || !targetProjectId || analyzing || committing || readyCount === 0"
              @click="runCommit"
            >
              <AppIcon name="copy" :size="14" />
              <span>{{ committing ? '复制中...' : '复制到项目' }}</span>
            </button>
          </div>

          <div v-if="copyError" class="form-error" role="alert">{{ copyError }}</div>

          <div v-if="conflictItems.length > 0" class="basket-conflicts">
            <div class="basket-conflict-head">
              <strong>待处理冲突（{{ conflictItems.length }} 枚）</strong>
              <button type="button" class="btn btn-xs" :disabled="analyzing" @click="recheckRenames">
                核对改名
              </button>
            </div>
            <div class="basket-conflict-list">
              <div
                v-for="row in conflictItems"
                :key="rowKey(row)"
                class="basket-conflict-row"
              >
                <span class="mono">{{ row.sourceSlug || row.sourceIconId }}</span>
                <span
                  class="tag"
                  :class="isResolvableCopyConflict(row.status) ? 'tag-warn' : 'tag-danger'"
                >
                  {{ row.message || row.status }}
                </span>
                <template v-if="isResolvableCopyConflict(row.status) && itemActions[rowKey(row)]">
                  <RSelect
                    size="sm"
                    :model-value="itemActions[rowKey(row)]!.action"
                    :options="copyActionOptions(row.status)"
                    aria-label="冲突处理方式"
                    style="width: 120px"
                    @update:model-value="(val) => (itemActions[rowKey(row)]!.action = val as 'copy' | 'rename' | 'skip')"
                  />
                  <input
                    v-if="itemActions[rowKey(row)]!.action === 'rename'"
                    v-model="itemActions[rowKey(row)]!.slug"
                    type="text"
                    class="input mono"
                    style="width: 150px; height: 30px; min-height: 30px"
                    placeholder="新标识 slug"
                  />
                </template>
              </div>
            </div>
          </div>

          <div v-if="commitResult" class="basket-outcome" role="status">
            <span class="tag tag-mint">成功 {{ commitResult.createdCount }}</span>
            <span v-if="commitResult.skippedCount > 0" class="tag">跳过 {{ commitResult.skippedCount }}</span>
            <span v-if="commitResult.failedCount > 0" class="tag tag-danger">
              失败 {{ commitResult.failedCount }}
            </span>
            <button
              v-if="commitResult.createdCount > 0 && targetProjectId"
              type="button"
              class="btn btn-xs btn-flat outcome-jump"
              @click="openTargetDraft"
            >
              查看目标草稿 →
            </button>
          </div>
        </footer>

        <!-- Nearby popovers -->
        <NearPopover
          :open="Boolean(removePopoverKey)"
          :anchor-el="removePopoverAnchor"
          :width="248"
          align="right"
          aria-label="确认移出图标篮"
          @close="removePopoverKey = null"
        >
          <div class="near-confirm-title">从图标篮移出此图标？</div>
          <p class="near-confirm-desc">不会影响源项目或已发布版本。</p>
          <div class="near-confirm-actions">
            <button type="button" class="btn btn-sm" data-autofocus @click="removePopoverKey = null">
              取消
            </button>
            <button type="button" class="btn btn-sm btn-danger-solid" @click="confirmRemoveSingle">
              确认移出
            </button>
          </div>
        </NearPopover>

        <NearPopover
          :open="batchRemoveOpen"
          :anchor-el="batchRemoveAnchor"
          :width="260"
          align="right"
          prefer="top"
          aria-label="确认批量移出图标篮"
          @close="batchRemoveOpen = false"
        >
          <div class="near-confirm-title">移出已选 {{ selectedKeys.length }} 枚图标？</div>
          <p class="near-confirm-desc">仅从图标篮移出，不会影响源项目与已发布版本。</p>
          <div class="near-confirm-actions">
            <button type="button" class="btn btn-sm" data-autofocus @click="batchRemoveOpen = false">
              取消
            </button>
            <button type="button" class="btn btn-sm btn-danger-solid" @click="confirmBatchRemove">
              确认移出
            </button>
          </div>
        </NearPopover>

        <NearPopover
          :open="clearPopoverOpen"
          :anchor-el="clearPopoverAnchor"
          :width="260"
          align="right"
          prefer="top"
          aria-label="确认清空图标篮"
          @close="clearPopoverOpen = false"
        >
          <div class="near-confirm-title">清空全部 {{ basket.count }} 枚图标？</div>
          <p class="near-confirm-desc">仅清空当前账号暂存，不影响任何源项目。</p>
          <div class="near-confirm-actions">
            <button type="button" class="btn btn-sm" data-autofocus @click="clearPopoverOpen = false">
              取消
            </button>
            <button type="button" class="btn btn-sm btn-danger-solid" @click="confirmClearBasket">
              确认清空
            </button>
          </div>
        </NearPopover>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.basket-drawer {
  width: min(900px, 98vw);
  display: flex;
  flex-direction: column;
}

.basket-head-title {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;
}

.basket-head-title h3 {
  font-size: 16px;
  font-weight: 700;
}

.basket-session-note {
  font-size: 12px;
  color: var(--ink-3);
}

.basket-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.basket-search {
  width: 240px;
}

.basket-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0;
}

.basket-empty {
  padding: 64px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  color: var(--ink-2);
}

.basket-groups {
  display: flex;
  flex-direction: column;
}

.basket-group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 20px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--line);
}

.basket-group-name {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.basket-group-count {
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-3);
}

.basket-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(126px, 1fr));
}

.basket-tile {
  position: relative;
  height: 112px;
  padding: 12px 10px 8px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  user-select: none;
}

.tile-check {
  position: absolute;
  top: 0;
  left: 0;
  width: 18px;
  height: 18px;
  background: var(--accent);
  color: var(--bg);
  display: grid;
  place-items: center;
  z-index: 3;
}

.tile-remove {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  z-index: 5;
  opacity: 0;
  transition: opacity 0.12s, background 0.12s, color 0.12s;
}

.basket-tile:hover .tile-remove,
.basket-tile:focus-within .tile-remove {
  opacity: 1;
}

.tile-remove:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

.tile-glyph {
  flex: 1;
  display: grid;
  place-items: center;
  color: var(--ink);
}

.tile-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-slug {
  font-size: 11px;
  color: var(--ink-3);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Unified 2-row sticky #cartBar */
.cart-bar {
  flex-shrink: 0;
  border-top: 2px solid var(--accent);
  background: var(--bg-subtle);
  padding: 12px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cart-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.cart-left {
  display: flex;
  align-items: center;
  gap: 14px;
}

.cart-count {
  font-size: 12.5px;
  color: var(--ink);
}

.cart-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.cart-route-line {
  display: grid;
  grid-template-columns: minmax(140px, 190px) minmax(200px, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

.precheck-stat {
  font-size: 12px;
  color: var(--ink-2);
  white-space: nowrap;
}

.basket-conflicts {
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 150px;
  overflow-y: auto;
}

.basket-conflict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
}

.basket-conflict-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.basket-conflict-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.basket-outcome {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--mint) 35%, var(--line));
  background: var(--mint-soft);
}

.outcome-jump {
  margin-left: auto;
  color: var(--accent);
}

.near-confirm-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.near-confirm-desc {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.5;
}

.near-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 760px) {
  .basket-search {
    width: 150px;
  }

  .cart-route-line {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
