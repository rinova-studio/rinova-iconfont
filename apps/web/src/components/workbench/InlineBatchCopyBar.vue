<script setup lang="ts">
import type {
  CopyAnalyzeItemResult,
  CopyCommitResponse,
  ProjectSummary,
} from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import AppIcon from '../base/AppIcon.vue';
import NearPopover from '../base/NearPopover.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';

function copyActionOptions(status: CopyAnalyzeItemResult['status']): SelectOption[] {
  const options: SelectOption[] = [];
  if (status === 'duplicate_graphic' || status === 'history_slug') {
    options.push({ value: 'copy', label: '确认复制' });
  }
  options.push({ value: 'rename', label: '改名复制' });
  options.push({ value: 'skip', label: '跳过' });
  return options;
}

export interface BatchCopySourceItem {
  id: string;
  slug: string;
  displayName: string;
  sourceType: 'draft' | 'release';
  sourceProjectId: string;
  sourceReleaseId?: string | null;
  expectedSourceHash?: string | null;
  expectedSourceUpdatedAt?: number | null;
}

const props = withDefaults(
  defineProps<{
    sourceProjectId: string;
    visibleCount: number;
    selectedVisibleCount: number;
    selectedItems: BatchCopySourceItem[];
    editable?: boolean;
    exporting?: boolean;
    deleting?: boolean;
    deleteError?: string;
  }>(),
  {
    editable: false,
    exporting: false,
    deleting: false,
    deleteError: '',
  },
);

const emit = defineEmits<{
  toggleSelectAll: [];
  exitMultiSelect: [];
  addToBasket: [];
  exportSvg: [];
  batchDelete: [];
  clearDeleteError: [];
}>();

const toast = useToastStore();

const projects = ref<ProjectSummary[]>([]);
const targetQuery = ref('');
const targetProjectId = ref('');
const targetDropdownOpen = ref(false);

const analyzing = ref(false);
const committing = ref(false);
const analyzeResults = ref<CopyAnalyzeItemResult[] | null>(null);
const commitResult = ref<CopyCommitResponse | null>(null);
const copyError = ref('');
const itemActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});

const deletePopoverOpen = ref(false);
const deleteAnchor = ref<HTMLElement | null>(null);

const allVisibleSelected = computed(
  () => props.visibleCount > 0 && props.selectedVisibleCount === props.visibleCount,
);
const someVisibleSelected = computed(
  () => props.selectedVisibleCount > 0 && !allVisibleSelected.value,
);

