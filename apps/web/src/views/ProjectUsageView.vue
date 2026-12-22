<script setup lang="ts">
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
const previewSize = ref(34);

const multiSelect = ref(false);
const selectedIds = ref<string[]>([]);
const activeIconId = ref<string | null>(null);
const exporting = ref(false);
const downloadingZip = ref(false);
const guideOpen = ref(false);
const gridScrollEl = ref<HTMLElement | null>(null);

const currentRelease = computed(
  () => releases.value.find((r) => r.id === selectedReleaseId.value) ?? null,
);

const releaseOptions = computed<SelectOption[]>(() =>
  releases.value.map((rel, idx) => ({
    value: rel.id,
    label: `${formatVersionLabel(rel.version)}${idx === 0 ? ' (最新)' : ''} · ${rel.iconCount} 枚`,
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
    { key: '__all__', label: '全部', count: allIcons.value.length },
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
  const q = search.value.trim().toLowerCase();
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

// trimScope: narrow filter intersects selectedIds with visible items
watch(filteredIcons, (visible) => {
  if (!multiSelect.value || selectedIds.value.length === 0) {
    return;
  }
  const visibleSet = new Set(visible.map((i) => i.id));
  const next = selectedIds.value.filter((id) => visibleSet.has(id));
  if (next.length !== selectedIds.value.length) {
    selectedIds.value = next;
  }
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
const someVisibleSelected = computed(
  () => selectedVisibleCount.value > 0 && !allVisibleSelected.value,
);

const selectedBatchItems = computed<BatchCopySourceItem[]>(() => {
  if (!project.value || !currentRelease.value) {
    return [];
  }
  const set = new Set(selectedIds.value);
  return filteredIcons.value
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

function toggleCheck(id: string): void {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((item) => item !== id);
  } else {
    selectedIds.value = [...selectedIds.value, id];
  }
}

function toggleSelectAllVisible(): void {
  if (allVisibleSelected.value) {
    const visibleSet = new Set(visibleIds.value);
    selectedIds.value = selectedIds.value.filter((id) => !visibleSet.has(id));
  } else {
    const merged = new Set([...selectedIds.value, ...visibleIds.value]);
    selectedIds.value = Array.from(merged);
  }
}

function handleCopiedRemoveSucceeded(ids: string[]): void {
  const removeSet = new Set(ids);
  selectedIds.value = selectedIds.value.filter((id) => !removeSet.has(id));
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
  if (added > 0) {
    toast.show(`已加入图标篮 ${added} 个图标${skipped > 0 ? `（跳过重复 ${skipped} 个）` : ''}`);
  } else {
    toast.show('所选图标均已在图标篮中');
  }
}

function toggleActiveInBasket(): void {
  const icon = activeIcon.value;
  if (!icon || !project.value || !currentRelease.value) {
    return;
  }
  const key = `${project.value.id}::release::${currentRelease.value.id}::${icon.id}`;
  if (activeInBasket.value) {
    basket.removeKeys([key]);
    toast.show(`已将 ${icon.displayName} 移出图标篮`);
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
    toast.show(`已将 ${icon.displayName} 加入图标篮`);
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
    toast.show(`已导出 ${selectedIds.value.length} 个 SVG`);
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
    toast.show(`已下载 ${formatVersionLabel(currentRelease.value.version)} ZIP`);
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
    const cell = gridScrollEl.value?.querySelector<HTMLElement>(`[data-icon-slug="${icon.slug}"]`);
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
    const cell = gridScrollEl.value?.querySelector<HTMLElement>(`[data-icon-slug="${closingSlug}"]`);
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
    Boolean(document.querySelector('.drawer-mask')) ||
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
    <!-- Top Project Header (spec order: Left = 首页 / Name [Release] [Archived], Right = 管理此项目 -> 使用与安装指南 -> 下载版本 ZIP) -->
    <header class="usage-head">
      <div class="usage-head-left">
        <button type="button" class="btn btn-flat usage-crumb-link" @click="router.push('/home')">
          首页
        </button>
        <span class="crumb-sep" aria-hidden="true">/</span>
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
          管理此项目
        </RouterLink>

        <button
          type="button"
          class="btn"
          :disabled="!currentRelease"
          @click="guideOpen = true"
        >
          <AppIcon name="book" :size="14" />
          <span>使用与安装指南</span>
        </button>

        <button
          type="button"
          class="btn btn-blue"
          :disabled="!currentRelease || downloadingZip"
          @click="downloadReleaseZip"
        >
          <AppIcon name="download" :size="14" />
          <span>{{ downloadingZip ? '下载中...' : '下载版本 ZIP' }}</span>
        </button>
      </div>
    </header>

    <!-- Toolbar -->
    <div class="usage-toolbar">
      <div class="usage-tools-left">
        <div class="search-box usage-search">
          <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
          <input
            v-model="search"
            type="text"
            class="input"
            placeholder="搜索图标"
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

        <span class="mono usage-count">共 {{ filteredIcons.length }} 枚</span>

        <div v-if="groupTabs.length > 1" class="usage-group-tabs" role="tablist" aria-label="分组筛选">
          <button
            v-for="tab in groupTabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="activeGroup === tab.key"
            class="subtab"
            :class="{ active: activeGroup === tab.key }"
            @click="activeGroup = tab.key"
          >
            {{ tab.label }} ({{ tab.count }})
          </button>
        </div>
      </div>

      <div class="usage-tools-right">
        <div class="seg-filter" role="group" aria-label="样张底色">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: specimenBg === 'light' }"
            :aria-pressed="specimenBg === 'light'"
            @click="specimenBg = 'light'"
          >
            <span class="surface-swatch swatch-light" aria-hidden="true"></span>
            <span>浅底</span>
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: specimenBg === 'dark' }"
            :aria-pressed="specimenBg === 'dark'"
            @click="specimenBg = 'dark'"
          >
            <span class="surface-swatch swatch-dark" aria-hidden="true"></span>
            <span>深底</span>
          </button>
        </div>

        <button
          type="button"
          class="btn"
          :class="{ 'btn-selected': multiSelect }"
          :aria-pressed="multiSelect"
          data-testid="usage-multiselect-btn"
          @click="toggleMultiSelect"
        >
          <span>{{ multiSelect ? '退出多选' : '多选' }}</span>
        </button>
      </div>
    </div>

    <!-- Main Split: Edge-to-Edge Continuous Grid + Non-modal Right Inspector -->
    <div class="usage-split">
      <div class="usage-main-col">
        <div ref="gridScrollEl" class="usage-grid-scroll specimen-panel" :class="{ 'specimen-surface-dark': specimenBg === 'dark' }">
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
            empty-text="当前筛选条件下没有匹配的已发布图标"
            @select="selectInspectorIcon"
            @toggle-check="toggleCheck"
          />
        </div>

        <InlineBatchCopyBar
          v-if="multiSelect && currentRelease"
          :source-project-id="projectId"
          :selected-items="selectedBatchItems"
          :visible-count="filteredIcons.length"
          :selected-visible-count="selectedVisibleCount"
          :all-visible-selected="allVisibleSelected"
          :some-visible-selected="someVisibleSelected"
          :editable-draft="false"
          :exporting="exporting"
          @toggle-select-all="toggleSelectAllVisible"
          @exit-multi-select="toggleMultiSelect"
          @add-to-basket="handleAddSelectedToBasket"
          @export-svg="exportSelectedSvg"
          @copied="handleCopiedRemoveSucceeded"
        />
      </div>

      <IconInspectorPanel
        v-if="inspectorData && !multiSelect"
        :icon="inspectorData"
        :editable="false"
        :specimen-bg="specimenBg"
        :in-basket="activeInBasket"
        @close="closeInspector(true)"
        @update:specimen-bg="(val) => (specimenBg = val)"
        @toggle-basket="toggleActiveInBasket"
      />
    </div>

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
      :sample-preserve-color="sampleFontIcon ? sampleFontIcon.mode === 'svg-only' && sampleFontIcon.isMulticolor : false"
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 10px var(--pad);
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

.usage-crumb-link {
  padding: 0 6px;
}

.crumb-sep {
  color: var(--ink-3);
}

.usage-title {
  font-size: 21px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink);
  margin: 0;
}

.release-select {
  width: 210px;
}

.usage-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.usage-toolbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px var(--pad);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.usage-tools-left {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  flex-wrap: wrap;
  flex: 1;
}

.usage-search {
  width: min(320px, 100%);
}

.usage-count {
  font-size: 12.5px;
  color: var(--ink-2);
  white-space: nowrap;
}

.usage-group-tabs {
  display: flex;
  align-items: center;
  gap: 14px;
  overflow-x: auto;
}

.usage-group-tabs .subtab {
  height: 36px;
}

.usage-tools-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.surface-swatch {
  width: 12px;
  height: 12px;
  border: 1px solid var(--line-strong);
  display: inline-block;
  flex-shrink: 0;
}

.swatch-light {
  background: #ffffff;
}

.swatch-dark {
  background: #19212f;
}

.btn-selected {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}

.usage-split {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.usage-main-col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.usage-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0;
}

.usage-state {
  padding: 56px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

@media (max-width: 800px) {
  .usage-split {
    flex-direction: column;
  }
}

@media (max-height: 540px), (max-width: 600px) and (max-height: 720px) {
  .usage-shell,
  .usage-split,
  .usage-main-col,
  .usage-grid-scroll {
    height: auto;
    overflow: visible;
  }
}
</style>
