<script setup lang="ts">
import { toggleVisible } from '../components/workbench/selection';
import type {
  ProjectSummary,
  ReleaseDetail,
  ReleaseIconItem,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
import { hasActiveModalLayer, hasActivePopperLayer } from '../components/base/escape-guard';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import IconInspectorPanel, {
  type InspectorIconData,
} from '../components/workbench/IconInspectorPanel.vue';
import IconSpecimenGrid, {
  type SpecimenIconView,
} from '../components/workbench/IconSpecimenGrid.vue';
import InlineBatchCopyBar, {
  type BatchCopySourceItem,
} from '../components/workbench/InlineBatchCopyBar.vue';
import InstallGuideDrawer from '../components/workbench/InstallGuideDrawer.vue';
import { useBasketStore } from '../stores/basket';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatUnicode, formatVersionLabel } from '../utils/format';

const route = useRoute();
const router = useRouter();
const basket = useBasketStore();
const toast = useToastStore();

const projectId = computed(() => String(route.params.projectId ?? ''));

const project = ref<ProjectSummary | null>(null);
const releases = ref<ReleaseSummary[]>([]);
const selectedReleaseId = ref('');
const releaseDetail = ref<ReleaseDetail | null>(null);
const allIcons = ref<ReleaseIconItem[]>([]);
const loading = ref(false);
const iconsLoading = ref(false);
const loadError = ref('');

const activeGroup = ref('__all__');
const search = ref('');
const specimenBg = ref<'light' | 'dark'>('light');
const previewSize = ref(32);

const multiSelect = ref(false);
const selectedIds = ref<string[]>([]);
const activeIconId = ref<string | null>(null);
const exporting = ref(false);
const downloadingZip = ref(false);
const guideOpen = ref(false);
const gridScrollEl = ref<HTMLElement | null>(null);

const previewSizeOptions: SelectOption[] = [
  { value: '24', label: '24 px', mono: true },
  { value: '32', label: '32 px', mono: true },
  { value: '40', label: '40 px', mono: true },
  { value: '48', label: '48 px', mono: true },
];

const currentRelease = computed(
  () => releases.value.find((r) => r.id === selectedReleaseId.value) ?? null,
);

const releaseOptions = computed<SelectOption[]>(() =>
  releases.value.map((rel, idx) => ({
    value: rel.id,
    label: `${formatVersionLabel(rel.version)}${idx === 0 ? ' · 最新' : ''} (${rel.iconCount})`,
    mono: true,
  })),
);

const fontConfig = computed(
  () => releaseDetail.value?.fontConfig ?? project.value?.fontConfig ?? null,
);

const groupTabs = computed(() => {
  const counts = new Map<string, number>();
  let ungrouped = 0;
  for (const icon of allIcons.value) {
    if (icon.groupName) {
      counts.set(icon.groupName, (counts.get(icon.groupName) ?? 0) + 1);
    } else {
      ungrouped += 1;
    }
  }
  const tabs: Array<{ key: string; label: string; count: number }> = [
    { key: '__all__', label: '全部图标', count: allIcons.value.length },
  ];
  for (const [name, count] of counts.entries()) {
    tabs.push({ key: name, label: name, count });
  }
  if (ungrouped > 0) {
    tabs.push({ key: '__ungrouped__', label: '未分组', count: ungrouped });
  }
  return tabs;
});

const filteredIcons = computed(() => {
  const q = search.value.trim().toLowerCase().replace(/^u\+/i, '');
  return allIcons.value.filter((icon) => {
    if (activeGroup.value === '__ungrouped__' && icon.groupName) {
      return false;
    }
    if (
      activeGroup.value !== '__all__' &&
      activeGroup.value !== '__ungrouped__' &&
      icon.groupName !== activeGroup.value
    ) {
      return false;
    }
    if (!q) {
      return true;
    }
    const unicode = icon.unicode !== null ? formatUnicode(icon.unicode).toLowerCase() : '';
    return (
      icon.slug.toLowerCase().includes(q) ||
      icon.displayName.toLowerCase().includes(q) ||
      icon.keywords.some((k) => k.toLowerCase().includes(q)) ||
      unicode.includes(q)
    );
  });
});

