<script setup lang="ts">
import type {
  ProjectSummary,
  ReleaseDetail,
  ReleaseIconItem,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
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
const previewSize = ref(28);

const multiSelect = ref(false);
const selectedIds = ref<string[]>([]);
const activeIconId = ref<string | null>(null);
const exporting = ref(false);
const downloadingZip = ref(false);
const guideOpen = ref(false);

const currentRelease = computed(
  () => releases.value.find((r) => r.id === selectedReleaseId.value) ?? null,
);

const releaseOptions = computed<SelectOption[]>(() =>
  releases.value.map((rel, idx) => ({
    value: rel.id,
    label: `${formatVersionLabel(rel.version)}${idx === 0 ? ' (最新)' : ''} · ${rel.iconCount} 图标`,
    mono: true,
  })),
);

const fontConfig = computed(
  () => releaseDetail.value?.fontConfig ?? project.value?.fontConfig ?? null,
);
const baseClass = computed(() => fontConfig.value?.baseClass ?? 'iconfont');
const prefix = computed(() => fontConfig.value?.prefix ?? 'icon-');

const groupTabs = computed(() => {
  const counts = new Map<string, number>();
  for (const icon of allIcons.value) {
    const label = icon.groupName?.trim() || '未分组';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const list: Array<{ key: string; label: string; count: number }> = [
    { key: '__all__', label: '全部', count: allIcons.value.length },
  ];
  for (const [label, count] of counts.entries()) {
    list.push({ key: label, label, count });
  }
  return list;
});

const filteredIcons = computed(() => {
  const q = search.value.trim().toLowerCase();
  return allIcons.value.filter((icon) => {
    const groupLabel = icon.groupName?.trim() || '未分组';
    if (activeGroup.value !== '__all__' && groupLabel !== activeGroup.value) {
      return false;
    }
    if (!q) {
      return true;
    }
    const unicodeText = formatUnicode(icon.unicode).toLowerCase();
    return (
      icon.slug.toLowerCase().includes(q) ||
      icon.displayName.toLowerCase().includes(q) ||
      unicodeText.includes(q) ||
      icon.keywords.some((kw) => kw.toLowerCase().includes(q))
    );
  });
});

function resolveSvg(icon: ReleaseIconItem): { svg: string; preserveColor: boolean } {
  const useMono = Boolean(icon.monochromeSvg) && icon.mode === 'font';
  return {
    svg: useMono ? icon.monochromeSvg! : icon.originalSvg,
    preserveColor: icon.isMulticolor && !useMono,
  };
}

const specimenItems = computed<SpecimenIconView[]>(() =>
  filteredIcons.value.map((icon) => {
    const { svg, preserveColor } = resolveSvg(icon);
    return {
      id: icon.id,
      slug: icon.slug,
      displayName: icon.displayName,
      svg,
      preserveColor,
      unicodeText: formatUnicode(icon.unicode),
      className: `${prefix.value}${icon.slug}`,
      mode: icon.mode,
      scale: icon.transform.scale,
      offsetX: icon.transform.offsetX,
      offsetY: icon.transform.offsetY,
      badgeText: icon.mode === 'svg-only' ? 'SVG' : undefined,
    };
  }),
);

const activeIcon = computed<ReleaseIconItem | null>(
  () => allIcons.value.find((i) => i.id === activeIconId.value) ?? null,
);

const inspectorData = computed<InspectorIconData | null>(() => {
  const icon = activeIcon.value;
  if (!icon) {
    return null;
  }
  const { svg, preserveColor } = resolveSvg(icon);
  return {
    id: icon.id,
    slug: icon.slug,
    displayName: icon.displayName,
    svg,
    originalSvg: icon.originalSvg,
    preserveColor,
    mode: icon.mode,
    unicodeText: formatUnicode(icon.unicode),
    baseClass: baseClass.value,
    prefix: prefix.value,
    groupName: icon.groupName,
    keywords: icon.keywords,
    scale: icon.transform.scale,
    offsetX: icon.transform.offsetX,
    offsetY: icon.transform.offsetY,
    license: icon.sourceMeta?.license ?? null,
    sourceLabel: icon.sourceMeta?.sourceName || icon.sourceMeta?.kind || '本地图标',
  };
});

const activeInBasket = computed(() => {
  if (!activeIcon.value || !project.value) {
    return false;
  }
  return basket.has({
    sourceProjectId: project.value.id,
    sourceType: 'release',
    sourceReleaseId: selectedReleaseId.value,
    sourceIconId: activeIcon.value.id,
  });
});

const visibleIds = computed(() => filteredIcons.value.map((i) => i.id));
const selectedVisibleCount = computed(
  () => visibleIds.value.filter((id) => selectedIds.value.includes(id)).length,
);

const selectedBatchItems = computed<BatchCopySourceItem[]>(() => {
  const set = new Set(selectedIds.value);
  return allIcons.value
    .filter((icon) => set.has(icon.id))
    .map((icon) => ({
      id: icon.id,
      slug: icon.slug,
      displayName: icon.displayName,
      sourceType: 'release',
      sourceProjectId: projectId.value,
      sourceReleaseId: selectedReleaseId.value,
    }));
});

async function loadReleaseIcons(relId: string): Promise<void> {
  if (!relId) {
    return;
  }
  iconsLoading.value = true;
  try {
    const detail = await projectsApi.getRelease(projectId.value, relId);
    releaseDetail.value = detail.release;
    allIcons.value = detail.icons;
    selectedIds.value = [];

    const querySlug = typeof route.query.icon === 'string' ? route.query.icon : '';
    if (querySlug) {
      const target = detail.icons.find((i) => i.slug === querySlug);
      if (target) {
        activeIconId.value = target.id;
      }
    } else if (activeIconId.value && !detail.icons.some((i) => i.id === activeIconId.value)) {
      activeIconId.value = null;
    }
  } catch (error) {
    toast.show(formatErrorMessage(error, '加载版本图标失败'), 'danger');
  } finally {
    iconsLoading.value = false;
  }
}

async function loadAll(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const [projRes, relRes] = await Promise.all([
      projectsApi.get(projectId.value),
      projectsApi.listReleases(projectId.value),
    ]);
    project.value = projRes.project;
    releases.value = relRes.releases;
    const queryRel = typeof route.query.release === 'string' ? route.query.release : '';
    const picked =
      relRes.releases.find((r) => r.id === queryRel || r.version === queryRel) ??
      relRes.releases[0] ??
      null;
    if (picked) {
      selectedReleaseId.value = picked.id;
      await loadReleaseIcons(picked.id);
    } else {
      selectedReleaseId.value = '';
      releaseDetail.value = null;
      allIcons.value = [];
    }
  } catch (error) {
    loadError.value = formatErrorMessage(error, '加载已发布图标库失败');
  } finally {
    loading.value = false;
  }
}

watch(projectId, () => {
  activeIconId.value = null;
  activeGroup.value = '__all__';
  search.value = '';
  multiSelect.value = false;
  selectedIds.value = [];
  void loadAll();
});

watch(selectedReleaseId, (next, prev) => {
  if (next && prev && next !== prev) {
    void loadReleaseIcons(next);
  }
});

function toggleCheck(id: string): void {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((item) => item !== id);
  } else {
    selectedIds.value = [...selectedIds.value, id];
  }
}

