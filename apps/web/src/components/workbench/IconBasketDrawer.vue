<script setup lang="ts">
import type {
  CopyAnalyzeItemResult,
  CopyCommitResponse,
  ProjectSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { projectsApi } from '../../api/projects';
import { type BasketIconItem, useBasketStore } from '../../stores/basket';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import AppIcon from '../base/AppIcon.vue';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';
import NearPopover from '../base/NearPopover.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';

function copyActionOptions(status: CopyAnalyzeItemResult['status']): SelectOption[] {
  const options: SelectOption[] = [];
  if (status === 'duplicate_graphic' || status === 'history_slug') {
    options.push({ value: 'copy', label: '确认继续复制' });
  }
  options.push({ value: 'rename', label: '改名复制' });
  options.push({ value: 'skip', label: '跳过此项' });
  return options;
}

const basket = useBasketStore();
const toast = useToastStore();

const search = ref('');
const selectedKeys = ref<string[]>([]);
const targetQuery = ref('');
const projects = ref<ProjectSummary[]>([]);
const projectsLoading = ref(false);
const targetProjectId = ref('');

const analyzing = ref(false);
const committing = ref(false);
const analyzeResults = ref<CopyAnalyzeItemResult[] | null>(null);
const commitResult = ref<CopyCommitResponse | null>(null);
const copyError = ref('');
const itemActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});

const removePopoverKey = ref<string | null>(null);
const removePopoverAnchor = ref<HTMLElement | null>(null);
const clearPopoverOpen = ref(false);
const clearPopoverAnchor = ref<HTMLElement | null>(null);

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
  return basket.items.filter((item) => set.has(item.key));
});

const editableProjects = computed(() => {
  const q = targetQuery.value.trim().toLowerCase();
  return projects.value.filter((project) => {
    if (project.status !== 'active') {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      project.name.toLowerCase().includes(q) ||
      project.slug.toLowerCase().includes(q)
    );
  });
});

const selectedTargetProject = computed(
  () => projects.value.find((p) => p.id === targetProjectId.value) ?? null,
);

const conflictResults = computed(
  () =>
    (analyzeResults.value ?? []).filter(
      (item) => item.status !== 'ready',
    ),
);

async function loadProjects(): Promise<void> {
  projectsLoading.value = true;
  try {
    const res = await projectsApi.list('');
    projects.value = res.projects;
  } catch (error) {
    toast.show(formatErrorMessage(error, '加载目标项目失败'), 'danger');
  } finally {
    projectsLoading.value = false;
  }
}

watch(
  () => basket.drawerOpen,
  (open) => {
    if (open) {
      void loadProjects();
      if (selectedKeys.value.length === 0 && basket.items.length > 0) {
        selectedKeys.value = basket.items.map((item) => item.key);
      }
      analyzeResults.value = null;
      commitResult.value = null;
      copyError.value = '';
    } else {
      removePopoverKey.value = null;
      clearPopoverOpen.value = false;
    }
  },
);

watch(
  () => basket.items,
  (list) => {
    const valid = new Set(list.map((item) => item.key));
    selectedKeys.value = selectedKeys.value.filter((key) => valid.has(key));
  },
);

function toggleSelectAllVisible(): void {
  if (allVisibleSelected.value) {
    const visibleSet = new Set(visibleKeys.value);
    selectedKeys.value = selectedKeys.value.filter((key) => !visibleSet.has(key));
  } else {
    const merged = new Set([...selectedKeys.value, ...visibleKeys.value]);
    selectedKeys.value = Array.from(merged);
  }
  analyzeResults.value = null;
  commitResult.value = null;
}

function toggleItem(key: string): void {
  if (selectedKeys.value.includes(key)) {
    selectedKeys.value = selectedKeys.value.filter((k) => k !== key);
  } else {
    selectedKeys.value = [...selectedKeys.value, key];
  }
  analyzeResults.value = null;
  commitResult.value = null;
}

function openRemoveConfirm(key: string, event: MouseEvent): void {
  removePopoverKey.value = key;
  removePopoverAnchor.value = event.currentTarget as HTMLElement;
}

function confirmRemoveSingle(): void {
  if (!removePopoverKey.value) {
    return;
  }
  basket.removeKeys([removePopoverKey.value]);
  removePopoverKey.value = null;
  toast.show('已从图标篮移出');
}

function confirmClearBasket(): void {
  basket.clear();
  selectedKeys.value = [];
  clearPopoverOpen.value = false;
  analyzeResults.value = null;
  commitResult.value = null;
  toast.show('已清空图标篮');
}

