<script setup lang="ts">
import type {
  GroupItem,
  IconItem,
  IconSelection,
  ProjectSummary,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RSlider from '../components/base/RSlider.vue';
import RTag from '../components/base/RTag.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import AddIconDrawer from '../components/workbench/AddIconDrawer.vue';
import BatchAddKeywordsModal from '../components/workbench/BatchAddKeywordsModal.vue';
import BatchBar from '../components/workbench/BatchBar.vue';
import BatchDeleteModal from '../components/workbench/BatchDeleteModal.vue';
import BatchDownloadModal from '../components/workbench/BatchDownloadModal.vue';
import BatchMonochromeModal from '../components/workbench/BatchMonochromeModal.vue';
import BatchMoveGroupModal from '../components/workbench/BatchMoveGroupModal.vue';
import IconDrawer from '../components/workbench/IconDrawer.vue';
import OpticalMagnifier, {
  type MagnifierTarget,
} from '../components/workbench/OpticalMagnifier.vue';
import PublishWizardModal from '../components/workbench/PublishWizardModal.vue';
import WorkbenchSettingsPanel from '../components/workbench/WorkbenchSettingsPanel.vue';
import WorkbenchVersionsPanel from '../components/workbench/WorkbenchVersionsPanel.vue';
import { useAuthStore } from '../stores/auth';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { toFriendlyErrorMessage } from '../utils/error-messages';
import { formatUnicode, formatVersionLabel } from '../utils/format';
import { getIconPreview } from '../utils/preview';
import { canManageProjectArchive } from '../utils/project-admin';

type WorkbenchTab = 'draft' | 'versions' | 'settings';
type CellBg = 'white' | 'checker' | 'paper';

const auth = useAuthStore();
const projectsStore = useProjectsStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();

const projectId = computed(() => String(route.params.projectId ?? ''));
const activeTab = computed<WorkbenchTab>(() => {
  if (route.name === 'workbench-versions') {
    return 'versions';
  }
  if (route.name === 'workbench-settings') {
    return 'settings';
  }
  return 'draft';
});

const project = ref<ProjectSummary | null>(null);
const groups = ref<GroupItem[]>([]);
const ungroupedCount = ref(0);
const icons = ref<IconItem[]>([]);
const totalIcons = ref(0);
const releases = ref<ReleaseSummary[]>([]);
const loading = ref(false);
const iconsLoading = ref(false);
const loadError = ref('');

const switcherOpen = ref(false);
const switcherRoot = ref<HTMLElement | null>(null);

const activeGroupId = ref<string>('__all__');
const search = ref('');
const previewSize = ref(28);
const colorMode = ref<'ink' | 'accent' | 'muted'>('ink');
const cellBg = ref<CellBg>('white');
const hoveredIcon = ref<IconItem | null>(null);

// Drawers & Modals
const addDrawerOpen = ref(false);
const drawerIconId = ref<string | null>(null);
const publishOpen = ref(false);
const unarchiving = ref(false);

// Group CRUD
const groupModalOpen = ref(false);
const groupModalMode = ref<'create' | 'rename'>('create');
const groupNameInput = ref('');
const groupModalError = ref('');
const groupBusy = ref(false);
const deleteGroupOpen = ref(false);

// Multi-select & Batch
const multiSelect = ref(false);
const selectedIds = ref<string[]>([]);
const batchMoveOpen = ref(false);
const batchMonoOpen = ref(false);
const batchKeywordsOpen = ref(false);
const batchDeleteOpen = ref(false);
const batchDownloadOpen = ref(false);

const editable = computed(() => project.value?.status === 'active');
const canArchive = computed(
  () => Boolean(project.value) && canManageProjectArchive(project.value!, auth.user),
);

const activeCustomGroup = computed(() =>
  groups.value.find((group) => group.id === activeGroupId.value) ?? null,
);

const selectedSet = computed(() => new Set(selectedIds.value));

const selectionPayload = computed<IconSelection>(() => ({
  mode: 'ids',
  ids: selectedIds.value,
}));

const colorCycle: Array<{ key: 'ink' | 'accent' | 'muted'; label: string; value: string }> = [
  { key: 'ink', label: '墨色', value: 'var(--ink)' },
  { key: 'accent', label: '主色', value: 'var(--accent)' },
  { key: 'muted', label: '次灰', value: 'var(--ink-2)' },
];

const currentColor = computed(
  () => colorCycle.find((item) => item.key === colorMode.value) ?? colorCycle[0]!,
);

const magnifierTarget = computed<MagnifierTarget | null>(() => {
  const icon = hoveredIcon.value ?? icons.value[0] ?? null;
  if (!icon) {
    return null;
  }
  const preview = getIconPreview(icon);
  const prefix = project.value?.fontConfig.prefix ?? 'icon-';
  return {
    name: icon.displayName || icon.slug,
    code: icon.mode === 'font' ? `.${prefix}${icon.slug}` : `svg/${icon.slug}.svg`,
    meta:
      icon.mode === 'font'
        ? `${formatUnicode(icon.unicode)} · ${icon.sourceMeta.sourceName || '团队自有'}`
        : `仅 SVG · ${icon.sourceMeta.sourceName || '团队自有'}`,
    svg: preview.svg,
    preserveColor: preview.preserveColor,
  };
});

const draftStatusBadge = computed<{ label: string; variant: 'default' | 'blue' | 'mint' | 'amber' }>(() => {
  const p = project.value;
  if (!p) {
    return { label: '', variant: 'default' };
  }
  if (p.status === 'archived') {
    return { label: '已归档 · 只读', variant: 'amber' };
  }
  if (p.releaseCount === 0) {
    return { label: '草稿未发布', variant: 'default' };
  }
  if (p.draftStatus === 'changed') {
    return { label: '有未发布变更', variant: 'blue' };
  }
  return { label: '与最新一致', variant: 'mint' };
});

function switchTab(tab: WorkbenchTab): void {
  void router.push(`/workbench/${projectId.value}/${tab}`);
}

function switchProject(targetId: string): void {
  switcherOpen.value = false;
  if (targetId === projectId.value) {
    return;
  }
  void router.push(`/workbench/${targetId}/${activeTab.value}`);
}

async function fetchIconsList(): Promise<void> {
  if (!projectId.value) {
    return;
  }
  iconsLoading.value = true;
  try {
    const collected: IconItem[] = [];
    let page = 1;
    let totalPages = 1;
    let total = 0;
    const groupParam =
      activeGroupId.value === '__all__' ? undefined : activeGroupId.value;
    do {
      const res = await projectsApi.listIcons(projectId.value, {
        q: search.value.trim() || undefined,
        groupId: groupParam,
        page,
        pageSize: 100,
      });
      collected.push(...res.icons);
      total = res.total;
      totalPages = Math.max(1, res.totalPages);
      page += 1;
    } while (page <= totalPages && page <= 30);

    icons.value = collected;
    totalIcons.value = total;
    hoveredIcon.value = collected[0] ?? null;
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载草稿图标失败')
        : '加载草稿图标失败',
      'danger',
    );
  } finally {
    iconsLoading.value = false;
  }
}