function resolveSvg(icon: ReleaseIconItem): string {
  if (icon.mode === 'font' && icon.monochromeSvg) {
    return icon.monochromeSvg;
  }
  return icon.originalSvg;
}

const specimenIcons = computed<SpecimenIconView[]>(() => {
  const prefix = fontConfig.value?.prefix || 'icon-';
  return filteredIcons.value.map((icon) => ({
    id: icon.id,
    slug: icon.slug,
    displayName: icon.displayName,
    svg: resolveSvg(icon),
    preserveColor: icon.mode === 'svg-only' && icon.isMulticolor,
    mode: icon.mode,
    unicodeText: icon.unicode !== null ? formatUnicode(icon.unicode) : 'SVG',
    className: `${prefix}${icon.slug}`,
    groupName: icon.groupName,
    scale: icon.transform?.scale ?? 100,
    offsetX: icon.transform?.offsetX ?? 0,
    offsetY: icon.transform?.offsetY ?? 0,
    rotate: icon.transform?.rotate ?? 0,
  }));
});

const activeIcon = computed(
  () => allIcons.value.find((i) => i.id === activeIconId.value) ?? null,
);

const activeFilteredIndex = computed(() =>
  activeIconId.value ? filteredIcons.value.findIndex((i) => i.id === activeIconId.value) : -1,
);

const canStepPrev = computed(() => activeFilteredIndex.value > 0);
const canStepNext = computed(
  () =>
    activeFilteredIndex.value >= 0 &&
    activeFilteredIndex.value < filteredIcons.value.length - 1,
);

function stepInspector(delta: -1 | 1): void {
  const nextIdx = activeFilteredIndex.value + delta;
  const target = filteredIcons.value[nextIdx];
  if (target) {
    activeIconId.value = target.id;
  }
}

const inspectorData = computed<InspectorIconData | null>(() => {
  const icon = activeIcon.value;
  if (!icon) {
    return null;
  }
  return {
    id: icon.id,
    slug: icon.slug,
    displayName: icon.displayName,
    svg: resolveSvg(icon),
    originalSvg: icon.originalSvg,
    preserveColor: icon.mode === 'svg-only' && icon.isMulticolor,
    mode: icon.mode,
    unicodeText: icon.unicode !== null ? formatUnicode(icon.unicode) : 'SVG',
    baseClass: fontConfig.value?.baseClass || 'iconfont',
    prefix: fontConfig.value?.prefix || 'icon-',
    groupName: icon.groupName,
    keywords: icon.keywords,
    scale: icon.transform?.scale ?? 100,
    offsetX: icon.transform?.offsetX ?? 0,
    offsetY: icon.transform?.offsetY ?? 0,
    rotate: icon.transform?.rotate ?? 0,
    license: icon.sourceMeta?.license ?? null,
    sourceLabel: icon.sourceMeta?.sourceName || project.value?.name || '',
  };
});

const sampleFontIcon = computed(
  () => allIcons.value.find((i) => i.mode === 'font') ?? allIcons.value[0] ?? null,
);
const sampleSvgOnlyIcon = computed(
  () => allIcons.value.find((i) => i.mode === 'svg-only') ?? null,
);

const activeInBasket = computed(() => {
  const icon = activeIcon.value;
  if (!icon || !project.value || !currentRelease.value) {
    return false;
  }
  return basket.has({
    sourceProjectId: project.value.id,
    sourceType: 'release',
    sourceReleaseId: currentRelease.value.id,
    sourceIconId: icon.id,
  });
});

const visibleIds = computed(() => filteredIcons.value.map((i) => i.id));
const selectedVisibleCount = computed(
  () => visibleIds.value.filter((id) => selectedIds.value.includes(id)).length,
);
const allVisibleSelected = computed(
  () => visibleIds.value.length > 0 && selectedVisibleCount.value === visibleIds.value.length,
);

const selectedBatchItems = computed<BatchCopySourceItem[]>(() => {
  if (!project.value || !currentRelease.value) {
    return [];
  }
  const set = new Set(selectedIds.value);
  return allIcons.value
    .filter((i) => set.has(i.id))
    .map((icon) => ({
      id: icon.id,
      slug: icon.slug,
      displayName: icon.displayName,
      svg: resolveSvg(icon),
      sourceType: 'release',
      sourceProjectId: project.value!.id,
      sourceProjectName: project.value!.name,
      sourceReleaseId: currentRelease.value!.id,
      sourceReleaseVersion: formatVersionLabel(currentRelease.value!.version),
    }));
});