function selectTargetProject(projectId: string): void {
  targetProjectId.value = projectId;
  analyzeResults.value = null;
  commitResult.value = null;
  copyError.value = '';
}

function buildSourcePayload(list: BasketIconItem[]) {
  return list.map((item) => ({
    clientKey: item.key,
    sourceType: item.sourceType,
    sourceProjectId: item.sourceProjectId,
    sourceReleaseId: item.sourceReleaseId ?? undefined,
    sourceIconId: item.sourceIconId,
    expectedSourceHash: item.expectedSourceHash ?? undefined,
    expectedSourceUpdatedAt: item.expectedSourceUpdatedAt ?? undefined,
  }));
}

function isResolvableCopyConflict(status: CopyAnalyzeItemResult['status']): boolean {
  return (
    status === 'slug_conflict' ||
    status === 'batch_slug_conflict' ||
    status === 'history_slug' ||
    status === 'duplicate_graphic'
  );
}

function rowKey(row: CopyAnalyzeItemResult): string {
  return row.clientKey ?? `${row.sourceProjectId}::${row.sourceIconId}::${row.index}`;
}

async function handleCopyToTarget(): Promise<void> {
  if (!targetProjectId.value) {
    copyError.value = '请先选择目标项目';
    return;
  }
  if (selectedItems.value.length === 0) {
    copyError.value = '请先勾选至少一个图标';
    return;
  }
  copyError.value = '';
  commitResult.value = null;

  analyzing.value = true;
  try {
    const analyzed = await projectsApi.analyzeCopy(targetProjectId.value, {
      items: buildSourcePayload(selectedItems.value),
    });
    analyzeResults.value = analyzed.items;

    const actions: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }> = {};
    for (const row of analyzed.items) {
      const key = rowKey(row);
      if (row.status === 'ready') {
        actions[key] = { action: 'copy', slug: row.targetSlug || row.sourceSlug || '' };
      } else if (isResolvableCopyConflict(row.status)) {
        actions[key] = {
          action: row.status === 'duplicate_graphic' || row.status === 'history_slug' ? 'copy' : 'rename',
          slug:
            row.status === 'slug_conflict' || row.status === 'batch_slug_conflict'
              ? `${row.targetSlug || row.sourceSlug || 'icon'}-copy`
              : row.targetSlug || row.sourceSlug || '',
        };
      } else {
        actions[key] = { action: 'skip', slug: row.targetSlug || '' };
      }
    }
    itemActions.value = actions;

    const hasIssues = analyzed.items.some((row) => row.status !== 'ready');
    if (!hasIssues) {
      await executeCommit();
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '预检复制失败，请稍后重试');
  } finally {
    analyzing.value = false;
  }
}