async function loadAll(): Promise<void> {
  if (!projectId.value) {
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const [projRes, groupsRes, relRes] = await Promise.all([
      projectsApi.get(projectId.value),
      projectsApi.listGroups(projectId.value),
      projectsApi.listReleases(projectId.value),
    ]);
    project.value = projRes.project;
    groups.value = groupsRes.groups;
    ungroupedCount.value = groupsRes.ungroupedCount;
    releases.value = relRes.releases;
    await fetchIconsList();
    if (projectsStore.projects.length === 0) {
      void projectsStore.fetchProjects('');
    }
  } catch (error) {
    loadError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载工作台失败')
        : '加载工作台失败';
  } finally {
    loading.value = false;
  }
}

async function refreshDraftAndMeta(): Promise<void> {
  if (!projectId.value) {
    return;
  }
  const [projRes, groupsRes] = await Promise.all([
    projectsApi.get(projectId.value),
    projectsApi.listGroups(projectId.value),
  ]);
  project.value = projRes.project;
  groups.value = groupsRes.groups;
  ungroupedCount.value = groupsRes.ungroupedCount;
  await fetchIconsList();
}

async function handleUnarchive(): Promise<void> {
  if (!project.value) {
    return;
  }
  unarchiving.value = true;
  try {
    const res = await projectsApi.unarchiveProject(project.value.id);
    project.value = res.project;
    toast.show('已解除项目归档');
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '解除归档失败')
        : '解除归档失败',
      'danger',
    );
  } finally {
    unarchiving.value = false;
  }
}