async function loadProjectAndReleases(): Promise<void> {
  if (!projectId.value) {
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const [projRes, relRes] = await Promise.all([
      projectsApi.get(projectId.value),
      projectsApi.listReleases(projectId.value),
    ]);
    project.value = projRes.project;
    releases.value = relRes.releases;
    const requestedVersion = typeof route.query.version === 'string' ? route.query.version : '';
    const matchedRelease = requestedVersion
      ? relRes.releases.find((r) => r.version === requestedVersion || r.id === requestedVersion)
      : null;
    selectedReleaseId.value = matchedRelease?.id ?? relRes.releases[0]?.id ?? '';
    if (selectedReleaseId.value) {
      await loadReleaseIcons(selectedReleaseId.value);
    } else {
      releaseDetail.value = null;
      allIcons.value = [];
    }
  } catch (error) {
    loadError.value = formatErrorMessage(error, '加载项目已发布版本失败');
  } finally {
    loading.value = false;
  }
}

async function loadReleaseIcons(releaseId: string): Promise<void> {
  if (!projectId.value || !releaseId) {
    return;
  }
  iconsLoading.value = true;
  try {
    const collected: ReleaseIconItem[] = [];
    let page = 1;
    let totalPages = 1;
    let detail: ReleaseDetail | null = null;
    do {
      const res = await projectsApi.getRelease(projectId.value, releaseId, {
        page,
        pageSize: 100,
      });
      detail = res.release;
      collected.push(...res.icons);
      totalPages = Math.max(1, res.iconsTotalPages);
      page += 1;
    } while (page <= totalPages && page <= 30);

    releaseDetail.value = detail;
    allIcons.value = collected;
    selectedIds.value = [];

    const querySlug = typeof route.query.icon === 'string' ? route.query.icon : '';
    if (querySlug) {
      const found = collected.find((i) => i.slug === querySlug);
      if (found) {
        activeIconId.value = found.id;
        return;
      }
    }
    if (activeIconId.value && !collected.some((i) => i.id === activeIconId.value)) {
      activeIconId.value = null;
    }
  } catch (error) {
    loadError.value = formatErrorMessage(error, '加载版本图标失败');
  } finally {
    iconsLoading.value = false;
  }
}

watch(projectId, () => {
  activeIconId.value = null;
  activeGroup.value = '__all__';
  search.value = '';
  multiSelect.value = false;
  selectedIds.value = [];
  void loadProjectAndReleases();
});

watch(selectedReleaseId, (next, prev) => {
  if (next && next !== prev) {
    activeGroup.value = '__all__';
    void loadReleaseIcons(next);
  }
});

function toggleMultiSelect(): void {
  multiSelect.value = !multiSelect.value;
  if (!multiSelect.value) {
    selectedIds.value = [];
  } else {
    activeIconId.value = null;
  }
}

function exitMultiSelect(): void {
  multiSelect.value = false;
  selectedIds.value = [];
}

function toggleCheck(id: string): void {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((item) => item !== id);
  } else {
    selectedIds.value = [...selectedIds.value, id];
  }
}

function toggleSelectAllVisible(): void {
  selectedIds.value = toggleVisible(selectedIds.value, visibleIds.value);
}

function handleCopiedRemoveSucceeded(ids: string[]): void {
  const removeSet = new Set(ids);
  selectedIds.value = selectedIds.value.filter((id) => !removeSet.has(id));
}

function handleQuickBasket(item: SpecimenIconView): void {
  const raw = allIcons.value.find((i) => i.id === item.id);
  if (!raw || !project.value || !currentRelease.value) {
    return;
  }
  const { added } = basket.addMany([
    {
      sourceType: 'release',
      sourceProjectId: project.value.id,
      sourceProjectName: project.value.name,
      sourceReleaseId: currentRelease.value.id,
      sourceReleaseVersion: formatVersionLabel(currentRelease.value.version),
      sourceIconId: raw.id,
      slug: raw.slug,
      displayName: raw.displayName,
      svg: resolveSvg(raw),
    },
  ]);
  toast.show(
    added > 0 ? `已将「${raw.displayName || raw.slug}」加入图标篮` : '该图标已在图标篮中',
    {
      tone: 'ok',
      action: { label: '打开图标篮', onClick: () => basket.openDrawer() },
    },
  );
}

