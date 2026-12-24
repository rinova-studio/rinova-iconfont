<script setup lang="ts">
import { toggleVisible } from './selection';
import type {
  CopyAnalyzeItemResult,
  CopyCommitResponse,
  ProjectSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { projectsApi } from '../../api/projects';
import { useBasketStore } from '../../stores/basket';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { formatErrorMessage } from '../../utils/error-messages';
import { runWithGlobalUnsavedGuard } from '../../utils/unsaved-guard';
import { buildSvgBundleZipBlob } from '../../utils/svg-zip';
import AppIcon from '../base/AppIcon.vue';
import { hasActiveModalLayer, hasActivePopperLayer } from '../base/escape-guard';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';

type BasketPhase = 'list' | 'clear' | 'copy';

const router = useRouter();
const basket = useBasketStore();
const toast = useToastStore();

const search = ref('');
const basketMulti = ref(false);
const selectedKeys = ref<string[]>([]);
const phase = ref<BasketPhase>('list');

const targetQuery = ref('');
const projects = ref<ProjectSummary[]>([]);
const targetProjectId = ref('');

const analyzing = ref(false);
const committing = ref(false);
const analyzeResults = ref<CopyAnalyzeItemResult[] | null>(null);
const commitResult = ref<CopyCommitResponse | null>(null);
const copyError = ref('');
const itemActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});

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

const selectAllGlyph = computed(() => {
  if (allVisibleSelected.value) return '☑';
  if (someVisibleSelected.value) return '⊟';
  return '☐';
});

const selectedItems = computed(() => {
  const set = new Set(selectedKeys.value);
  return basket.items.filter((item) => set.has(item.key));
});

const selectedSourceProjectIds = computed(
  () => new Set(selectedItems.value.map((item) => item.sourceProjectId)),
);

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
    if (editableProjects.value.length > 0 && !editableProjects.value.some((p) => p.id === targetProjectId.value)) {
      targetProjectId.value = editableProjects.value[0]!.id;
    }
  } catch {
    void 0;
  }
}

function resetCopyPhase(): void {
  if (committing.value) return;
  phase.value = 'list';
  targetQuery.value = '';
  targetProjectId.value = '';
  copyError.value = '';
  analyzeResults.value = null;
  commitResult.value = null;
  precheckSeq += 1;
}

watch(
  () => basket.drawerOpen,
  (open) => {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('basket-drawer-open', open);
    }
    if (open) {
      basketMulti.value = false;
      selectedKeys.value = [];
      phase.value = 'list';
      analyzeResults.value = null;
      commitResult.value = null;
      copyError.value = '';
    } else if (typeof document !== 'undefined') {
      const trigger = document.querySelector<HTMLButtonElement>('[data-testid="basket-trigger"]');
      trigger?.focus({ preventScroll: true });
    }
  },
  { immediate: true },
);

watch(editableProjects, (list) => {
  if (phase.value === 'copy' && !list.some((p) => p.id === targetProjectId.value)) {
    targetProjectId.value = list[0]?.id ?? '';
  }
});

watch(
  () => basket.items.map((i) => i.key).join(','),
  () => {
    const valid = new Set(basket.items.map((i) => i.key));
    selectedKeys.value = selectedKeys.value.filter((k) => valid.has(k));
    if (basket.items.length === 0 && phase.value !== 'list') {
      resetCopyPhase();
    }
  },
);