function openCreateGroup(): void {
  groupModalMode.value = 'create';
  groupNameInput.value = '';
  groupModalError.value = '';
  groupModalOpen.value = true;
}

function openRenameGroup(): void {
  if (!activeCustomGroup.value) {
    return;
  }
  groupModalMode.value = 'rename';
  groupNameInput.value = activeCustomGroup.value.name;
  groupModalError.value = '';
  groupModalOpen.value = true;
}

async function submitGroupModal(): Promise<void> {
  const name = groupNameInput.value.trim();
  if (!name) {
    groupModalError.value = '请填写分组名称';
    return;
  }
  groupBusy.value = true;
  groupModalError.value = '';
  try {
    if (groupModalMode.value === 'create') {
      const res = await projectsApi.createGroup(projectId.value, { name });
      toast.show(`已新建分组「${res.group.name}」`);
      groupModalOpen.value = false;
      await refreshDraftAndMeta();
      activeGroupId.value = res.group.id;
    } else if (activeCustomGroup.value) {
      await projectsApi.renameGroup(projectId.value, activeCustomGroup.value.id, { name });
      toast.show(`已重命名分组为「${name}」`);
      groupModalOpen.value = false;
      await refreshDraftAndMeta();
    }
  } catch (error) {
    groupModalError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '保存分组失败')
        : '保存分组失败';
  } finally {
    groupBusy.value = false;
  }
}

async function confirmDeleteGroup(): Promise<void> {
  if (!activeCustomGroup.value) {
    return;
  }
  groupBusy.value = true;
  try {
    await projectsApi.deleteGroup(projectId.value, activeCustomGroup.value.id);
    toast.show('已删除分组，组内图标已移至未分组');
    deleteGroupOpen.value = false;
    activeGroupId.value = '__all__';
    await refreshDraftAndMeta();
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '删除分组失败')
        : '删除分组失败',
      'danger',
    );
  } finally {
    groupBusy.value = false;
  }
}

function cycleColor(): void {
  const idx = colorCycle.findIndex((item) => item.key === colorMode.value);
  colorMode.value = colorCycle[(idx + 1) % colorCycle.length]!.key;
}

function toggleSelect(iconId: string): void {
  if (!multiSelect.value) {
    return;
  }
  if (selectedSet.value.has(iconId)) {
    selectedIds.value = selectedIds.value.filter((id) => id !== iconId);
  } else {
    selectedIds.value = [...selectedIds.value, iconId];
  }
}

function selectAllCurrent(): void {
  const next = new Set(selectedIds.value);
  for (const icon of icons.value) {
    next.add(icon.id);
  }
  selectedIds.value = Array.from(next);
}

function invertCurrent(): void {
  const next = new Set(selectedIds.value);
  for (const icon of icons.value) {
    if (next.has(icon.id)) {
      next.delete(icon.id);
    } else {
      next.add(icon.id);
    }
  }
  selectedIds.value = Array.from(next);
}

function exitMultiSelect(): void {
  multiSelect.value = false;
  selectedIds.value = [];
}

async function copyIconClass(icon: IconItem): Promise<void> {
  const cfg = project.value?.fontConfig;
  const text =
    icon.mode === 'font' && cfg
      ? `<i class="${cfg.baseClass} ${cfg.prefix}${icon.slug}"></i>`
      : `svg/${icon.slug}.svg`;
  try {
    await navigator.clipboard.writeText(text);
    toast.show(icon.mode === 'font' ? '已复制 Class' : '已复制 SVG 路径');
  } catch {
    toast.show('复制失败', 'danger');
  }
}

function onIconUpdated(updated: IconItem): void {
  const idx = icons.value.findIndex((item) => item.id === updated.id);
  if (idx !== -1) {
    icons.value[idx] = updated;
  }
  void refreshDraftAndMeta();
}

function onIconDeleted(deletedId: string): void {
  icons.value = icons.value.filter((item) => item.id !== deletedId);
  selectedIds.value = selectedIds.value.filter((id) => id !== deletedId);
  void refreshDraftAndMeta();
}

