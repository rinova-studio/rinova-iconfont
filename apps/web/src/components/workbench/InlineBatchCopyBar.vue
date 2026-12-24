<script setup lang="ts">
import type {
  CopyAnalyzeItemResult,
  CopyCommitResponse,
  ProjectSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import AppIcon from '../base/AppIcon.vue';
import NearPopover from '../base/NearPopover.vue';
import SelectionDock from './SelectionDock.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';

export interface BatchCopySourceItem {
  id: string;
  slug: string;
  displayName: string;
  svg: string;
  sourceType: 'draft' | 'release';
  sourceProjectId: string;
  sourceProjectName: string;
  sourceReleaseId?: string | null;
  sourceReleaseVersion?: string | null;
  expectedSourceHash?: string | null;
  expectedSourceUpdatedAt?: number | null;
}

const props = withDefaults(
  defineProps<{
    sourceProjectId: string;
    selectedItems: BatchCopySourceItem[];
    editableDraft?: boolean;
    exporting?: boolean;
    deleting?: boolean;
    deleteError?: string;
  }>(),
  {
    editableDraft: false,
    exporting: false,
    deleting: false,
    deleteError: '',
  },
);

const emit = defineEmits<{
  clear: [];
  exit: [];
  move: [];
  remove: [id: string];
  addToBasket: [];
  exportSvg: [];
  addKeywords: [];
  convertMonochrome: [];
  batchDeleteConfirm: [];
  clearDeleteError: [];
  copied: [succeededIds: string[]];
}>();

const router = useRouter();
const toast = useToastStore();

const choosing = ref(false);
const selected = computed(() => props.selectedItems.map(i => ({ id: i.id, name: i.displayName || i.slug, svg: i.svg })));
function cancelCopy() {
  if (committing.value) return;
  choosing.value = false;
  targetProjectId.value = targetQuery.value = copyError.value = '';
  analyzeResults.value = commitResult.value = null;
  precheckSeq++;
}
const targets = ref<ProjectSummary[]>([]);
const targetQuery = ref('');
const targetProjectId = ref('');
const analyzing = ref(false);
const committing = ref(false);
const analyzeResults = ref<CopyAnalyzeItemResult[] | null>(null);
const commitResult = ref<CopyCommitResponse | null>(null);
const copyError = ref('');
const itemActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});

const deletePopoverOpen = ref(false);
const deleteAnchor = ref<HTMLElement | null>(null);
const moreOpen = ref(false);
const moreAnchor = ref<HTMLElement | null>(null);

function toggleMorePopover(event: MouseEvent): void {
  moreAnchor.value = event.currentTarget as HTMLElement;
  moreOpen.value = !moreOpen.value;
}

let precheckTimer: number | null = null;
let precheckSeq = 0;

function copyActionOptions(status: CopyAnalyzeItemResult['status']): SelectOption[] {
  const options: SelectOption[] = [];
  if (status === 'duplicate_graphic' || status === 'history_slug') {
    options.push({ value: 'copy', label: '确认复制' });
  }
  options.push({ value: 'rename', label: '改名复制' });
  options.push({ value: 'skip', label: '跳过' });
  return options;
}

const filteredTargets = computed(() => {
  const q = targetQuery.value.trim().toLowerCase();
  return targets.value.filter((p) => {
    if (p.status !== 'active' || p.id === props.sourceProjectId) {
      return false;
    }
    if (!q) {
      return true;
    }
    return p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q);
  });
});

const targetSelectOptions = computed<SelectOption[]>(() =>
  filteredTargets.value.map((p) => ({
    value: p.id,
    label: `${p.name} (${p.slug})`,
  })),
);

const selectedTarget = computed(
  () => targets.value.find((p) => p.id === targetProjectId.value) ?? null,
);

const itemById = computed(() => new Map(props.selectedItems.map((i) => [i.id, i])));

function rowKey(item: CopyAnalyzeItemResult): string {
  return item.clientKey || `${item.sourceProjectId}::${item.sourceIconId}`;
}

function isResolvableConflict(status: CopyAnalyzeItemResult['status']): boolean {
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
  if (!analyzeResults.value) {
    return 0;
  }
  let count = 0;
  for (const row of analyzeResults.value) {
    if (row.status === 'ready') {
      count += 1;
      continue;
    }
    if (isResolvableConflict(row.status)) {
      const dec = itemActions.value[rowKey(row)];
      if (dec && dec.action !== 'skip') {
        if (dec.action === 'rename' && !dec.slug.trim()) continue;
        count += 1;
      }
    }
  }
  return count;
});