function handleAddSelectedToBasket(): void {
  if (!project.value || !currentRelease.value || selectedBatchItems.value.length === 0) {
    return;
  }
  const { added, skipped } = basket.addMany(
    selectedBatchItems.value.map((item) => ({
      sourceType: 'release',
      sourceProjectId: project.value!.id,
      sourceProjectName: project.value!.name,
      sourceReleaseId: currentRelease.value!.id,
      sourceReleaseVersion: formatVersionLabel(currentRelease.value!.version),
      sourceIconId: item.id,
      slug: item.slug,
      displayName: item.displayName,
      svg: item.svg,
    })),
  );
  toast.show(
    added > 0
      ? `已加入图标篮 ${added} 枚${skipped > 0 ? `，其余已在篮中` : ''}`
      : '所选图标均已在图标篮中',
    {
      tone: 'ok',
      action: { label: '打开图标篮', onClick: () => basket.openDrawer() },
    },
  );
}

function toggleActiveInBasket(): void {
  const icon = activeIcon.value;
  if (!icon || !project.value || !currentRelease.value) {
    return;
  }
  const key = `${project.value.id}::release::${currentRelease.value.id}::${icon.id}`;
  if (activeInBasket.value) {
    const removed = basket.removeKeys([key]);
    toast.show(`已将「${icon.displayName || icon.slug}」移出图标篮`, {
      action: {
        label: '撤销',
        onClick: () => {
          basket.restoreMany(removed);
        },
      },
    });
  } else {
    basket.addMany([
      {
        sourceType: 'release',
        sourceProjectId: project.value.id,
        sourceProjectName: project.value.name,
        sourceReleaseId: currentRelease.value.id,
        sourceReleaseVersion: formatVersionLabel(currentRelease.value.version),
        sourceIconId: icon.id,
        slug: icon.slug,
        displayName: icon.displayName,
        svg: resolveSvg(icon),
      },
    ]);
    toast.show(`已将「${icon.displayName || icon.slug}」加入图标篮`, {
      tone: 'ok',
      action: { label: '打开图标篮', onClick: () => basket.openDrawer() },
    });
  }
}

async function exportSelectedSvg(): Promise<void> {
  if (!project.value || !currentRelease.value || selectedIds.value.length === 0) {
    return;
  }
  exporting.value = true;
  try {
    const { blob, filename } = await projectsApi.exportReleaseSvgs(
      project.value.id,
      currentRelease.value.id,
      { mode: 'ids', ids: selectedIds.value },
      'adjusted',
    );
    saveBlob(blob, filename || `${project.value.slug}-${currentRelease.value.version}-svg.zip`);
    toast.show(`已导出 ${selectedIds.value.length} 枚 SVG`, 'ok');
  } catch (error) {
    toast.show(formatErrorMessage(error, '导出 SVG 失败'), 'danger');
  } finally {
    exporting.value = false;
  }
}

async function downloadReleaseZip(): Promise<void> {
  if (!project.value || !currentRelease.value) {
    return;
  }
  downloadingZip.value = true;
  try {
    const { blob, filename } = await projectsApi.downloadReleaseZip(
      project.value.id,
      currentRelease.value.id,
    );
    saveBlob(blob, filename || `${project.value.slug}-${currentRelease.value.version}.zip`);
    toast.show(`已下载 ${formatVersionLabel(currentRelease.value.version)} ZIP`, 'ok');
  } catch (error) {
    toast.show(formatErrorMessage(error, '下载 ZIP 失败'), 'danger');
  } finally {
    downloadingZip.value = false;
  }
}

async function selectInspectorIcon(icon: SpecimenIconView): Promise<void> {
  const prevTop = gridScrollEl.value?.scrollTop ?? 0;
  const wasClosed = !activeIconId.value;
  activeIconId.value = icon.id;
  if (wasClosed) {
    await nextTick();
    const cell = gridScrollEl.value?.querySelector<HTMLElement>(
      `[data-icon-slug="${icon.slug}"] .specimen-tile`,
    );
    if (cell && gridScrollEl.value) {
      cell.scrollIntoView({ block: 'nearest' });
    } else if (gridScrollEl.value) {
      gridScrollEl.value.scrollTop = prevTop;
    }
  }
}