async function onBatchDone(): Promise<void> {
  batchMoveOpen.value = false;
  batchMonoOpen.value = false;
  batchKeywordsOpen.value = false;
  batchDeleteOpen.value = false;
  selectedIds.value = [];
  await refreshDraftAndMeta();
}

async function onPublished(): Promise<void> {
  publishOpen.value = false;
  await loadAll();
  switchTab('versions');
}

function closeSwitcherOutside(event: PointerEvent): void {
  if (!switcherOpen.value) {
    return;
  }
  const target = event.target as Node | null;
  if (target && switcherRoot.value && !switcherRoot.value.contains(target)) {
    switcherOpen.value = false;
  }
}

function closeSwitcherOnEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && switcherOpen.value) {
    switcherOpen.value = false;
  }
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(search, () => {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  searchTimer = setTimeout(() => {
    void fetchIconsList();
  }, 220);
});

watch(activeGroupId, () => {
  void fetchIconsList();
});

watch(projectId, () => {
  activeGroupId.value = '__all__';
  search.value = '';
  exitMultiSelect();
  drawerIconId.value = null;
  void loadAll();
});

onMounted(() => {
  void loadAll();
  window.addEventListener('pointerdown', closeSwitcherOutside);
  window.addEventListener('keydown', closeSwitcherOnEscape);
});

onBeforeUnmount(() => {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  window.removeEventListener('pointerdown', closeSwitcherOutside);
  window.removeEventListener('keydown', closeSwitcherOnEscape);
});
</script>