const pendingCount = computed(() => {
  if (!analyzeResults.value) {
    return 0;
  }
  return conflictItems.value.length;
});

async function loadTargets(): Promise<void> {
  try {
    const res = await projectsApi.list('');
    if (!choosing.value) return;
    targets.value = res.projects.filter((p) => p.status === 'active');
    const valid = res.projects.filter((p) => p.status === 'active' && p.id !== props.sourceProjectId);
    if (!valid.some((p) => p.id === targetProjectId.value)) {
      targetProjectId.value = valid[0]?.id ?? '';
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '读取目标项目失败');
  }
}

async function runPrecheck(overrideSlugs?: Record<string, string>): Promise<void> {
  if (!choosing.value || !targetProjectId.value || props.selectedItems.length === 0) {
    analyzeResults.value = null;
    copyError.value = '';
    return;
  }
  if (props.selectedItems.length > 200) {
    copyError.value = '单次最多复制 200 枚图标';
    return;
  }
  const seq = ++precheckSeq;
  analyzing.value = true;
  copyError.value = '';
  try {
    const analyzed = await projectsApi.analyzeCopy(targetProjectId.value, {
      items: props.selectedItems.map((item) => ({
        clientKey: item.id,
        sourceType: item.sourceType,
        sourceProjectId: item.sourceProjectId,
        sourceReleaseId: item.sourceReleaseId ?? undefined,
        sourceIconId: item.id,
        slug: overrideSlugs?.[item.id] || undefined,
        expectedSourceHash: item.expectedSourceHash ?? undefined,
        expectedSourceUpdatedAt: item.expectedSourceUpdatedAt ?? undefined,
      })),
    });
    if (seq !== precheckSeq) return;
    analyzeResults.value = analyzed.items;
    const nextActions: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }> = {};
    for (const row of analyzed.items) {
      const key = rowKey(row);
      const prev = itemActions.value[key];
      if (row.status === 'ready') {
        nextActions[key] = {
          action: 'copy',
          slug: overrideSlugs?.[key] || row.targetSlug || row.sourceSlug || '',
        };
      } else if (isResolvableConflict(row.status)) {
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

function schedulePrecheck(): void {
  if (precheckTimer !== null) {
    window.clearTimeout(precheckTimer);
  }
  precheckTimer = window.setTimeout(() => {
    void runPrecheck();
  }, 150);
}

watch(
  () => [props.selectedItems.map((i) => i.id).join(','), targetProjectId.value],
  () => {
    deletePopoverOpen.value = false;
    moreOpen.value = false;
    precheckSeq++;
    analyzeResults.value = null;
    analyzing.value = false;
    itemActions.value = {};
    if (!props.selectedItems.length) cancelCopy();
    if (choosing.value) schedulePrecheck();
  },
);

watch(filteredTargets, (list) => {
  if (choosing.value && !list.some((p) => p.id === targetProjectId.value)) {
    targetProjectId.value = list[0]?.id ?? '';
  }
});

function recheckRenames(): void {
  const overrides: Record<string, string> = {};
  for (const [k, dec] of Object.entries(itemActions.value)) {
    if (dec.action === 'rename' && dec.slug.trim()) {
      overrides[k] = dec.slug.trim();
    }
  }
  void runPrecheck(overrides);
}

async function executeCommit(): Promise<void> {
  if (!choosing.value || committing.value || analyzing.value || !filteredTargets.value.some(p => p.id === targetProjectId.value) || !analyzeResults.value || readyCount.value === 0) {
    return;
  }
  committing.value = true;
  copyError.value = '';
  try {
    const payload = analyzeResults.value
      .map((row) => {
        const key = rowKey(row);
        const src = itemById.value.get(key);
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
    const succeededIds = res.results
      .filter((r) => r.status === 'created')
      .map((r) => r.clientKey || r.sourceIconId);
    if (res.createdCount > 0) {
      toast.show(`已复制 ${res.createdCount} 枚图标到「${selectedTarget.value?.name ?? '目标项目'}」草稿`);
      emit('copied', succeededIds);
    }
    if (res.failedCount === 0) {
      analyzeResults.value = null;
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status >= 500 || !error.status) {
      analyzeResults.value = null;
      copyError.value = '复制结果未知，请先核对目标草稿再重新选择复制';
    } else copyError.value = formatErrorMessage(error, '跨项目复制提交失败');
  } finally {
    committing.value = false;
  }
}

function openTargetDraft(): void {
  if (!targetProjectId.value) return;
  void router.push(`/workbench/${targetProjectId.value}/draft`);
}

function openBatchDeletePopover(event: MouseEvent): void {
  emit('clearDeleteError');
  deleteAnchor.value = event.currentTarget as HTMLElement;
  deletePopoverOpen.value = true;
}

function closeBatchDeletePopover(): void {
  if (props.deleting) {
    return;
  }
  deletePopoverOpen.value = false;
  emit('clearDeleteError');
}

function closeDeleteAfterSuccess(): void {
  deletePopoverOpen.value = false;
}

defineExpose({
  closeDeleteAfterSuccess,
});



onBeforeUnmount(() => {
  if (precheckTimer !== null) {
    window.clearTimeout(precheckTimer);
  }
});
</script>

<template>
  <SelectionDock :items="selected" data-testid="inline-batch-copy-bar"
    :busy="committing || deleting || exporting" :step="choosing"
    @clear="emit('clear')" @exit="emit('exit'); emit('clear')" @remove="emit('remove', $event)" @back="cancelCopy">
    <template #actions>
      <button v-if="choosing" class="btn btn-sm" :disabled="committing" @click="cancelCopy">取消复制</button>
      <template v-else>
        <div class="batch-actions" :inert="deleting || exporting">
          <button v-if="editableDraft" type="button" class="btn btn-sm" @click="emit('move')">
            <AppIcon name="folder" :size="14" />
            <span>移入分组</span>
          </button>
          <button type="button" class="btn btn-sm btn-blue" @click="emit('addToBasket')">
            <AppIcon name="basket" :size="14" />
            <span>加入图标篮</span>
          </button>
          <button
            type="button"
            class="btn btn-sm"
            aria-haspopup="menu"
            :aria-expanded="moreOpen"
            data-testid="batch-more-btn"
            @click="toggleMorePopover"
          >
            <span>更多操作</span>
            <AppIcon name="chevron-down" :size="12" />
          </button>
          <button
            v-if="editableDraft"
            type="button"
            class="btn btn-sm btn-danger"
            aria-label="批量删除"
            title="批量删除"
            @click="openBatchDeletePopover"
          >
            <AppIcon name="trash" :size="14" />
            <span>删除</span>
          </button>
        </div>
      </template>
    </template>
    <template v-if="choosing">
    <div class="batch-row route-line" :inert="committing">
      <div class="search-box route-search">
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
        placeholder="选择可写目标项目"
        empty-text="暂无可写目标项目"
        aria-label="选择目标项目"
        class="route-select"
      />

      <span class="mono precheck-stat" aria-live="polite">
        <template v-if="selectedItems.length === 0">未选择图标</template>
        <template v-else-if="analyzing">预检中...</template>
        <template v-else>可复制 {{ readyCount }} · 待处理 {{ pendingCount }}</template>
      </span>

      <button
        type="button"
        class="btn btn-blue"
        :disabled="selectedItems.length === 0 || !targetProjectId || analyzing || committing || readyCount === 0"
        @click="executeCommit"
      >
        <AppIcon name="copy" :size="14" />
        <span>{{ committing ? '复制中...' : '确认复制' }}</span>
      </button>
    </div>

    <div v-if="copyError" class="form-error batch-msg" role="alert">{{ copyError }}</div>

    <!-- Inline conflicts (expanded ONLY when conflicts exist) -->
    <div v-if="conflictItems.length > 0" class="batch-conflicts">
      <div class="batch-conflict-head">
        <strong>待处理项（{{ conflictItems.length }} 枚存在冲突或异常）</strong>
        <button type="button" class="btn btn-xs" :disabled="analyzing" @click="recheckRenames">
          核对改名
        </button>
      </div>
      <div class="batch-conflict-list">
        <div v-for="row in conflictItems" :key="rowKey(row)" class="batch-conflict-item">
          <span v-if="itemById.get(rowKey(row))" class="conflict-thumb">
            <SvgGlyph :svg="itemById.get(rowKey(row))!.svg" :size="18" />
          </span>
          <span class="mono conflict-slug">{{ row.sourceSlug || row.sourceIconId }}</span>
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
              placeholder="新标识 slug"
            />
          </template>
          <button
            v-else-if="row.status === 'source_changed'"
            type="button"
            class="btn btn-xs"
            @click="runPrecheck()"
          >
            更新预览
          </button>
        </div>
      </div>
    </div>

    <!-- Outcome summary with quick jump to target draft -->
    <div v-if="commitResult" class="batch-outcome" role="status">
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

    </template>
    <!-- Nearby non-modal More Batch Operations popover -->
    <NearPopover
      :open="moreOpen"
      :anchor-el="moreAnchor"
      :width="196"
      align="right"
      prefer="top"
      role="menu"
      aria-label="更多批量操作"
      @close="moreOpen = false"
    >
      <div class="more-pop-head">
        <span>批量操作</span>
        <button
          type="button"
          class="btn btn-xs btn-flat"
          aria-label="关闭批量操作菜单"
          @click="moreOpen = false"
        >
          <AppIcon name="close" :size="12" />
        </button>
      </div>
      <button
        type="button"
        class="pop-item"
        role="menuitem"
        :disabled="exporting"
        @click="moreOpen = false; emit('exportSvg')"
      >
        <span>{{ exporting ? '打包中…' : '导出 SVG' }}</span>
        <AppIcon name="download" :size="13" />
      </button>
      <button
        type="button"
        class="pop-item"
        role="menuitem"
        @click="moreOpen = false; choosing = true; loadTargets()"
      >
        <span>复制到项目</span>
        <AppIcon name="copy" :size="13" />
      </button>
      <template v-if="editableDraft">
        <button
          type="button"
          class="pop-item"
          role="menuitem"
          @click="moreOpen = false; emit('addKeywords')"
        >
          <span>追加关键词</span>
          <AppIcon name="plus" :size="13" />
        </button>
        <button
          type="button"
          class="pop-item"
          role="menuitem"
          @click="moreOpen = false; emit('convertMonochrome')"
        >
          <span>转换为单色</span>
          <AppIcon name="sun" :size="13" />
        </button>
      </template>
    </NearPopover>

    <!-- Nearby batch delete confirmation popover (6px offset, no extra dock confirm bar) -->
    <NearPopover
      :open="deletePopoverOpen"
      :anchor-el="deleteAnchor"
      :width="284"
      align="right"
      prefer="top"
      aria-label="确认批量删除草稿图标"
      @close="closeBatchDeletePopover"
    >
      <div class="near-confirm-title">从草稿删除已选 {{ selectedItems.length }} 枚？</div>
      <p class="near-confirm-desc">
        仅影响当前草稿，已发布版本保留。
      </p>
      <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
      <div class="near-confirm-actions">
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
          class="btn btn-sm btn-danger-solid"
          :disabled="deleting"
          @click="emit('batchDeleteConfirm')"
        >
          {{ deleting ? '删除中...' : deleteError ? '重试删除' : '确认删除' }}
        </button>
      </div>
    </NearPopover>
  </SelectionDock>
</template>

<style scoped>
.batch-actions, .batch-secondary { display: flex; gap: 8px; align-items: center; }
.batch-secondary { gap: 14px; font-size: 12px; color: var(--ink-2); }
.batch-secondary button:hover { color: var(--accent); }
.batch-actions .btn-danger { color: var(--danger); border-color: var(--danger); }
@media(max-width: 760px) {
  .batch-actions, .batch-secondary { width: 100%; justify-content: center; gap: 6px; }
  .batch-actions .btn { padding-inline: 6px; font-size: 12px; }
}
.route-line {
  display: grid;
  grid-template-columns: minmax(110px, 160px) minmax(160px, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

.route-search {
  min-width: 0;
}

.route-select {
  min-width: 0;
}

.precheck-stat {
  font-size: 12px;
  color: var(--ink-2);
  white-space: nowrap;
  padding: 0 4px;
}

.batch-conflicts {
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 180px;
  overflow-y: auto;
}

.batch-conflict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}

.batch-conflict-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.batch-conflict-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.conflict-thumb {
  width: 24px;
  height: 24px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.conflict-slug {
  font-weight: 600;
}

.conflict-select {
  width: 112px;
}

.conflict-input {
  width: 150px;
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
}

.batch-outcome {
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

.more-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
  padding-bottom: 4px;
  border-bottom: 1px solid var(--line);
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
  .route-line {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