function toggleSelectAllVisible(): void {
  if (visibleIds.value.length === 0) {
    return;
  }
  if (selectedVisibleCount.value === visibleIds.value.length) {
    const visibleSet = new Set(visibleIds.value);
    selectedIds.value = selectedIds.value.filter((id) => !visibleSet.has(id));
  } else {
    selectedIds.value = Array.from(new Set([...selectedIds.value, ...visibleIds.value]));
  }
}

function toggleActiveBasket(): void {
  const icon = activeIcon.value;
  if (!icon || !project.value) {
    return;
  }
  const { svg } = resolveSvg(icon);
  const key = [project.value.id, 'release', selectedReleaseId.value || 'draft', icon.id].join('::');
  if (activeInBasket.value) {
    basket.removeKeys([key]);
    toast.show('已从图标篮移出');
  } else {
    basket.addMany([
      {
        sourceType: 'release',
        sourceProjectId: project.value.id,
        sourceProjectName: project.value.name,
        sourceReleaseId: selectedReleaseId.value,
        sourceReleaseVersion: currentRelease.value
          ? formatVersionLabel(currentRelease.value.version)
          : null,
        sourceIconId: icon.id,
        slug: icon.slug,
        displayName: icon.displayName,
        svg,
      },
    ]);
    toast.show(`已将「${icon.displayName}」加入图标篮`);
  }
}