<template>
  <div class="workbench-page">
    <div v-if="loading" class="state-box">
      <span class="mono" style="color: var(--ink-3)">加载工作台中…</span>
    </div>

    <div v-else-if="loadError" class="state-box">
      <p class="form-error">{{ loadError }}</p>
      <div style="display: flex; gap: 8px">
        <RButton @click="router.push('/projects')">返回项目管理</RButton>
        <RButton variant="primary" @click="loadAll">重试</RButton>
      </div>
    </div>

    <template v-else-if="project">
      <!-- Archived Read-only Banner -->
      <div v-if="project.status === 'archived'" class="archived-banner">
        <span>该项目已归档，当前处于只读保护状态，无法添加、编辑图标或发布新版本。</span>
        <RButton
          v-if="canArchive"
          size="sm"
          variant="primary"
          :disabled="unarchiving"
          @click="handleUnarchive"
        >
          {{ unarchiving ? '解除中…' : '解除归档' }}
        </RButton>
      </div>

      <!-- Compact Project Head + 420px Optical Magnifier -->
      <section class="wb-head">
        <div class="head-left">
          <div ref="switcherRoot" class="breadcrumb">
            <RouterLink to="/projects" class="crumb-link">项目管理</RouterLink>
            <span class="crumb-sep">/</span>
            <button
              type="button"
              class="switcher-trigger"
              @click="switcherOpen = !switcherOpen"
            >
              <span>{{ project.name }}</span>
              <span style="font-size: 10px; color: var(--ink-3)">▾</span>
            </button>

            <div v-if="switcherOpen" class="popover switcher-pop" role="menu">
              <div class="pop-head">快速切换项目</div>
              <button
                v-for="item in projectsStore.projects"
                :key="item.id"
                type="button"
                class="pop-item"
                :class="{ active: item.id === project.id }"
                @click="switchProject(item.id)"
              >
                <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
                  {{ item.name }}
                </span>
                <span class="mono" style="font-size: 10px; color: var(--ink-3)">
                  {{ item.iconCount }}
                </span>
              </button>
            </div>
          </div>

          <div class="head-title-row">
            <h1 class="wb-title">{{ project.name }}</h1>
            <RTag>{{ project.slug }}</RTag>
            <RTag :variant="draftStatusBadge.variant">{{ draftStatusBadge.label }}</RTag>
          </div>

          <div class="head-actions">
            <RButton
              variant="ink"
              :disabled="!editable"
              @click="addDrawerOpen = true"
            >
              + 添加图标（本地 / 粘贴 / 外部库）
            </RButton>
            <RButton
              variant="primary"
              :disabled="!editable || project.iconCount === 0"
              @click="publishOpen = true"
            >
              发布新版本{{ project.latestReleaseVersion ? ` (当前 ${formatVersionLabel(project.latestReleaseVersion)})` : '' }}
            </RButton>
            <RButton
              v-if="project.releaseCount > 0"
              size="sm"
              @click="router.push(`/use/${project.id}`)"
            >
              查看首页消费页 ↗
            </RButton>
          </div>
        </div>

        <div class="head-right">
          <OpticalMagnifier :target="magnifierTarget" />
        </div>
      </section>

      <!-- Subview Navigation Bar -->
      <div class="wb-bar">
        <div class="wb-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'draft'"
            class="wb-tab"
            :class="{ active: activeTab === 'draft' }"
            @click="switchTab('draft')"
          >
            图标草稿 <span class="mono">({{ project.iconCount }})</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'versions'"
            class="wb-tab"
            :class="{ active: activeTab === 'versions' }"
            @click="switchTab('versions')"
          >
            版本管理 <span class="mono">({{ releases.length }})</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'settings'"
            class="wb-tab"
            :class="{ active: activeTab === 'settings' }"
            @click="switchTab('settings')"
          >
            项目设置
          </button>
        </div>

        <div class="wb-meta mono">
          前缀 {{ project.fontConfig.prefix }} · 创建者 {{ project.creatorName || '成员' }}
        </div>
      </div>

      <!-- VIEW A: Draft Icons -->
      <template v-if="activeTab === 'draft'">
        <div class="ruler">
          <div class="group-bar">
            <div class="group-tabs" role="tablist" aria-label="分组筛选">
              <button
                type="button"
                role="tab"
                :aria-selected="activeGroupId === '__all__'"
                class="g-tab"
                :class="{ active: activeGroupId === '__all__' }"
                @click="activeGroupId = '__all__'"
              >
                全部 <span class="mono g-count">{{ project.iconCount }}</span>
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="activeGroupId === 'ungrouped'"
                class="g-tab"
                :class="{ active: activeGroupId === 'ungrouped' }"
                @click="activeGroupId = 'ungrouped'"
              >
                未分组 <span class="mono g-count">{{ ungroupedCount }}</span>
              </button>
              <button
                v-for="group in groups"
                :key="group.id"
                type="button"
                role="tab"
                :aria-selected="activeGroupId === group.id"
                class="g-tab"
                :class="{ active: activeGroupId === group.id }"
                @click="activeGroupId = group.id"
              >
                {{ group.name }} <span class="mono g-count">{{ group.iconCount }}</span>
              </button>
            </div>

            <RButton v-if="editable" size="sm" @click="openCreateGroup">+ 分组</RButton>
            <template v-if="editable && activeCustomGroup">
              <RButton size="sm" @click="openRenameGroup">重命名</RButton>
              <RButton size="sm" variant="danger" @click="deleteGroupOpen = true">删除分组</RButton>
            </template>
          </div>

          <div class="ruler-tools">
            <input
              v-model="search"
              type="search"
              class="input ruler-search"
              placeholder="搜索标识、名称、关键词、Unicode…"
            />

            <div class="size-control" title="预览字号">
              <RSlider
                v-model="previewSize"
                :min="20"
                :max="48"
                :step="2"
                unit="px"
                show-readout
                width="72px"
                aria-label="预览字号"
              />
            </div>

            <button class="btn btn-sm" type="button" @click="cycleColor">
              <span class="swatch-dot" :style="{ background: currentColor.value }"></span>
              <span>{{ currentColor.label }}</span>
            </button>

            <div class="seg-filter">
              <button
                type="button"
                class="seg-btn seg-xs"
                :class="{ active: cellBg === 'white' }"
                @click="cellBg = 'white'"
              >
                纯白
              </button>
              <button
                type="button"
                class="seg-btn seg-xs"
                :class="{ active: cellBg === 'checker' }"
                @click="cellBg = 'checker'"
              >
                透明格
              </button>
              <button
                type="button"
                class="seg-btn seg-xs"
                :class="{ active: cellBg === 'paper' }"
                @click="cellBg = 'paper'"
              >
                柔纸底
              </button>
            </div>

            <RButton
              size="sm"
              :variant="multiSelect ? 'primary' : 'default'"
              @click="multiSelect ? exitMultiSelect() : (multiSelect = true)"
            >
              {{ multiSelect ? '退出多选' : '多选管理' }}
            </RButton>
          </div>
        </div>

        <div v-if="iconsLoading" class="state-box">
          <span class="mono" style="color: var(--ink-3)">加载中…</span>
        </div>

        <div v-else-if="icons.length === 0" class="state-box empty-card">
          <p style="color: var(--ink-2)">
            {{
              search || activeGroupId !== '__all__'
                ? '当前筛选条件下没有图标。'
                : '当前草稿还没有图标，点击「+ 添加图标」上传本地 SVG、粘贴源码或从外部图标库引入。'
            }}
          </p>
          <RButton v-if="editable && !search && activeGroupId === '__all__'" variant="primary" @click="addDrawerOpen = true">
            + 添加图标
          </RButton>
          <RButton v-else @click="search = ''; activeGroupId = '__all__'">清空筛选</RButton>
        </div>

        <section v-else class="matrix" :class="[`bg-${cellBg}`, { 'is-multi': multiSelect }]">
          <article
            v-for="icon in icons"
            :key="icon.id"
            class="glyph-cell"
            :class="{ selected: selectedSet.has(icon.id) }"
            @mouseenter="hoveredIcon = icon"
            @click="multiSelect ? toggleSelect(icon.id) : (drawerIconId = icon.id)"
          >
            <span class="cell-top">
              <span class="mono">
                {{ icon.mode === 'font' ? formatUnicode(icon.unicode) : 'SVG' }}
              </span>
              <span
                v-if="multiSelect"
                class="check-box"
                :class="{ checked: selectedSet.has(icon.id) }"
              >
                {{ selectedSet.has(icon.id) ? '✓' : '' }}
              </span>
              <span v-else class="cell-badge">
                {{ icon.isMulticolor && icon.mode === 'svg-only' ? '多色' : '' }}
              </span>
            </span>

            <div
              class="cell-stage"
              :style="{
                width: `${previewSize}px`,
                height: `${previewSize}px`,
                color: currentColor.value,
              }"
            >
              <SvgGlyph
                :svg="getIconPreview(icon).svg"
                :preserve-color="getIconPreview(icon).preserveColor"
              />
            </div>

            <div class="cell-foot">
              <div class="cell-name">{{ icon.displayName || icon.slug }}</div>
              <div class="cell-slug mono">{{ icon.slug }}</div>
            </div>

            <div v-if="!multiSelect" class="cell-hover-actions" @click.stop>
              <button type="button" class="hover-btn" @click="copyIconClass(icon)">复制</button>
              <button type="button" class="hover-btn" @click="drawerIconId = icon.id">编辑</button>
            </div>
          </article>
        </section>

        <!-- Bottom Batch Bar: immediately visible at 0 selected -->
        <BatchBar
          v-if="multiSelect"
          :selected-count="selectedIds.length"
          :total-count="totalIcons"
          :editable="editable"
          @select-all="selectAllCurrent"
          @invert="invertCurrent"
          @clear="selectedIds = []"
          @download="batchDownloadOpen = true"
          @move="batchMoveOpen = true"
          @monochrome="batchMonoOpen = true"
          @keywords="batchKeywordsOpen = true"
          @delete="batchDeleteOpen = true"
          @exit="exitMultiSelect"
        />
      </template>

      <!-- VIEW B: Versions Master-Detail -->
      <WorkbenchVersionsPanel
        v-else-if="activeTab === 'versions'"
        :project="project"
        :releases="releases"
        @publish="publishOpen = true"
      />

      <!-- VIEW C: Project Settings -->
      <WorkbenchSettingsPanel
        v-else
        :project="project"
        @updated="project = $event"
      />

      <!-- Drawers & Modals -->
      <AddIconDrawer
        :open="addDrawerOpen"
        :project-id="project.id"
        :groups="groups"
        :default-group-id="activeCustomGroup?.id ?? null"
        @close="addDrawerOpen = false"
        @imported="refreshDraftAndMeta"
      />

      <IconDrawer
        :open="Boolean(drawerIconId)"
        :project-id="project.id"
        :icon-id="drawerIconId"
        :project="project"
        :groups="groups"
        @close="drawerIconId = null"
        @updated="onIconUpdated"
        @deleted="onIconDeleted"
      />

      <PublishWizardModal
        :open="publishOpen"
        :project-id="project.id"
        :project="project"
        @close="publishOpen = false"
        @published="onPublished"
      />

      <!-- Group Create / Rename Modal -->
      <RModal
        :open="groupModalOpen"
        :title="groupModalMode === 'create' ? '新建分组' : '重命名分组'"
        size="sm"
        @close="groupModalOpen = false"
      >
        <div v-if="groupModalError" class="form-error">{{ groupModalError }}</div>
        <RInput
          v-model="groupNameInput"
          label="分组名称"
          placeholder="例如：导航、操作、状态"
        />
        <template #footer>
          <RButton @click="groupModalOpen = false">取消</RButton>
          <RButton variant="primary" :disabled="groupBusy" @click="submitGroupModal">
            {{ groupBusy ? '保存中…' : '确认' }}
          </RButton>
        </template>
      </RModal>

      <!-- Group Delete Modal -->
      <RModal
        :open="deleteGroupOpen"
        title="删除分组"
        size="sm"
        @close="deleteGroupOpen = false"
      >
        <p style="color: var(--ink-2); line-height: 1.6">
          确定删除分组「<strong>{{ activeCustomGroup?.name }}</strong>」？组内图标不会被删除，将自动移至「未分组」。
        </p>
        <template #footer>
          <RButton @click="deleteGroupOpen = false">取消</RButton>
          <RButton variant="danger" :disabled="groupBusy" @click="confirmDeleteGroup">
            {{ groupBusy ? '删除中…' : '确认删除' }}
          </RButton>
        </template>
      </RModal>

      <!-- Batch Modals -->
      <BatchMoveGroupModal
        :open="batchMoveOpen"
        :project-id="project.id"
        :groups="groups"
        :selection="selectionPayload"
        :selected-count="selectedIds.length"
        @close="batchMoveOpen = false"
        @applied="onBatchDone"
      />
      <BatchMonochromeModal
        :open="batchMonoOpen"
        :project-id="project.id"
        :selection="selectionPayload"
        :selected-count="selectedIds.length"
        @close="batchMonoOpen = false"
        @applied="onBatchDone"
      />
      <BatchAddKeywordsModal
        :open="batchKeywordsOpen"
        :project-id="project.id"
        :selection="selectionPayload"
        :selected-count="selectedIds.length"
        @close="batchKeywordsOpen = false"
        @applied="onBatchDone"
      />
      <BatchDeleteModal
        :open="batchDeleteOpen"
        :project-id="project.id"
        :selection="selectionPayload"
        :selected-count="selectedIds.length"
        @close="batchDeleteOpen = false"
        @applied="onBatchDone"
      />
      <BatchDownloadModal
        :open="batchDownloadOpen"
        :project-id="project.id"
        :project-slug="project.slug"
        :selection="selectionPayload"
        :selected-count="selectedIds.length"
        @close="batchDownloadOpen = false"
      />
    </template>
  </div>