async function closeInspector(restoreFocus = false): Promise<void> {
  const closingSlug = activeIcon.value?.slug ?? null;
  activeIconId.value = null;
  if (restoreFocus && closingSlug) {
    await nextTick();
    const cell = gridScrollEl.value?.querySelector<HTMLElement>(
      `[data-icon-slug="${closingSlug}"] .specimen-tile`,
    );
    if (cell) {
      cell.scrollIntoView({ block: 'nearest' });
      cell.focus();
    }
  }
}

function onEscapeInspector(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || !activeIconId.value) {
    return;
  }
  if (
    hasActivePopperLayer(document) ||
    hasActiveModalLayer(document) ||
    Boolean(document.querySelector('.basket-drawer')) ||
    Boolean(document.querySelector('#appearance-menu'))
  ) {
    return;
  }
  event.preventDefault();
  void closeInspector(true);
}

onMounted(() => {
  void loadProjectAndReleases();
  window.addEventListener('keydown', onEscapeInspector);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEscapeInspector);
});
</script>

<template>
  <div class="usage-shell">
    <!-- Top Project Header -->
    <header class="usage-head">
      <div class="usage-head-left">
        <button
          type="button"
          class="btn btn-flat usage-back-btn"
          aria-label="返回图标广场"
          title="返回图标广场"
          @click="router.push('/home')"
        >
          <AppIcon name="back" :size="17" />
        </button>
        <h2 class="usage-title">{{ project?.name || '图标库' }}</h2>
        <RSelect
          v-if="releases.length > 0"
          v-model="selectedReleaseId"
          :options="releaseOptions"
          mono
          class="release-select"
          aria-label="选择已发布版本"
        />
        <span v-if="project?.status === 'archived'" class="tag tag-warn">已归档 · 只读</span>
      </div>

      <div class="usage-head-right">
        <RouterLink class="btn btn-flat" :to="`/workbench/${projectId}/draft`">
          <AppIcon name="edit" :size="14" />
          <span>管理项目</span>
        </RouterLink>

        <button type="button" class="btn" :disabled="!currentRelease" @click="guideOpen = true">
          <AppIcon name="book" :size="14" />
          <span>接入指南</span>
        </button>

        <button
          type="button"
          class="btn btn-blue"
          :disabled="!currentRelease || downloadingZip"
          @click="downloadReleaseZip"
        >
          <AppIcon name="download" :size="14" />
          <span>{{ downloadingZip ? '下载中...' : '下载 ZIP' }}</span>
        </button>
      </div>
    </header>

    <!-- Workspace with Left Group Rail + Desktop CSS Subgrid Collection & Inspector -->
    <div
      class="usage-workspace"
      :class="{ 'has-inspector': Boolean(inspectorData && !multiSelect) }"
    >
      <aside class="group-rail" aria-label="图标分组">
        <h4 class="rail-title">图标分组</h4>
        <button
          v-for="tab in groupTabs"
          :key="tab.key"
          type="button"
          class="rail-item"
          :class="{ on: activeGroup === tab.key }"
          @click="activeGroup = tab.key"
        >
          <AppIcon :name="tab.key === '__all__' ? 'tiles' : 'folder'" :size="15" />
          <span class="rail-label">{{ tab.label }}</span>
          <small class="mono">{{ tab.count }}</small>
        </button>
      </aside>

      <section class="collection-col">
        <div class="collection-tools">
          <div class="search-box usage-search">
            <span class="search-box-icon"><AppIcon name="search" :size="15" /></span>
            <input
              v-model="search"
              type="search"
              class="input"
              placeholder="搜索名称、标识、Unicode"
              data-testid="usage-search-input"
            />
            <button
              v-if="search"
              type="button"
              class="search-box-clear"
              aria-label="清空搜索"
              @click="search = ''"
            >
              <AppIcon name="close" :size="13" />
            </button>
          </div>

          <span class="tools-grow"></span>

          <RSelect
            :model-value="String(previewSize)"
            :options="previewSizeOptions"
            mono
            class="size-select"
            aria-label="预览尺寸"
            @update:model-value="(val) => (previewSize = Number(val) || 32)"
          />

          <button
            type="button"
            class="btn btn-flat tool-icon-btn"
            :class="{ on: specimenBg === 'dark' }"
            :aria-pressed="specimenBg === 'dark'"
            aria-label="切换预览底色"
            title="切换预览底色"
            @click="specimenBg = specimenBg === 'dark' ? 'light' : 'dark'"
          >
            <AppIcon :name="specimenBg === 'dark' ? 'sun' : 'moon'" :size="16" />
          </button>

          <button
            type="button"
            class="btn"
            :class="{ 'btn-selected': multiSelect }"
            :aria-pressed="multiSelect"
            data-testid="usage-multiselect-btn"
            @click="toggleMultiSelect"
          >
            <AppIcon name="layers" :size="14" />
            <span>{{ multiSelect ? '退出多选' : '多选' }}</span>
          </button>

          <button
            v-if="multiSelect"
            type="button"
            class="btn"
            :disabled="!visibleIds.length"
            @click="toggleSelectAllVisible"
          >
            {{ allVisibleSelected ? '取消全选' : '全选' }}
          </button>
        </div>

        <div
          ref="gridScrollEl"
          class="usage-grid-scroll specimen-panel"
          :class="{ 'specimen-surface-dark': specimenBg === 'dark' }"
        >
          <div v-if="loadError" class="usage-state">
            <div class="form-error" role="alert">{{ loadError }}</div>
            <button type="button" class="btn btn-blue" @click="loadProjectAndReleases">重试</button>
          </div>
          <div v-else-if="loading || iconsLoading" class="usage-state">
            <span class="field-hint">正在加载已发布图标...</span>
          </div>
          <div v-else-if="releases.length === 0" class="usage-state">
            <strong>该项目尚未发布正式版本</strong>
            <p class="field-hint">请先前往项目工作台整理草稿并发布版本。</p>
            <RouterLink class="btn btn-blue" :to="`/workbench/${projectId}/draft`">
              前往项目工作台
            </RouterLink>
          </div>
          <IconSpecimenGrid
            v-else
            :icons="specimenIcons"
            :active-id="activeIconId"
            :multi-select="multiSelect"
            :selected-ids="selectedIds"
            :specimen-bg="specimenBg"
            :glyph-size="previewSize"
            :editable="false"
            empty-text="没有符合条件的图标"
            @select="selectInspectorIcon"
            @toggle-check="toggleCheck"
            @quick-basket="handleQuickBasket"
          >
            <template #empty>
              <div class="usage-empty-inner">
                <p class="field-hint">没有符合条件的图标</p>
                <button
                  v-if="search || activeGroup !== '__all__'"
                  type="button"
                  class="btn"
                  @click="search = ''; activeGroup = '__all__'"
                >
                  清除筛选
                </button>
              </div>
            </template>
          </IconSpecimenGrid>
        </div>
      </section>

      <IconInspectorPanel
        v-if="inspectorData && !multiSelect"
        :icon="inspectorData"
        :editable="false"
        :specimen-bg="specimenBg"
        :in-basket="activeInBasket"
        :can-prev="canStepPrev"
        :can-next="canStepNext"
        @close="closeInspector(true)"
        @prev="stepInspector(-1)"
        @next="stepInspector(1)"
        @update:specimen-bg="(val) => (specimenBg = val)"
        @toggle-basket="toggleActiveInBasket"
      />
    </div>

    <!-- Floating Batch Dock positioned OUTSIDE the scrolling grid container -->
    <InlineBatchCopyBar
      v-if="multiSelect && currentRelease && selectedBatchItems.length > 0"
      :source-project-id="projectId"
      :selected-items="selectedBatchItems"
      :editable-draft="false"
      :exporting="exporting"
      @clear="selectedIds = []"
      @exit="exitMultiSelect"
      @remove="toggleCheck"
      @add-to-basket="handleAddSelectedToBasket"
      @export-svg="exportSelectedSvg"
      @copied="handleCopiedRemoveSucceeded"
    />

    <InstallGuideDrawer
      v-if="project && currentRelease"
      :open="guideOpen"
      :project-name="project.name"
      :project-slug="project.slug"
      :version="currentRelease.version"
      :icon-count="allIcons.length"
      :font-count="allIcons.filter((i) => i.mode === 'font').length"
      :svg-count="allIcons.filter((i) => i.mode === 'svg-only').length"
      :font-config="fontConfig"
      :sample-font-slug="sampleFontIcon?.slug"
      :sample-svg-slug="sampleSvgOnlyIcon?.slug"
      :sample-glyph-svg="sampleFontIcon ? resolveSvg(sampleFontIcon) : undefined"
      :sample-preserve-color="
        sampleFontIcon ? sampleFontIcon.mode === 'svg-only' && sampleFontIcon.isMulticolor : false
      "
      :downloading="downloadingZip"
      @close="guideOpen = false"
      @download="downloadReleaseZip"
    />
  </div>