function addSelectedToBasket(): void {
  if (!project.value || selectedIds.value.length === 0) {
    return;
  }
  const set = new Set(selectedIds.value);
  const picked = allIcons.value.filter((i) => set.has(i.id));
  const { added, skipped } = basket.addMany(
    picked.map((icon) => ({
      sourceType: 'release',
      sourceProjectId: project.value!.id,
      sourceProjectName: project.value!.name,
      sourceReleaseId: selectedReleaseId.value,
      sourceReleaseVersion: currentRelease.value
        ? formatVersionLabel(currentRelease.value.version)
        : null,
      sourceIconId: icon.id,
      slug: icon.slug,
      displayName: icon.displayName,
      svg: resolveSvg(icon).svg,
    })),
  );
  toast.show(
    skipped > 0
      ? `已加入图标篮 ${added} 项（${skipped} 项已在篮中自动去重）`
      : `已将 ${added} 个图标加入图标篮`,
  );
}

async function exportSelectedSvg(): Promise<void> {
  if (!selectedReleaseId.value || selectedIds.value.length === 0) {
    return;
  }
  exporting.value = true;
  try {
    const { blob, filename } = await projectsApi.exportReleaseSvgs(
      projectId.value,
      selectedReleaseId.value,
      { mode: 'ids', ids: selectedIds.value },
      'adjusted',
    );
    saveBlob(blob, filename || `${project.value?.slug ?? 'icons'}-svg.zip`);
    toast.show(`已导出 ${selectedIds.value.length} 个 SVG`);
  } catch (error) {
    toast.show(formatErrorMessage(error, '导出 SVG 失败'), 'danger');
  } finally {
    exporting.value = false;
  }
}