</template>

<style scoped>
.workbench-page {
  min-height: calc(100vh - 58px);
  display: flex;
  flex-direction: column;
  padding-bottom: 84px;
}

.archived-banner {
  background: var(--amber-soft);
  border-left: 4px solid var(--amber);
  border-bottom: 1px solid var(--line);
  padding: 10px 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12.5px;
  color: var(--ink);
}

.wb-head {
  display: grid;
  grid-template-columns: 1fr 420px;
  gap: 20px;
  padding: 18px 28px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.head-left {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
  min-width: 0;
}

.breadcrumb {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3);
  align-self: flex-start;
}

.crumb-link {
  color: var(--ink-2);
}

.crumb-link:hover {
  color: var(--accent);
}

.switcher-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink);
  font-weight: 600;
}

.switcher-trigger:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.switcher-pop {
  left: 0;
  right: auto;
  width: 240px;
  max-height: 300px;
  overflow-y: auto;
}

.head-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.wb-title {
  font-size: 25px;
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* Subview Tab Bar */
.wb-bar {
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--line);
  padding: 0 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.wb-tabs {
  display: flex;
  gap: 24px;
}

.wb-tab {
  padding: 12px 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-2);
  position: relative;
  white-space: nowrap;
}

.wb-tab:hover {
  color: var(--ink);
}