async function executeCommit(): Promise<void> {
  if (!targetProjectId.value || !analyzeResults.value) {
    return;
  }
  committing.value = true;
  copyError.value = '';
  try {
    const itemByKey = new Map(selectedItems.value.map((item) => [item.key, item]));
    const commitItems = analyzeResults.value
      .map((row) => {
        const key = rowKey(row);
        const src = itemByKey.get(key);
        const decision = itemActions.value[key] ?? { action: 'skip', slug: '' };
        if (!src) {
          return null;
        }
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
    if (res.createdCount > 0) {
      toast.show(`已复制 ${res.createdCount} 个图标到「${selectedTargetProject.value?.name ?? '目标项目'}」草稿`);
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

function onKeydown(event: KeyboardEvent): void {
  if (!basket.drawerOpen) {
    return;
  }
  if (clearPopoverOpen.value || removePopoverKey.value) {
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
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="basket.drawerOpen"
      class="drawer-mask"
      @click.self="basket.closeDrawer()"
    >
      <aside class="drawer basket-drawer" role="dialog" aria-label="图标篮">
        <div class="drawer-head">
          <div class="basket-head-title">
            <AppIcon name="cart" :size="16" />
            <h3>图标篮</h3>
            <span class="tag tag-accent">{{ basket.count }}</span>
          </div>
          <div class="basket-head-actions">
            <button
              v-if="basket.count > 0"
              ref="clearPopoverAnchor"
              type="button"
              class="btn btn-sm"
              @click="clearPopoverOpen = !clearPopoverOpen"
            >
              清空
            </button>
            <button
              type="button"
              class="btn btn-sm btn-icon"
              aria-label="关闭图标篮"
              @click="basket.closeDrawer()"
            >
              <AppIcon name="close" :size="14" />
            </button>
          </div>
        </div>

        <NearPopover
          :open="clearPopoverOpen"
          :anchor-el="clearPopoverAnchor"
          :width="244"
          aria-label="确认清空图标篮"
          @close="clearPopoverOpen = false"
        >
          <p class="confirm-text">确认清空图标篮中的全部 {{ basket.count }} 个暂存图标？来源项目图标不受影响。</p>
          <div class="confirm-actions">
            <button type="button" class="btn btn-sm" data-autofocus @click="clearPopoverOpen = false">
              取消
            </button>
            <button type="button" class="btn btn-sm btn-danger" @click="confirmClearBasket">
              确认清空
            </button>
          </div>
        </NearPopover>

        <div class="basket-toolbar">
          <RCheckbox
            class="basket-select-all"
            :model-value="someVisibleSelected ? 'indeterminate' : allVisibleSelected"
            :disabled="filteredItems.length === 0"
            @change="toggleSelectAllVisible"
          >
            <span>全选当前 ({{ selectedVisibleCount }}/{{ filteredItems.length }})</span>
          </RCheckbox>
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
        </div>

        <div class="drawer-body basket-body">
          <div v-if="basket.count === 0" class="basket-empty">
            <AppIcon name="cart" :size="24" />
            <strong>图标篮为空</strong>
            <p>在已发布图标库或项目草稿中勾选图标并加入图标篮，可跨页面暂存后统一复制到目标项目。</p>
          </div>

          <div v-else-if="filteredItems.length === 0" class="basket-empty">
            <strong>未找到匹配的暂存图标</strong>
            <p>尝试调整筛选词，或清空搜索条件查看全部 {{ basket.count }} 个图标。</p>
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
              </header>
              <ul class="basket-list">
                <li
                  v-for="item in group.items"
                  :key="item.key"
                  class="basket-item"
                  :class="{ selected: selectedKeys.includes(item.key) }"
                >
                  <RCheckbox
                    :model-value="selectedKeys.includes(item.key)"
                    aria-label="选择图标"
                    @change="toggleItem(item.key)"
                  />
                  <span class="basket-glyph" v-html="item.svg" />
                  <div class="basket-item-info">
                    <strong>{{ item.displayName }}</strong>
                    <span class="mono">{{ item.slug }}</span>
                  </div>
                  <button
                    type="button"
                    class="btn btn-xs btn-icon"
                    title="移出图标篮"
                    aria-label="移出图标篮"
                    @click="openRemoveConfirm(item.key, $event)"
                  >
                    <AppIcon name="trash" :size="13" />
                  </button>
                </li>
              </ul>
            </section>
          </div>

          <NearPopover
            :open="Boolean(removePopoverKey)"
            :anchor-el="removePopoverAnchor"
            :width="228"
            aria-label="确认移出"
            @close="removePopoverKey = null"
          >
            <p class="confirm-text">从图标篮移出该图标？不会删除原项目中的图标。</p>
            <div class="confirm-actions">
              <button type="button" class="btn btn-sm" data-autofocus @click="removePopoverKey = null">
                取消
              </button>
              <button type="button" class="btn btn-sm btn-danger" @click="confirmRemoveSingle">
                移出
              </button>
            </div>
          </NearPopover>

          <div v-if="conflictResults.length > 0" class="basket-conflicts">
            <div class="basket-conflicts-head">
              <strong>发现 {{ conflictResults.length }} 项需确认后再复制</strong>
              <span class="mono">其余无冲突项将一并复制</span>
            </div>
            <div
              v-for="row in conflictResults"
              :key="rowKey(row)"
              class="basket-conflict-row"
            >
              <div class="basket-conflict-meta">
                <span class="mono">{{ row.sourceSlug || row.sourceIconId }}</span>
                <span
                  class="tag"
                  :class="isResolvableCopyConflict(row.status) ? 'tag-warn' : 'tag-danger'"
                >
                  {{ row.message || row.status }}
                </span>
              </div>
              <div
                v-if="isResolvableCopyConflict(row.status) && itemActions[rowKey(row)]"
                class="basket-conflict-controls"
              >
                <RSelect
                  size="sm"
                  :model-value="itemActions[rowKey(row)]!.action"
                  :options="copyActionOptions(row.status)"
                  aria-label="冲突处理方式"
                  @update:model-value="(val) => (itemActions[rowKey(row)]!.action = val as 'copy' | 'rename' | 'skip')"
                />
                <input
                  v-if="itemActions[rowKey(row)]!.action === 'rename'"
                  v-model="itemActions[rowKey(row)]!.slug"
                  type="text"
                  class="input mono"
                  placeholder="新标识 slug"
                />
              </div>
            </div>
            <div class="basket-conflicts-foot">
              <button type="button" class="btn btn-sm" @click="analyzeResults = null">
                取消
              </button>
              <button
                type="button"
                class="btn btn-sm btn-blue"
                :disabled="committing"
                @click="executeCommit"
              >
                {{ committing ? '复制中...' : '按当前方案执行复制' }}
              </button>
            </div>
          </div>

          <div v-if="commitResult" class="basket-result" role="status">
            <strong>
              复制完成：成功 {{ commitResult.createdCount }}，跳过 {{ commitResult.skippedCount }}，失败 {{ commitResult.failedCount }}
            </strong>
            <p v-if="commitResult.failedCount > 0" class="field-error">
              存在失败项，请核对上方状态后可重试。
            </p>
          </div>
        </div>

        <div class="drawer-foot basket-foot">
          <div v-if="copyError" class="form-error basket-error" role="alert">{{ copyError }}</div>
          <div class="basket-target-box">
            <label class="field-label">目标项目（写入草稿，仅展示进行中项目）</label>
            <div class="search-box">
              <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
              <input
                v-model="targetQuery"
                type="text"
                class="input"
                placeholder="搜索目标项目名称或标识..."
              />
            </div>
            <div class="basket-target-list">
              <span v-if="projectsLoading" class="field-hint">正在加载项目...</span>
              <span v-else-if="editableProjects.length === 0" class="field-hint">暂无匹配的可编辑项目</span>
              <button
                v-for="project in editableProjects"
                :key="project.id"
                type="button"
                class="basket-target-opt"
                :class="{ active: targetProjectId === project.id }"
                @click="selectTargetProject(project.id)"
              >
                <span>{{ project.name }}</span>
                <span class="mono">{{ project.slug }}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            class="btn btn-blue btn-block"
            :disabled="selectedItems.length === 0 || !targetProjectId || analyzing || committing"
            @click="handleCopyToTarget"
          >
            <AppIcon name="copy" :size="14" />
            <span>
              {{
                analyzing
                  ? '检查冲突中...'
                  : committing
                    ? '复制中...'
                    : `复制到项目 (${selectedItems.length})`
              }}
            </span>
          </button>
        </div>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.basket-drawer {
  width: 480px;
}

.basket-head-title,
.basket-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.basket-toolbar {
  padding: 10px 22px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.basket-select-all {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
}

.basket-search {
  width: 100%;
}

.basket-body {
  padding: 16px 22px;
}

.basket-empty {
  padding: 48px 16px;
  text-align: center;
  color: var(--ink-2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.basket-empty p {
  font-size: 12px;
  color: var(--ink-3);
  max-width: 290px;
}

.basket-groups {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.basket-group {
  border: 1px solid var(--line);
}

.basket-group-head {
  padding: 7px 10px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.basket-group-name {
  font-size: 12px;
  font-weight: 600;
}

.basket-list {
  display: flex;
  flex-direction: column;
}

.basket-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
}

.basket-item:last-child {
  border-bottom: none;
}

.basket-item.selected {
  background: var(--accent-soft);
}

.basket-glyph {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
  flex-shrink: 0;
}

.basket-glyph :deep(svg) {
  width: 20px;
  height: 20px;
  display: block;
}

.basket-item-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.basket-item-info strong {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.basket-item-info .mono {
  font-size: 11px;
  color: var(--ink-3);
}

.basket-conflicts {
  border: 1px solid var(--line-strong);
  background: var(--bg-subtle);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.basket-conflicts-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.basket-conflict-row {
  border-top: 1px solid var(--line);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.basket-conflict-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}

.basket-conflict-controls {
  display: grid;
  grid-template-columns: 110px 1fr;
  gap: 8px;
}

.basket-conflicts-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 4px;
}

.basket-result {
  border: 1px solid rgba(31, 122, 77, 0.3);
  background: var(--mint-soft);
  padding: 10px 12px;
  font-size: 12px;
  color: var(--mint);
}

.basket-foot {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.basket-error {
  width: 100%;
}

.basket-target-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.basket-target-list {
  max-height: 124px;
  overflow-y: auto;
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
}

.basket-target-opt {
  padding: 7px 10px;
  border-bottom: 1px solid var(--line);
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  text-align: left;
  color: var(--ink-2);
}

.basket-target-opt:last-child {
  border-bottom: none;
}

.basket-target-opt:hover {
  background: var(--bg-subtle);
  color: var(--ink);
}

.basket-target-opt.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.confirm-text {
  font-size: 12px;
  color: var(--ink);
  line-height: 1.5;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