</template>

<style scoped>
.usage-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--bg);
}

.usage-head {
  flex-shrink: 0;
  min-height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 8px var(--edge);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.usage-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.usage-back-btn {
  width: 36px;
  height: 36px;
  min-height: 36px;
  padding: 0;
}

.usage-title {
  font-size: 18px;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--ink);
  margin: 0;
}

.release-select {
  width: 200px;
  flex-shrink: 0;
}

.usage-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.usage-workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.group-rail {
  width: clamp(194px, 15vw, 248px);
  flex-shrink: 0;
  border-right: 1px solid var(--line);
  padding: 18px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.rail-title {
  padding: 0 12px 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
}

.rail-item {
  width: 100%;
  min-height: 40px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--ink);
  text-align: left;
}

.rail-item:hover,
.rail-item.on {
  background: var(--soft);
  color: var(--accent);
}

.rail-item.on {
  font-weight: 600;
}

.rail-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail-item small {
  color: inherit;
  opacity: 0.82;
}

.collection-col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.collection-tools {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-height: 58px;
  padding: 9px var(--edge);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.usage-search {
  flex: 1;
  max-width: 390px;
  min-width: 160px;
}

.tools-grow {
  flex: 1;
}

.size-select {
  width: 96px;
  flex-shrink: 0;
}

.tool-icon-btn {
  width: var(--ctrl-h);
  padding: 0;
  border: 1px solid var(--line);
}

.tool-icon-btn.on,
.btn-selected {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.usage-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.usage-state {
  padding: 56px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.usage-empty-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

/* Desktop CSS Subgrid: aligns collection toolbar & inspector header bottom rule seamlessly */
@media (min-width: 961px) {
  .usage-workspace.has-inspector {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) clamp(334px, 28vw, 400px);
    grid-template-rows: auto minmax(0, 1fr);
  }

  .usage-workspace.has-inspector > .group-rail {
    grid-row: 1 / -1;
  }

  .usage-workspace.has-inspector > .collection-col,
  .usage-workspace.has-inspector > :deep(.inspector-panel) {
    grid-row: 1 / -1;
    display: grid;
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
    width: auto;
  }
}

@media (max-width: 1140px) {
  .group-rail {
    width: 158px;
    padding: 14px 6px;
  }
}

@media (max-width: 960px) {
  .usage-workspace {
    flex-direction: column;
    position: relative;
  }

  .group-rail {
    width: 100%;
    flex-direction: row;
    align-items: center;
    overflow-x: auto;
    overflow-y: hidden;
    border-right: 0;
    border-bottom: 1px solid var(--line);
    padding: 6px var(--edge);
    gap: 6px;
  }

  .rail-title {
    display: none;
  }

  .rail-item {
    width: auto;
    flex: none;
    white-space: nowrap;
  }

  .usage-workspace.has-inspector > .group-rail,
  .usage-workspace.has-inspector > .collection-col {
    display: none;
  }
}

@media (max-width: 760px) {
  .usage-back-btn,
  .tool-icon-btn {
    width: var(--ctrl-h);
    height: var(--ctrl-h);
    min-height: var(--ctrl-h);
  }

  .collection-tools {
    padding: 7px var(--edge);
  }

  .usage-search {
    flex: 1 1 100%;
    max-width: none;
  }

  .tools-grow {
    display: none;
  }
}
</style>