const candidateProjects = computed(() => {
  const q = targetQuery.value.trim().toLowerCase();
  return projects.value.filter((project) => {
    if (project.status !== 'active' || project.id === props.sourceProjectId) {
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

const selectedTarget = computed(
  () => projects.value.find((p) => p.id === targetProjectId.value) ?? null,
);

const conflictItems = computed(
  () => (analyzeResults.value ?? []).filter((row) => row.status !== 'ready'),
);

async function loadTargets(): Promise<void> {
  try {
    const res = await projectsApi.list('');
    projects.value = res.projects;
  } catch {
    void 0;
  }
}

watch(
  () => props.selectedItems.map((i) => i.id).join(','),
  () => {
    analyzeResults.value = null;
    commitResult.value = null;
    copyError.value = '';
  },
);

function pickTarget(project: ProjectSummary): void {
  targetProjectId.value = project.id;
  targetQuery.value = project.name;
  targetDropdownOpen.value = false;
  analyzeResults.value = null;
  commitResult.value = null;
  copyError.value = '';
}

function isResolvableConflict(status: CopyAnalyzeItemResult['status']): boolean {
  return (
    status === 'slug_conflict' ||
    status === 'batch_slug_conflict' ||
    status === 'history_slug' ||
    status === 'duplicate_graphic'
  );
}

function rowKey(row: CopyAnalyzeItemResult): string {
  return row.clientKey ?? `${row.sourceIconId}::${row.index}`;
}

async function handleCopyClick(): Promise<void> {
  if (!targetProjectId.value) {
    copyError.value = '请先在下方选择目标项目';
    return;
  }
  if (props.selectedItems.length === 0) {
    return;
  }
  copyError.value = '';
  commitResult.value = null;
  analyzing.value = true;
  try {
    const analyzed = await projectsApi.analyzeCopy(targetProjectId.value, {
      items: props.selectedItems.map((item) => ({
        clientKey: item.id,
        sourceType: item.sourceType,
        sourceProjectId: item.sourceProjectId,
        sourceReleaseId: item.sourceReleaseId ?? undefined,
        sourceIconId: item.id,
        expectedSourceHash: item.expectedSourceHash ?? undefined,
        expectedSourceUpdatedAt: item.expectedSourceUpdatedAt ?? undefined,
      })),
    });
    analyzeResults.value = analyzed.items;
    const nextActions: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }> = {};
    for (const row of analyzed.items) {
      const key = rowKey(row);
      if (row.status === 'ready') {
        nextActions[key] = {
          action: 'copy',
          slug: row.targetSlug || row.sourceSlug || '',
        };
      } else if (isResolvableConflict(row.status)) {
        nextActions[key] = {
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

    if (!analyzed.items.some((row) => row.status !== 'ready')) {
      await executeCommit();
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '跨项目复制预检失败');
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
    const itemById = new Map(props.selectedItems.map((item) => [item.id, item]));
    const payload = analyzeResults.value
      .map((row) => {
        const key = rowKey(row);
        const src = itemById.get(key);
        const dec = itemActions.value[key] ?? { action: 'skip', slug: '' };
        if (!src) {
          return null;
        }
        const blocked = row.status !== 'ready' && !isResolvableConflict(row.status);
        const shouldSkip = blocked || dec.action === 'skip';
        return {
          clientKey: src.id,
          sourceType: src.sourceType,
          sourceProjectId: src.sourceProjectId,
          sourceReleaseId: src.sourceReleaseId ?? undefined,
          sourceIconId: src.id,
          expectedSourceHash: src.expectedSourceHash ?? undefined,
          expectedSourceUpdatedAt: src.expectedSourceUpdatedAt ?? undefined,
          slug: dec.slug.trim() || undefined,
          skip: shouldSkip || undefined,
          allowDuplicateGraphic: row.status === 'duplicate_graphic' && !shouldSkip ? true : undefined,
          confirmHistoryReuse: row.status === 'history_slug' && !shouldSkip ? true : undefined,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

    const res = await projectsApi.commitCopy(targetProjectId.value, { items: payload });
    commitResult.value = res;
    if (res.createdCount > 0) {
      toast.show(`已复制 ${res.createdCount} 个图标到「${selectedTarget.value?.name ?? '目标项目'}」`);
    }
    if (res.failedCount === 0) {
      analyzeResults.value = null;
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '跨项目复制提交失败');
  } finally {
    committing.value = false;
  }
}

function openBatchDeletePopover(event: MouseEvent): void {
  emit('clearDeleteError');
  deleteAnchor.value = event.currentTarget as HTMLElement;
  deletePopoverOpen.value = true;
}

function closeBatchDeletePopover(): void {
  deletePopoverOpen.value = false;
  emit('clearDeleteError');
}

defineExpose({
  closeBatchDeletePopover,
});

onMounted(() => {
  void loadTargets();
});
</script>

<template>
  <div class="batch-copy-dock" data-testid="inline-batch-copy-bar">
    <!-- Row 1: Selection & primary actions -->
    <div class="batch-row batch-row-top">
      <div class="batch-left">
        <RCheckbox
          class="batch-check-all"
          :model-value="someVisibleSelected ? 'indeterminate' : allVisibleSelected"
          :disabled="visibleCount === 0"
          @change="emit('toggleSelectAll')"
        >
          <span>全选当前筛选 ({{ selectedVisibleCount }}/{{ visibleCount }})</span>
        </RCheckbox>
        <span class="tag tag-accent">已选 {{ selectedItems.length }}</span>
      </div>

      <div class="batch-actions">
        <button
          type="button"
          class="btn btn-sm"
          :disabled="selectedItems.length === 0"
          @click="emit('addToBasket')"
        >
          <AppIcon name="cart" :size="13" />
          <span>加入图标篮</span>
        </button>

        <button
          type="button"
          class="btn btn-sm"
          :disabled="selectedItems.length === 0 || exporting"
          @click="emit('exportSvg')"
        >
          <AppIcon name="download" :size="13" />
          <span>{{ exporting ? '导出中...' : '导出 SVG' }}</span>
        </button>

        <button
          v-if="editable"
          type="button"
          class="btn btn-sm btn-danger"
          :disabled="selectedItems.length === 0 || deleting"
          @click="openBatchDeletePopover"
        >
          <AppIcon name="trash" :size="13" />
          <span>删除所选</span>
        </button>

        <button type="button" class="btn btn-sm" @click="emit('exitMultiSelect')">
          完成多选
        </button>
      </div>
    </div>

    <!-- Row 2: Inline target project search & one-click copy (R48) -->
    <div class="batch-row batch-row-copy">
      <div class="copy-target-picker">
        <div class="search-box copy-target-search">
          <span class="search-box-icon"><AppIcon name="folder" :size="13" /></span>
          <input
            v-model="targetQuery"
            type="text"
            class="input"
            placeholder="搜索并选择目标项目（写入其草稿区）..."
            @focus="targetDropdownOpen = true"
          />
          <button
            v-if="targetQuery"
            type="button"
            class="search-box-clear"
            aria-label="清空目标项目"
            @click="
              targetQuery = '';
              targetProjectId = '';
              analyzeResults = null;
            "
          >
            <AppIcon name="close" :size="12" />
          </button>
        </div>

        <div v-if="targetDropdownOpen" class="target-dropdown">
          <div v-if="candidateProjects.length === 0" class="target-dropdown-empty">
            暂无其他进行中的可选项目
          </div>
          <button
            v-for="project in candidateProjects"
            :key="project.id"
            type="button"
            class="target-dropdown-item"
            :class="{ active: targetProjectId === project.id }"
            @mousedown.prevent="pickTarget(project)"
          >
            <span>{{ project.name }}</span>
            <span class="mono">{{ project.slug }}</span>
          </button>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-blue"
        :disabled="selectedItems.length === 0 || !targetProjectId || analyzing || committing"
        @click="handleCopyClick"
      >
        <AppIcon name="copy" :size="14" />
        <span>
          {{
            analyzing
              ? '预检中...'
              : committing
                ? '复制中...'
                : `复制到项目 (${selectedItems.length})`
          }}
        </span>
      </button>
    </div>

    <div v-if="copyError" class="form-error batch-inline-msg" role="alert">{{ copyError }}</div>

    <!-- In-place conflict drawer only when conflicts/failures exist -->
    <div v-if="conflictItems.length > 0" class="batch-conflicts">
      <div class="batch-conflicts-head">
        <strong>{{ conflictItems.length }} 项存在冲突或需处理</strong>
        <div class="batch-conflicts-btns">
          <button type="button" class="btn btn-xs" @click="analyzeResults = null">收起</button>
          <button
            type="button"
            class="btn btn-xs btn-blue"
            :disabled="committing"
            @click="executeCommit"
          >
            {{ committing ? '提交中...' : '确认并执行复制' }}
          </button>
        </div>
      </div>
      <div class="batch-conflict-list">
        <div v-for="row in conflictItems" :key="rowKey(row)" class="batch-conflict-item">
          <span class="mono">{{ row.sourceSlug || row.sourceIconId }}</span>
          <span
            class="tag"
            :class="isResolvableConflict(row.status) ? 'tag-warn' : 'tag-danger'"
          >
            {{ row.message || row.status }}
          </span>
          <template v-if="isResolvableConflict(row.status) && itemActions[rowKey(row)]">
            <RSelect
              size="sm"
              class="conflict-select"
              :model-value="itemActions[rowKey(row)]!.action"
              :options="copyActionOptions(row.status)"
              aria-label="冲突处理方式"
              @update:model-value="(val) => (itemActions[rowKey(row)]!.action = val as 'copy' | 'rename' | 'skip')"
            />
            <input
              v-if="itemActions[rowKey(row)]!.action === 'rename'"
              v-model="itemActions[rowKey(row)]!.slug"
              type="text"
              class="input mono conflict-input"
              placeholder="新 slug"
            />
          </template>
        </div>
      </div>
    </div>

    <div v-if="commitResult" class="batch-result-msg" role="status">
      已复制 {{ commitResult.createdCount }} 项，跳过 {{ commitResult.skippedCount }} 项，失败 {{ commitResult.failedCount }} 项。
    </div>

    <!-- Non-modal nearby popover for batch delete (R28 / R44) -->
    <NearPopover
      :open="deletePopoverOpen"
      :anchor-el="deleteAnchor"
      prefer="top"
      :width="260"
      aria-label="确认批量删除"
      @close="closeBatchDeletePopover"
    >
      <p class="confirm-text">
        确认删除已选中的 <strong>{{ selectedItems.length }}</strong> 个草稿图标？此操作无法撤销。
      </p>
      <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
      <div class="confirm-actions">
        <button
          type="button"
          class="btn btn-sm"
          data-autofocus
          :disabled="deleting"
          @click="closeBatchDeletePopover"
        >
          取消
        </button>
        <button
          type="button"
          class="btn btn-sm btn-danger"
          :disabled="deleting"
          @click="emit('batchDelete')"
        >
          {{ deleting ? '删除中...' : deleteError ? '重试删除' : '确认删除' }}
        </button>
      </div>
    </NearPopover>
  </div>
</template>

<style scoped>
.batch-copy-dock {
  flex-shrink: 0;
  border-top: 1px solid var(--line-strong);
  background: var(--bg);
  padding: 10px 24px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: 0 -6px 20px rgba(var(--shadow-rgb), 0.06);
}

.batch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.batch-left,
.batch-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.batch-check-all {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.batch-row-copy {
  justify-content: flex-start;
}

.copy-target-picker {
  position: relative;
  flex: 1;
  min-width: 240px;
  max-width: 440px;
}

.target-dropdown {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 200px;
  overflow-y: auto;
  background: var(--bg);
  border: 1px solid var(--line-strong);
  box-shadow: 0 -10px 24px rgba(var(--shadow-rgb), 0.12);
  z-index: 60;
}

.target-dropdown-empty {
  padding: 10px 12px;
  font-size: 12px;
  color: var(--ink-3);
}

.target-dropdown-item {
  width: 100%;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  text-align: left;
  color: var(--ink-2);
}

.target-dropdown-item:hover {
  background: var(--bg-subtle);
  color: var(--ink);
}

.target-dropdown-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.batch-conflicts {
  border: 1px solid var(--line-strong);
  background: var(--bg-subtle);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.batch-conflicts-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}

.batch-conflicts-btns {
  display: flex;
  gap: 6px;
}

.batch-conflict-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 140px;
  overflow-y: auto;
}

.batch-conflict-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11.5px;
}

.conflict-select {
  width: 104px;
  height: 28px;
  min-height: 28px;
}

.conflict-input {
  width: 160px;
  height: 28px;
  min-height: 28px;
}

.batch-inline-msg {
  padding: 6px 10px;
}

.batch-result-msg {
  font-size: 12px;
  color: var(--mint);
}

.confirm-text {
  font-size: 12px;
  line-height: 1.5;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 640px) {
  .batch-copy-dock {
    padding: 10px 14px;
  }
}
</style>