.wb-tab.active {
  color: var(--ink);
  font-weight: 700;
}

.wb-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2.5px;
  background: var(--accent);
}

.wb-meta {
  font-size: 11px;
  color: var(--ink-3);
}

/* Sticky Ruler */
.ruler {
  position: sticky;
  top: 58px;
  z-index: 30;
  background: var(--bg);
  border-bottom: 1px solid var(--line);
  padding: 10px 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.group-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.group-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.g-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  font-size: 12px;
  color: var(--ink-2);
  border: 1px solid transparent;
  white-space: nowrap;
}

.g-tab:hover {
  background: var(--bg-subtle);
  color: var(--ink);
}

.g-tab.active {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: rgba(var(--accent-rgb), 0.35);
  font-weight: 600;
}

.g-count {
  font-size: 10.5px;
  color: var(--ink-3);
}

.ruler-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ruler-search {
  width: 210px;
  min-height: 30px;
  padding: 4px 9px;
}

.size-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.size-val {
  font-size: 11px;
  color: var(--ink-3);
  min-width: 30px;
}

.size-control input[type='range'] {
  width: 66px;
  accent-color: var(--accent);
}

.swatch-dot {
  width: 10px;
  height: 10px;
  border: 1px solid var(--line-strong);
  display: inline-block;
}