async function downloadZip(): Promise<void> {
  if (!selectedReleaseId.value) {
    return;
  }
  downloadingZip.value = true;
  try {
    const { blob, filename } = await projectsApi.downloadReleaseZip(
      projectId.value,
      selectedReleaseId.value,
    );
    saveBlob(
      blob,
      filename || `${project.value?.slug ?? 'icons'}-${currentRelease.value?.version ?? 'latest'}.zip`,
    );
    toast.show('版本 ZIP 下载已开始');
  } catch (error) {
    toast.show(formatErrorMessage(error, '下载版本包失败'), 'danger');
  } finally {
    downloadingZip.value = false;
  }
}

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <div class="usage-shell">
    <!-- Top bar -->
    <header class="usage-header">
      <div class="usage-head-left">
        <button type="button" class="btn btn-sm" @click="router.push('/home')">
          <AppIcon name="back" :size="14" />
          <span>首页</span>
        </button>
        <div class="usage-title-col">
          <h1>{{ project?.name || '图标库' }}</h1>
          <span class="mono usage-slug">{{ project?.slug }}</span>
        </div>
        <span v-if="project?.status === 'archived'" class="tag tag-warn">已归档</span>
      </div>

      <div class="usage-head-right">
        <RSelect
          v-if="releases.length > 0"
          v-model="selectedReleaseId"
          :options="releaseOptions"
          mono
          class="release-select"
          aria-label="选择已发布版本"
        />

        <button
          type="button"
          class="btn"
          :disabled="!currentRelease"
          @click="guideOpen = true"
        >
          <AppIcon name="book" :size="14" />
          <span>接入指南</span>
        </button>

        <button
          type="button"
          class="btn btn-blue"
          :disabled="!currentRelease || downloadingZip"
          @click="downloadZip"
        >
          <AppIcon name="download" :size="14" />
          <span>{{ downloadingZip ? '下载中...' : '下载 ZIP' }}</span>
        </button>

        <RouterLink v-if="project" class="btn" :to="`/workbench/${project.id}/draft`">
          <AppIcon name="edit" :size="14" />
          <span>进入工作台</span>
        </RouterLink>
      </div>
    </header>

    <div v-if="loadError" class="usage-empty">
      <div class="form-error" role="alert">{{ loadError }}</div>
      <button type="button" class="btn btn-blue" @click="loadAll">重试</button>
    </div>

    <div v-else-if="loading" class="usage-empty">
      <span class="field-hint">正在加载已发布图标库...</span>
    </div>

    <div v-else-if="!currentRelease" class="usage-empty">
      <strong>该项目尚未发布版本</strong>
      <p class="field-hint">前往项目工作台发布首个版本后，即可在此查阅图标与下载离线产物。</p>
      <RouterLink v-if="project" class="btn btn-blue" :to="`/workbench/${project.id}/draft`">
        前往项目工作台
      </RouterLink>
    </div>

    <!-- Main workspace: left scrolling specimen wall + right non-modal inspector -->
    <div v-else class="usage-body">
      <div class="usage-main-col">
        <div class="usage-toolbar">
          <div class="usage-group-tabs">
            <button
              v-for="tab in groupTabs"
              :key="tab.key"
              type="button"
              class="subtab"
              :class="{ active: activeGroup === tab.key }"
              @click="activeGroup = tab.key"
            >
              {{ tab.label }} ({{ tab.count }})
            </button>
          </div>

          <div class="usage-tools-right">
            <div class="search-box usage-search">
              <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
              <input
                v-model="search"
                type="text"
                class="input"
                placeholder="筛选图标名称、slug、关键词或码点..."
              />
              <button
                v-if="search"
                type="button"
                class="search-box-clear"
                aria-label="清空"
                @click="search = ''"
              >
                <AppIcon name="close" :size="12" />
              </button>
            </div>

            <div class="seg-filter" role="group" aria-label="标本预览底色">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: specimenBg === 'light' }"
                @click="specimenBg = 'light'"
              >
                浅底
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: specimenBg === 'dark' }"
                @click="specimenBg = 'dark'"
              >
                深底
              </button>
            </div>

            <button
              type="button"
              class="btn"
              :class="{ 'btn-ink': multiSelect }"
              @click="
                multiSelect = !multiSelect;
                if (!multiSelect) selectedIds = [];
              "
            >
              <AppIcon name="layers" :size="14" />
              <span>{{ multiSelect ? '退出多选' : '多选 / 复制' }}</span>
            </button>
          </div>
        </div>

        <div class="usage-grid-scroll">
          <div v-if="iconsLoading" class="usage-empty">
            <span class="field-hint">正在加载图标...</span>
          </div>
          <div v-else-if="specimenItems.length === 0" class="usage-empty">
            <strong>未找到匹配的图标</strong>
            <button type="button" class="btn" @click="search = ''; activeGroup = '__all__'">
              重置筛选
            </button>
          </div>
          <IconSpecimenGrid
            v-else
            :icons="specimenItems"
            :active-id="activeIconId"
            :multi-select="multiSelect"
            :selected-ids="selectedIds"
            :specimen-bg="specimenBg"
            :preview-size="previewSize"
            @select="(id) => (activeIconId = id)"
            @toggle-check="toggleCheck"
          />
        </div>

        <InlineBatchCopyBar
          v-if="multiSelect"
          :source-project-id="projectId"
          :visible-count="visibleIds.length"
          :selected-visible-count="selectedVisibleCount"
          :selected-items="selectedBatchItems"
          :exporting="exporting"
          @toggle-select-all="toggleSelectAllVisible"
          @exit-multi-select="
            multiSelect = false;
            selectedIds = [];
          "
          @add-to-basket="addSelectedToBasket"
          @export-svg="exportSelectedSvg"
        />
      </div>

      <IconInspectorPanel
        v-if="inspectorData && !multiSelect"
        :icon="inspectorData"
        :specimen-bg="specimenBg"
        :in-basket="activeInBasket"
        @update:specimen-bg="(val) => (specimenBg = val)"
        @close="activeIconId = null"
        @toggle-basket="toggleActiveBasket"
      />
    </div>

    <InstallGuideDrawer
      v-if="project && currentRelease"
      :open="guideOpen"
      :project-name="project.name"
      :project-slug="project.slug"
      :version="formatVersionLabel(currentRelease.version)"
      :icon-count="currentRelease.iconCount"
      :font-count="allIcons.filter((i) => i.mode === 'font').length"
      :svg-count="allIcons.filter((i) => i.mode === 'svg-only').length"
      :font-config="fontConfig"
      :downloading="downloadingZip"
      @close="guideOpen = false"
      @download="downloadZip"
    />
  </div>
</template>

<style scoped>
.usage-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.usage-header {
  flex-shrink: 0;
  padding: 12px 24px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.usage-head-left,
.usage-head-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.usage-title-col {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.usage-title-col h1 {
  font-size: 17px;
  font-weight: 700;
}

.usage-slug {
  font-size: 11.5px;
  color: var(--ink-3);
}

.release-select {
  width: 220px;
}

.usage-body {
  flex: 1;
  min-height: 0;
  display: flex;
}

.usage-main-col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.usage-toolbar {
  flex-shrink: 0;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  background: var(--bg);
}

.usage-group-tabs {
  display: flex;
  align-items: center;
  gap: 18px;
  overflow-x: auto;
  scrollbar-width: none;
}

.usage-tools-right {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  flex-wrap: wrap;
}

.usage-search {
  width: 250px;
}

.usage-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 24px 36px;
}

.usage-empty {
  flex: 1;
  padding: 56px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
}

@media (max-width: 960px) {
  .usage-body {
    flex-direction: column;
  }

  .usage-header,
  .usage-toolbar,
  .usage-grid-scroll {
    padding-left: 16px;
    padding-right: 16px;
  }
}
</style>