async function runPrecheck(overrideSlugs?: Record<string, string>): Promise<void> {
  if (
    phase.value !== 'copy' ||
    !basket.drawerOpen ||
    !targetProjectId.value ||
    selectedItems.value.length === 0
  ) {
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
          action:
            row.status === 'duplicate_graphic' || row.status === 'history_slug' ? 'copy' : 'rename',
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
  () => [selectedKeys.value.join(','), targetProjectId.value, phase.value, basket.drawerOpen],
  () => {
    precheckSeq += 1;
    analyzing.value = false;
    analyzeResults.value = null;
    itemActions.value = {};
    if (precheckTimer !== null) window.clearTimeout(precheckTimer);
    if (phase.value !== 'copy' || !basket.drawerOpen || selectedKeys.value.length === 0) {
      return;
    }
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

function toggleBasketMulti(): void {
  basketMulti.value = !basketMulti.value;
  selectedKeys.value = [];
  resetCopyPhase();
}

function toggleSelectAllVisible(): void {
  if (!basketMulti.value) return;
  selectedKeys.value = toggleVisible(selectedKeys.value, visibleKeys.value);
}

function toggleItem(key: string): void {
  if (!basketMulti.value) {
    selectedKeys.value = selectedKeys.value[0] === key ? [] : [key];
    return;
  }
  if (selectedKeys.value.includes(key)) {
    selectedKeys.value = selectedKeys.value.filter((k) => k !== key);
  } else {
    selectedKeys.value = [...selectedKeys.value, key];
  }
}

function removeSelected(): void {
  if (selectedKeys.value.length === 0) return;
  const removed = basket.removeKeys(selectedKeys.value);
  selectedKeys.value = [];
  phase.value = 'list';
  if (removed.length > 0) {
    toast.show(`已移出 ${removed.length} 枚图标`, {
      action: {
        label: '撤销',
        onClick: () => {
          basket.restoreMany(removed);
        },
      },
    });
  }
}

function confirmClearBasket(): void {
  const removed = basket.clear();
  selectedKeys.value = [];
  resetCopyPhase();
  if (removed.length > 0) {
    toast.show(`已清空 ${removed.length} 枚暂存图标`, {
      action: {
        label: '撤销',
        onClick: () => {
          basket.restoreMany(removed);
        },
      },
    });
  }
}

function exportSelectedSvg(): void {
  if (selectedItems.value.length === 0) return;
  if (selectedItems.value.length === 1) {
    const single = selectedItems.value[0]!;
    const blob = new Blob([single.svg], { type: 'image/svg+xml;charset=utf-8' });
    saveBlob(blob, `${single.slug}.svg`);
    toast.show(`已导出 ${single.slug}.svg`, 'ok');
    return;
  }
  const zipBlob = buildSvgBundleZipBlob(
    selectedItems.value.map((item) => ({ slug: item.slug, svg: item.svg })),
  );
  saveBlob(zipBlob, 'rinova-basket-svg.zip');
  toast.show(`已打包导出 ${selectedItems.value.length} 枚 SVG`, 'ok');
}

function enterCopyPhase(): void {
  if (selectedItems.value.length === 0) return;
  phase.value = 'copy';
  void loadProjects();
}

function goHomeToPick(): void {
  basket.closeDrawer();
  runWithGlobalUnsavedGuard(() => {
    void router.push('/home');
  });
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

    const targetId = targetProjectId.value;
    const targetName = selectedTargetProject.value?.name ?? '目标项目';
    const res = await projectsApi.commitCopy(targetId, { items: commitItems });
    commitResult.value = res;
    const succeededKeys = res.results
      .filter((r) => r.status === 'created')
      .map((r) => r.clientKey)
      .filter((k): k is string => Boolean(k));
    if (res.createdCount > 0) {
      basket.removeKeys(succeededKeys);
      selectedKeys.value = selectedKeys.value.filter((k) => !succeededKeys.includes(k));
      toast.show(`已复制 ${res.createdCount} 枚图标到「${targetName}」草稿`, {
        tone: 'ok',
        action: {
          label: '查看草稿',
          onClick: () => {
            basket.closeDrawer();
            runWithGlobalUnsavedGuard(() => {
              void router.push(`/workbench/${targetId}/draft`);
            });
          },
        },
      });
    }
    if (res.failedCount === 0) {
      resetCopyPhase();
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '复制提交失败，请重试');
  } finally {
    committing.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (!basket.drawerOpen || event.key !== 'Escape' || event.defaultPrevented) {
    return;
  }
  if (hasActiveModalLayer(document) || hasActivePopperLayer(document)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (phase.value !== 'list' && !committing.value) {
    resetCopyPhase();
    return;
  }
  basket.closeDrawer();
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
  if (precheckTimer !== null) window.clearTimeout(precheckTimer);
  if (typeof document !== 'undefined') {
    document.body.classList.remove('basket-drawer-open');
  }
});
</script>

<template>
  <Teleport to="body">
    <aside
      v-if="basket.drawerOpen"
      class="basket-drawer"
      role="dialog"
      aria-modal="false"
      aria-label="图标篮"
      data-testid="icon-basket-drawer"
    >
      <header class="basket-head">
        <div class="basket-title-wrap">
          <h3>
            图标篮 <span class="mono">({{ basket.count }})</span>
          </h3>
          <small>跨项目暂存与复用 · 移除不影响来源</small>
        </div>
        <button
          type="button"
          class="btn btn-flat basket-close-btn"
          aria-label="关闭图标篮"
          @click="basket.closeDrawer()"
        >
          <AppIcon name="close" :size="17" />
        </button>
      </header>

      <section class="basket-body" :inert="committing">
        <div v-if="basket.count === 0" class="basket-empty">
          <AppIcon name="basket" :size="32" />
          <strong>图标篮是空的</strong>
          <p class="field-hint">
            在已发布库或项目草稿中选择图标，点击「加入图标篮」即可跨项目暂存。
          </p>
          <button type="button" class="btn btn-blue" @click="goHomeToPick">
            去图标广场挑选
          </button>
        </div>

        <template v-else>
          <div class="basket-toolbar">
            <div class="search-box basket-search">
              <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
              <input
                v-model="search"
                type="search"
                class="input"
                placeholder="筛选名称、标识或来源项目"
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

            <div class="basket-mode-row">
              <button
                type="button"
                class="btn btn-sm"
                :class="{ 'btn-selected': basketMulti }"
                :aria-pressed="basketMulti"
                @click="toggleBasketMulti"
              >
                {{ basketMulti ? '退出多选' : '多选' }}
              </button>
              <button
                v-if="basketMulti"
                type="button"
                class="btn btn-sm btn-flat mono"
                :disabled="!filteredItems.length"
                @click="toggleSelectAllVisible"
              >
                {{ selectAllGlyph }} 全选
              </button>
              <span class="basket-grow"></span>
              <button
                type="button"
                class="btn btn-sm btn-flat text-danger"
                @click="phase = phase === 'clear' ? 'list' : 'clear'"
              >
                清空
              </button>
            </div>
          </div>

          <div v-if="phase === 'clear'" class="basket-clear-confirm" role="region" aria-label="确认清空">
            <span>仅移出当前账号暂存，来源项目与已发布版本不受影响。</span>
            <div class="basket-clear-btns">
              <button type="button" class="btn btn-sm" @click="phase = 'list'">取消</button>
              <button type="button" class="btn btn-sm btn-danger-solid" @click="confirmClearBasket">
                确认清空
              </button>
            </div>
          </div>

          <div v-if="filteredItems.length === 0" class="basket-empty">
            <strong>未找到匹配的暂存图标</strong>
            <button type="button" class="btn btn-sm" @click="search = ''">清除筛选</button>
          </div>

          <div v-else class="basket-grid" :class="{ 'is-multi': basketMulti }">
            <button
              v-for="item in filteredItems"
              :key="item.key"
              type="button"
              class="basket-tile"
              :aria-pressed="selectedKeys.includes(item.key)"
              @click="toggleItem(item.key)"
            >
              <span v-if="basketMulti" class="basket-check" aria-hidden="true">
                <AppIcon name="check" :size="11" />
              </span>
              <SvgGlyph :svg="item.svg" :size="28" />
              <span class="basket-tile-name">{{ item.displayName || item.slug }}</span>
              <small class="basket-tile-src">{{ item.sourceProjectName }}</small>
            </button>
          </div>

          <!-- Inline Copy-to-Project Preflight -->
          <div v-if="phase === 'copy'" class="basket-copy-pane">
            <div class="field">
              <label class="field-label">复制到目标项目草稿</label>
              <RSelect
                v-model="targetProjectId"
                :options="targetSelectOptions"
                placeholder="选择可写目标项目（已排除来源与归档项目）"
                empty-text="暂无可写目标项目"
                aria-label="选择目标项目"
              />
              <span class="field-hint">仅写入目标项目草稿，不修改来源项目与已发布版本。</span>
            </div>

            <div v-if="targetProjectId" class="basket-precheck-summary mono" aria-live="polite">
              <template v-if="analyzing">正在核对标识冲突...</template>
              <template v-else>
                预检结果：可复制 {{ readyCount }} 枚 · 待处理冲突 {{ conflictItems.length }} 枚
              </template>
            </div>

            <div v-if="copyError" class="form-error" role="alert">{{ copyError }}</div>

            <div v-if="conflictItems.length > 0" class="basket-conflicts">
              <div class="basket-conflict-head">
                <strong>待处理项（{{ conflictItems.length }} 枚）</strong>
                <button type="button" class="btn btn-xs" :disabled="analyzing" @click="recheckRenames">
                  核对改名
                </button>
              </div>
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
                    style="width: 118px"
                    @update:model-value="
                      (val) => (itemActions[rowKey(row)]!.action = val as 'copy' | 'rename' | 'skip')
                    "
                  />
                  <input
                    v-if="itemActions[rowKey(row)]!.action === 'rename'"
                    v-model="itemActions[rowKey(row)]!.slug"
                    type="text"
                    class="input mono basket-rename-input"
                    placeholder="新标识 slug"
                  />
                </template>
              </div>
            </div>
          </div>
        </template>
      </section>

      <footer
        v-if="basket.count > 0 && (basketMulti || selectedItems.length > 0 || phase === 'copy')"
        class="basket-foot"
      >
        <template v-if="phase === 'copy'">
          <button type="button" class="btn" :disabled="committing" @click="resetCopyPhase">
            返回
          </button>
          <span class="basket-grow"></span>
          <button
            type="button"
            class="btn btn-blue"
            :disabled="
              selectedItems.length === 0 ||
              !targetProjectId ||
              analyzing ||
              committing ||
              readyCount === 0
            "
            @click="runCommit"
          >
            {{ committing ? '复制中...' : `确认复制 ${readyCount} 枚` }}
          </button>
        </template>

        <template v-else>
          <small class="basket-foot-summary">
            <template v-if="selectedItems.length > 0">
              {{
                basketMulti
                  ? `已选 ${selectedItems.length} 枚`
                  : selectedItems[0]!.displayName || selectedItems[0]!.slug
              }}
            </template>
            <template v-else>选择图标后可执行操作</template>
          </small>
          <button
            type="button"
            class="btn"
            :disabled="selectedItems.length === 0"
            @click="removeSelected"
          >
            移除
          </button>
          <button
            type="button"
            class="btn"
            :disabled="selectedItems.length === 0"
            @click="exportSelectedSvg"
          >
            导出 SVG
          </button>
          <button
            type="button"
            class="btn btn-blue"
            :disabled="selectedItems.length === 0"
            @click="enterCopyPhase"
          >
            复制到项目
          </button>
        </template>
      </footer>
    </aside>
  </Teleport>
</template>

<style scoped>
/* Non-modal right drawer: 560px desktop / 100vw mobile, NO blocking dark backdrop */
.basket-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(560px, 100vw);
  height: 100dvh;
  max-height: 100dvh;
  z-index: 70;
  background: var(--bg);
  border-left: 1px solid var(--line);
  box-shadow: var(--lift);
  display: flex;
  flex-direction: column;
  animation: basket-drawer-in 320ms var(--ease);
}

@keyframes basket-drawer-in {
  from {
    opacity: 0;
    transform: translateX(32px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.basket-head {
  flex-shrink: 0;
  padding: 14px 20px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.basket-title-wrap h3 {
  font-size: 16px;
  font-weight: 700;
}

.basket-title-wrap small {
  display: block;
  font-size: 12px;
  color: var(--ink-2);
  margin-top: 2px;
}

.basket-close-btn {
  width: 36px;
  height: 36px;
  min-height: 36px;
  padding: 0;
}

.basket-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.basket-empty {
  padding: 56px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.basket-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.basket-mode-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.basket-grow {
  flex: 1;
}

.btn-selected {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.text-danger {
  color: var(--danger);
}

.basket-clear-confirm {
  padding: 12px 14px;
  background: var(--soft);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 13px;
}

.basket-clear-btns {
  display: flex;
  gap: 8px;
}

.basket-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.basket-tile {
  position: relative;
  min-height: 108px;
  padding: 14px 6px 10px;
  border: 0;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.basket-tile:hover {
  background: var(--well);
}

.basket-tile[aria-pressed='true'] {
  background: var(--soft);
  color: var(--accent);
  box-shadow: inset 0 0 0 2px var(--accent);
}

.basket-check {
  position: absolute;
  top: 7px;
  left: 7px;
  width: 17px;
  height: 17px;
  border: 1px solid var(--ink-2);
  background: var(--bg);
  color: transparent;
  display: grid;
  place-items: center;
}

.basket-tile[aria-pressed='true'] .basket-check {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--button);
}

.basket-tile-name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
}

.basket-tile-src {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--ink-2);
}

.basket-copy-pane {
  border-top: 1px solid var(--line);
  padding-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.basket-precheck-summary {
  font-size: 12.5px;
  color: var(--accent);
  background: var(--soft);
  padding: 8px 12px;
}

.basket-conflicts {
  border: 1px solid var(--line);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.basket-conflict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
}

.basket-conflict-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.basket-rename-input {
  width: 148px;
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
}

.basket-foot {
  flex-shrink: 0;
  padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  background: var(--well);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.basket-foot-summary {
  flex: 1;
  min-width: 100px;
  font-size: 12.5px;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 760px) {
  .basket-close-btn {
    width: var(--ctrl-h);
    height: var(--ctrl-h);
    min-height: var(--ctrl-h);
  }
}

@media (max-width: 560px) {
  .basket-body,
  .basket-foot {
    padding-inline: 12px;
  }

  .basket-foot-summary {
    flex-basis: 100%;
  }

  .basket-foot .btn {
    flex: 1;
    padding-inline: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .basket-drawer {
    animation: none;
  }
}
</style>