.seg-xs {
  padding: 4px 8px;
  font-size: 11px;
}

/* Matrix */
.matrix {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  border-left: 1px solid var(--line);
}

.glyph-cell {
  position: relative;
  height: 152px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  cursor: pointer;
  background: var(--bg);
  transition: all 0.12s var(--ease);
}

.matrix.bg-paper .glyph-cell {
  background: var(--paper-tint);
}

.matrix.bg-checker .glyph-cell {
  background-image:
    linear-gradient(45deg, var(--bg-well) 25%, transparent 25%),
    linear-gradient(-45deg, var(--bg-well) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--bg-well) 75%),
    linear-gradient(-45deg, transparent 75%, var(--bg-well) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.glyph-cell.selected {
  background: var(--accent-soft) !important;
  box-shadow: inset 0 0 0 2px var(--accent);
}

.glyph-cell:hover {
  background: var(--accent) !important;
  color: #ffffff;
}

.matrix.is-multi .glyph-cell:hover {
  background: var(--accent-soft) !important;
  color: var(--ink);
}

.cell-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  color: var(--ink-3);
}

.glyph-cell:hover .cell-top,
.glyph-cell:hover .cell-slug {
  color: rgba(255, 255, 255, 0.8);
}

.matrix.is-multi .glyph-cell:hover .cell-top,
.matrix.is-multi .glyph-cell:hover .cell-slug {
  color: var(--ink-3);
}

.check-box {
  width: 16px;
  height: 16px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  display: grid;
  place-items: center;
  font-size: 11px;
  color: #ffffff;
}

.check-box.checked {
  background: var(--accent);
  border-color: var(--accent);
}

.cell-stage {
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.glyph-cell:hover .cell-stage {
  color: #ffffff !important;
}

.matrix.is-multi .glyph-cell:hover .cell-stage {
  color: inherit !important;
}

.cell-foot {
  width: 100%;
  text-align: center;
  min-width: 0;
}

.cell-name {
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-slug {
  font-size: 10px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-hover-actions {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 1px solid rgba(255, 255, 255, 0.25);
  background: var(--accent-hover);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s;
}

.glyph-cell:hover .cell-hover-actions {
  opacity: 1;
  pointer-events: auto;
}

.glyph-cell:hover .cell-foot {
  opacity: 0;
}

.hover-btn {
  padding: 7px 6px;
  font-size: 11px;
  font-weight: 600;
  color: #ffffff;
  border-right: 1px solid rgba(255, 255, 255, 0.2);
}

.hover-btn:last-child {
  border-right: none;
}

.hover-btn:hover {
  background: rgba(255, 255, 255, 0.15);
}

.state-box {
  padding: 56px 28px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.empty-card {
  max-width: 520px;
  margin: 40px auto;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

@media (max-width: 1080px) {
  .wb-head {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 720px) {
  .wb-head,
  .wb-bar,
  .ruler {
    padding-left: 16px;
    padding-right: 16px;
  }

  .wb-meta {
    display: none;
  }

  .ruler-search {
    width: 100%;
  }
}
</style>
