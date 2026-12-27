<script setup lang="ts">
import type {
  GroupItem,
  IconItem,
  IconSourceItem,
  ProjectSummary,
  ReleaseSummary,
  SlugHistoryInfo,
} from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { aiApi } from '../api/ai';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
import {
  hasActiveModalLayer,
  hasActivePopperLayer,
  shouldCloseOverlayOnEscape,
} from '../components/base/escape-guard';
import NearPopover from '../components/base/NearPopover.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import AiIconEditor from '../components/workbench/AiIconEditor.vue';
import AiPanelToggles from '../components/workbench/AiPanelToggles.vue';
import AiWorkspace from '../components/workbench/AiWorkspace.vue';
import BatchAddKeywordsModal from '../components/workbench/BatchAddKeywordsModal.vue';
import BatchMonochromeModal from '../components/workbench/BatchMonochromeModal.vue';
import BatchMoveGroupModal from '../components/workbench/BatchMoveGroupModal.vue';
import CrossProjectImportModal from '../components/workbench/CrossProjectImportModal.vue';
import CustomLibraryModal from '../components/workbench/CustomLibraryModal.vue';
import ExternalLibraryModal from '../components/workbench/ExternalLibraryModal.vue';
import IconInspectorPanel, {
  type InspectorDraftPatch,
  type InspectorIconData,
} from '../components/workbench/IconInspectorPanel.vue';
import IconSpecimenGrid, {
  type SpecimenIconView,
} from '../components/workbench/IconSpecimenGrid.vue';
import ImportSvgModal from '../components/workbench/ImportSvgModal.vue';
import InlineBatchCopyBar, {
  type BatchCopySourceItem,
} from '../components/workbench/InlineBatchCopyBar.vue';
import {
  addIconMenuItems,
  type AddIconModalKind,
} from '../components/workbench/import-modals-state';
import PublishWizardModal from '../components/workbench/PublishWizardModal.vue';
import { toggleVisible } from '../components/workbench/selection';
import WorkbenchSettingsPanel from '../components/workbench/WorkbenchSettingsPanel.vue';
import WorkbenchVersionsPanel from '../components/workbench/WorkbenchVersionsPanel.vue';
import { useSlidingTabBar } from '../composables/useSlidingTabBar';
import { useAuthStore } from '../stores/auth';
import { useBasketStore } from '../stores/basket';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatUnicode, formatVersionLabel } from '../utils/format';
import { getIconPreview } from '../utils/preview';
import { canManageProjectArchive } from '../utils/project-admin';
import { registerUnsavedGuard } from '../utils/unsaved-guard';

type WorkbenchTab = 'draft' | 'versions' | 'settings';
// 退出 AI 创作后，焦点回到进入时用的入口。
type AiOpener = 'toolbar-ai' | 'add-menu' | 'inspector-ai';

interface SavedDraftContext {
  activeGroupId: string;
  search: string;
  specimenBg: 'light' | 'dark';
  previewSize: number;
  activeIconId: string | null;
  multiSelect: boolean;
  selectedIds: string[];
  scrollTop: number;
  opener: AiOpener;
}

const auth = useAuthStore();
const basket = useBasketStore();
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
const releases = ref<ReleaseSummary[]>([]);
const loading = ref(false);
const iconsLoading = ref(false);
const loadError = ref('');
const aiEnabled = ref(false);

// Header switcher & 4-item Add Icon menu
const switcherOpen = ref(false);
const switcherAnchor = ref<HTMLElement | null>(null);
const addMenuOpen = ref(false);
const addMenuAnchor = ref<HTMLElement | null>(null);
const aiCreateBtnRef = ref<HTMLButtonElement | null>(null);

// Single-layer import modals (4 entries + single-icon SVG replace)
const activeAddModal = ref<AddIconModalKind | null>(null);
const replaceSvgTarget = ref<IconItem | null>(null);
const externalInitialSourceId = ref<string | null>(null);

// Draft toolbar & state
const activeGroupId = ref<string>('__all__');
const search = ref('');
const draftSearchInputRef = ref<HTMLInputElement | null>(null);
const previewSize = ref<number>(32);
const previewSizeOptions: SelectOption[] = [24, 32, 40, 48].map((n) => ({
  value: String(n),
  label: `${n} px`,
}));
const specimenBg = ref<'light' | 'dark'>('light');
const draftGridScrollRef = ref<HTMLElement | null>(null);
const lastFocusedCellId = ref<string | null>(null);

// Independent Full-Page AI Creation Studio
const aiStudioOpen = ref(false);
const aiStudioTargetIcon = ref<IconItem | null>(null);
// 选中已有图标时打开编辑器，否则进入对话创作。
const aiEditorRef = ref<InstanceType<typeof AiIconEditor> | null>(null);
const aiWorkspaceRef = ref<InstanceType<typeof AiWorkspace> | null>(null);
const aiStudio = computed(() => aiWorkspaceRef.value ?? aiEditorRef.value);
const savedDraftContext = ref<SavedDraftContext | null>(null);

// Inspector + 4-state save guard
const activeIconId = ref<string | null>(null);
const inspectorRef = ref<InstanceType<typeof IconInspectorPanel> | null>(null);
const settingsRef = ref<InstanceType<typeof WorkbenchSettingsPanel> | null>(null);
const inspectorDirty = ref(false);
const settingsDirty = ref(false);
const saveState = ref<'saved' | 'dirty' | 'saving' | 'error'>('saved');
const saveError = ref('');
const slugSaveError = ref('');
const slugHistoryReuse = ref<SlugHistoryInfo | null>(null);

const otherIconSlugs = computed(() =>
  icons.value.filter((item) => item.id !== activeIconId.value).map((item) => item.slug),
);

function clearInspectorSlugFeedback(): void {
  slugSaveError.value = '';
  slugHistoryReuse.value = null;
}

// Subtabs sliding indicator
const totalReleaseCount = computed(() =>
  Math.max(releases.value.length, project.value?.releaseCount ?? 0),
);
const wbTabsRef = ref<HTMLElement | null>(null);
const activeTabKey = computed(
  () =>
    `${activeTab.value}:${icons.value.length}:${totalReleaseCount.value}:${settingsDirty.value ? 1 : 0}:${aiStudioOpen.value ? 1 : 0}`,
);
const { indicatorStyle: wbTabsIndicatorStyle } = useSlidingTabBar(wbTabsRef, activeTabKey);

// 3-branch unsaved leave guard
const unsavedGuardOpen = ref(false);
const pendingAction = ref<(() => void) | null>(null);
const guardBusy = ref(false);
const guardError = ref('');
const bypassRouteGuard = ref(false);

// Single delete & Batch operations
const specimenGridRef = ref<InstanceType<typeof IconSpecimenGrid> | null>(null);
const moveOpen = ref(false);
const keywordsModalOpen = ref(false);
const monochromeModalOpen = ref(false);
const batchBarRef = ref<InstanceType<typeof InlineBatchCopyBar> | null>(null);
const deletingIconId = ref<string | null>(null);
const deleteError = ref('');

const multiSelect = ref(false);
const selectedIds = ref<string[]>([]);
const exportingSvg = ref(false);
const batchDeleting = ref(false);
const batchDeleteError = ref('');

// Group CRUD
const groupModalOpen = ref(false);
const groupModalMode = ref<'create' | 'rename'>('create');
const groupNameInput = ref('');
const groupModalError = ref('');
const groupBusy = ref(false);
const deleteGroupOpen = ref(false);
const deleteGroupBusy = ref(false);
const deleteGroupError = ref('');

// Publish & Unarchive
const publishOpen = ref(false);
const unarchiving = ref(false);

const editable = computed(() => project.value?.status === 'active');
const canArchive = computed(
  () => Boolean(project.value) && canManageProjectArchive(project.value!, auth.user),
);

const activeCustomGroup = computed<GroupItem | null>(() => {
  if (activeGroupId.value === '__all__' || activeGroupId.value === '__ungrouped__') {
    return null;
  }
  return groups.value.find((g) => g.id === activeGroupId.value) ?? null;
});

const defaultModalGroupId = computed(() =>
  activeGroupId.value !== '__all__' && activeGroupId.value !== '__ungrouped__'
    ? activeGroupId.value
    : '',
);

const aiHasUnsaved = computed(
  () => aiStudioOpen.value && Boolean(aiStudio.value?.dirty),
);

const anyUnsaved = computed(
  () =>
    (activeTab.value === 'draft' && (inspectorDirty.value || aiHasUnsaved.value)) ||
    (activeTab.value === 'settings' && settingsDirty.value),
);

const canSaveFromGuard = computed(
  () =>
    (activeTab.value === 'draft' && inspectorDirty.value && !aiStudioOpen.value) ||
    (activeTab.value === 'settings' && settingsDirty.value),
);

const filteredIcons = computed(() => {
  const q = search.value.trim().toLowerCase().replace(/^u\+/i, '');
  return icons.value.filter((icon) => {
    if (activeGroupId.value === '__ungrouped__' && icon.groupId !== null) {
      return false;
    }
    if (
      activeGroupId.value !== '__all__' &&
      activeGroupId.value !== '__ungrouped__' &&
      icon.groupId !== activeGroupId.value
    ) {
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

const prefix = computed(() => project.value?.fontConfig.prefix ?? 'icon-');
const baseClass = computed(() => project.value?.fontConfig.baseClass ?? 'iconfont');

const specimenItems = computed<SpecimenIconView[]>(() =>
  filteredIcons.value.map((icon) => {
    const preview = getIconPreview(icon);
    return {
      id: icon.id,
      slug: icon.slug,
      displayName: icon.displayName,
      svg: preview.svg,
      preserveColor: preview.preserveColor,
      unicodeText: icon.mode === 'svg-only' ? 'SVG' : formatUnicode(icon.unicode),
      className: `${prefix.value}${icon.slug}`,
      mode: icon.mode,
      fromAi: icon.sourceMeta?.kind === 'ai',
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      rotate: 0,
    };
  }),
);

const activeIcon = computed<IconItem | null>(
  () => icons.value.find((i) => i.id === activeIconId.value) ?? null,
);

const activeFilteredIndex = computed(() =>
  activeIconId.value
    ? filteredIcons.value.findIndex((i) => i.id === activeIconId.value)
    : -1,
);
const canStepPrev = computed(() => activeFilteredIndex.value > 0);
const canStepNext = computed(
  () =>
    activeFilteredIndex.value >= 0 &&
    activeFilteredIndex.value < filteredIcons.value.length - 1,
);

const groupNameById = computed(() => new Map(groups.value.map((g) => [g.id, g.name])));

const inspectorData = computed<InspectorIconData | null>(() => {
  const icon = activeIcon.value;
  if (!icon) {
    return null;
  }
  const baseSvg =
    icon.mode === 'font' && icon.isMulticolor && icon.monochromeSvg
      ? icon.monochromeSvg
      : icon.originalSvg;
  const rot = icon.transform.rotate;
  const normalizedRotate: 0 | 90 | 180 | 270 =
    rot === 90 || rot === 180 || rot === 270 ? rot : 0;
  return {
    id: icon.id,
    slug: icon.slug,
    displayName: icon.displayName,
    svg: baseSvg,
    originalSvg: icon.originalSvg,
    preserveColor: icon.mode === 'svg-only' && icon.isMulticolor,
    mode: icon.mode,
    unicodeText: icon.mode === 'svg-only' ? 'SVG' : formatUnicode(icon.unicode),
    baseClass: baseClass.value,
    prefix: prefix.value,
    groupId: icon.groupId,
    groupName: icon.groupId ? groupNameById.value.get(icon.groupId) ?? '未分组' : '未分组',
    keywords: icon.keywords,
    scale: icon.transform.scale,
    offsetX: icon.transform.offsetX,
    offsetY: icon.transform.offsetY,
    rotate: normalizedRotate,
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
    sourceType: 'draft',
    sourceReleaseId: null,
    sourceIconId: activeIcon.value.id,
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
  const set = new Set(selectedIds.value);
  const projectName = project.value?.name ?? '';
  return icons.value
    .filter((i) => set.has(i.id))
    .map((i) => ({
      id: i.id,
      slug: i.slug,
      displayName: i.displayName,
      svg: getIconPreview(i).svg,
      sourceType: 'draft',
      sourceProjectId: projectId.value,
      sourceProjectName: projectName,
      expectedSourceUpdatedAt: i.updatedAt,
    }));
});

const statusTag = computed(() => {
  const p = project.value;
  if (!p) {
    return { label: '', cls: '' };
  }
  if (p.status === 'archived') {
    return { label: '已归档 · 只读', cls: 'tag-warn' };
  }
  if (p.releaseCount === 0) {
    return { label: '草稿 · 未发布', cls: '' };
  }
  if (p.draftStatus === 'changed') {
    return { label: '有未发布修改', cls: 'tag-accent' };
  }
  return {
    label: `与 ${formatVersionLabel(p.latestReleaseVersion)} 一致`,
    cls: 'tag-mint',
  };
});

watch(aiStudioOpen, (open) => {
  document.body.classList.toggle('ai-studio-active', open);
});

function runWithUnsavedGuard(action: () => void): void {
  if (!anyUnsaved.value) {
    action();
    return;
  }
  guardError.value = '';
  pendingAction.value = action;
  unsavedGuardOpen.value = true;
}

async function guardSaveAndProceed(): Promise<void> {
  guardBusy.value = true;
  guardError.value = '';
  let ok = true;
  if (activeTab.value === 'draft' && inspectorDirty.value) {
    const validationError = inspectorRef.value?.validateBeforeSave();
    if (validationError) {
      ok = false;
      guardError.value = validationError;
    } else {
      const patch = inspectorRef.value?.getCurrentPatch();
      if (patch) {
        ok = await saveInspectorPatch(patch);
        if (!ok) {
          guardError.value = slugSaveError.value || saveError.value || '保存图标修改失败，请重试';
        }
      }
    }
  } else if (activeTab.value === 'settings' && settingsDirty.value) {
    ok = (await settingsRef.value?.saveAllPending()) ?? true;
    if (!ok) {
      guardError.value = '保存项目设置失败，请检查表单错误后重试';
    }
  }
  guardBusy.value = false;
  if (ok) {
    unsavedGuardOpen.value = false;
    const next = pendingAction.value;
    pendingAction.value = null;
    next?.();
  }
}

function guardDiscardAndProceed(): void {
  if (activeTab.value === 'draft') {
    if (aiStudioOpen.value) {
      aiStudio.value?.discard();
    }
    inspectorRef.value?.discardDraft();
    inspectorDirty.value = false;
    saveState.value = 'saved';
    saveError.value = '';
    clearInspectorSlugFeedback();
  } else if (activeTab.value === 'settings') {
    settingsRef.value?.discardAllPending();
    settingsDirty.value = false;
  }
  guardError.value = '';
  unsavedGuardOpen.value = false;
  const next = pendingAction.value;
  pendingAction.value = null;
  next?.();
}

function guardStay(): void {
  guardError.value = '';
  unsavedGuardOpen.value = false;
  pendingAction.value = null;
}

function snapshotDraftContext(opener: AiOpener): void {
  savedDraftContext.value = {
    activeGroupId: activeGroupId.value,
    search: search.value,
    specimenBg: specimenBg.value,
    previewSize: previewSize.value,
    activeIconId: activeIconId.value,
    multiSelect: multiSelect.value,
    selectedIds: [...selectedIds.value],
    scrollTop: draftGridScrollRef.value?.scrollTop ?? 0,
    opener,
  };
}

function openAiStudio(
  targetIcon: IconItem | null = null,
  opener: AiOpener = targetIcon ? 'inspector-ai' : 'toolbar-ai',
): void {
  addMenuOpen.value = false;
  runWithUnsavedGuard(() => {
    snapshotDraftContext(opener);
    aiStudioTargetIcon.value = targetIcon;
    aiStudioOpen.value = true;
  });
}

function requestCloseAiStudio(): void {
  runWithUnsavedGuard(() => {
    void closeAiStudio(false);
  });
}

async function closeAiStudio(reload = false): Promise<void> {
  const ctx = savedDraftContext.value;
  savedDraftContext.value = null;
  aiStudioOpen.value = false;
  aiStudioTargetIcon.value = null;
  if (reload) {
    await loadProjectAll();
  }
  if (ctx) {
    activeGroupId.value =
      ctx.activeGroupId === '__all__' ||
      ctx.activeGroupId === '__ungrouped__' ||
      groups.value.some((g) => g.id === ctx.activeGroupId)
        ? ctx.activeGroupId
        : '__all__';
    search.value = ctx.search;
    specimenBg.value = ctx.specimenBg;
    previewSize.value = ctx.previewSize;
    multiSelect.value = ctx.multiSelect;
    selectedIds.value = ctx.selectedIds.filter((id) =>
      icons.value.some((icon) => icon.id === id),
    );
    activeIconId.value =
      ctx.activeIconId && icons.value.some((icon) => icon.id === ctx.activeIconId)
        ? ctx.activeIconId
        : null;
  }
  await nextTick();
  if (ctx && draftGridScrollRef.value) {
    draftGridScrollRef.value.scrollTop = ctx.scrollTop;
  }
  if (ctx?.opener === 'inspector-ai') {
    document
      .querySelector<HTMLElement>('[data-testid="inspector-ai-adjust-btn"]')
      ?.focus({ preventScroll: true });
  } else if (ctx?.opener === 'add-menu') {
    addMenuAnchor.value?.focus({ preventScroll: true });
  } else {
    aiCreateBtnRef.value?.focus({ preventScroll: true });
  }
}

function openAddModal(kind: AddIconModalKind): void {
  addMenuOpen.value = false;
  replaceSvgTarget.value = null;
  if (kind !== 'external') {
    externalInitialSourceId.value = null;
  }
  activeAddModal.value = kind;
}

function openReplaceSvgModal(): void {
  if (!activeIcon.value || !editable.value) {
    return;
  }
  runWithUnsavedGuard(() => {
    replaceSvgTarget.value = activeIcon.value;
    activeAddModal.value = 'svg';
  });
}

function closeAddModal(): void {
  activeAddModal.value = null;
  replaceSvgTarget.value = null;
  externalInitialSourceId.value = null;
}

function onCustomLibraryCreated(source: IconSourceItem): void {
  toast.show(`已导入「${source.name}」`, {
    tone: 'ok',
    action: {
      label: '查看图库',
      onClick: () => {
        if (editable.value && activeTab.value === 'draft' && !aiStudioOpen.value) {
          externalInitialSourceId.value = source.id;
          activeAddModal.value = 'external';
        }
      },
    },
  });
}

function applyRouteOpenCreator(): void {
  const openCreatorParam =
    typeof route.query.openCreator === 'string' ? route.query.openCreator : '';
  if (!openCreatorParam || activeTab.value !== 'draft' || !editable.value) {
    return;
  }
  if (openCreatorParam === 'ai') {
    snapshotDraftContext('toolbar-ai');
    aiStudioTargetIcon.value = null;
    aiStudioOpen.value = true;
  } else if (openCreatorParam === 'ai-adjust') {
    const slug = typeof route.query.icon === 'string' ? route.query.icon : '';
    const target = icons.value.find((i) => i.slug === slug) ?? activeIcon.value;
    if (target) {
      activeIconId.value = target.id;
      snapshotDraftContext('inspector-ai');
      aiStudioTargetIcon.value = target;
      aiStudioOpen.value = true;
    }
  }
  const restQuery = { ...route.query };
  delete restQuery.openCreator;
  void router.replace({ query: restQuery });
}

let iconRequest = 0;
async function loadIcons(): Promise<void> {
  const token = ++iconRequest;
  const id = projectId.value;
  iconsLoading.value = true;
  try {
    const [groupsRes, iconsRes] = await Promise.all([
      projectsApi.listGroups(projectId.value),
      projectsApi.listIcons(projectId.value, { page: 1, pageSize: 500 }),
    ]);
    for (let page = 2; page <= iconsRes.totalPages; page++) {
      if (token !== iconRequest || id !== projectId.value) return;
      const next = await projectsApi.listIcons(id, { page, pageSize: 500 });
      iconsRes.icons.push(...next.icons);
    }
    if (token !== iconRequest || id !== projectId.value) return;
    groups.value = groupsRes.groups;
    ungroupedCount.value = groupsRes.ungroupedCount;
    icons.value = iconsRes.icons;
    selectedIds.value = selectedIds.value.filter((itemId) =>
      iconsRes.icons.some((icon) => icon.id === itemId),
    );
    if (
      activeGroupId.value !== '__all__' &&
      activeGroupId.value !== '__ungrouped__' &&
      !groupsRes.groups.some((g) => g.id === activeGroupId.value)
    ) {
      activeGroupId.value = '__all__';
    }
    if (activeIconId.value && !iconsRes.icons.some((i) => i.id === activeIconId.value)) {
      activeIconId.value = null;
    }
    if (aiStudioTargetIcon.value) {
      aiStudioTargetIcon.value =
        iconsRes.icons.find((i) => i.id === aiStudioTargetIcon.value?.id) ?? null;
      // 图标已不在草稿中时退出编辑，不会转去新建。
      if (!aiStudioTargetIcon.value) aiStudioOpen.value = false;
    }

    const querySlug = typeof route.query.icon === 'string' ? route.query.icon : '';
    if (querySlug && !activeIconId.value) {
      const found = iconsRes.icons.find((i) => i.slug === querySlug);
      if (found) {
        activeIconId.value = found.id;
      }
    }
    applyRouteOpenCreator();
  } catch (error) {
    toast.show(formatErrorMessage(error, '加载草稿图标失败'), 'danger');
  } finally {
    if (token === iconRequest) iconsLoading.value = false;
  }
}

async function loadProjectAll(): Promise<void> {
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
    await loadIcons();
  } catch (error) {
    loadError.value = formatErrorMessage(error, '加载项目失败');
  } finally {
    loading.value = false;
  }
}

// 从 AI 对话入稿后更新草稿数量和项目状态。读取失败只提示，不离开正在进行的对话。
async function refreshDraft(): Promise<void> {
  const id = projectId.value;
  try {
    const { project: next } = await projectsApi.get(id);
    if (id !== projectId.value) return;
    project.value = next;
  } catch {
    // 图标列表读取失败时会提示。
  }
  await loadIcons();
}

watch(projectId, () => {
  activeIconId.value = null;
  aiStudioOpen.value = false;
  aiStudioTargetIcon.value = null;
  savedDraftContext.value = null;
  closeAddModal();
  activeGroupId.value = '__all__';
  search.value = '';
  multiSelect.value = false;
  selectedIds.value = [];
  inspectorDirty.value = false;
  settingsDirty.value = false;
  void loadProjectAll();
});

watch(
  () => route.query.openCreator,
  () => {
    if (project.value) {
      applyRouteOpenCreator();
    }
  },
);

function navigateTab(tab: WorkbenchTab): void {
  if (tab === activeTab.value && !aiStudioOpen.value) {
    return;
  }
  runWithUnsavedGuard(() => {
    aiStudioOpen.value = false;
    aiStudioTargetIcon.value = null;
    savedDraftContext.value = null;
    bypassRouteGuard.value = true;
    void router.push(`/workbench/${projectId.value}/${tab}`).finally(() => {
      bypassRouteGuard.value = false;
    });
  });
}

function switchProject(pid: string): void {
  switcherOpen.value = false;
  if (pid === projectId.value) {
    return;
  }
  runWithUnsavedGuard(() => {
    bypassRouteGuard.value = true;
    void router.push(`/workbench/${pid}/${activeTab.value}`).finally(() => {
      bypassRouteGuard.value = false;
    });
  });
}

function openPublishModal(): void {
  runWithUnsavedGuard(() => {
    publishOpen.value = true;
  });
}

function toggleMultiSelect(): void {
  runWithUnsavedGuard(() => {
    multiSelect.value = !multiSelect.value;
    if (multiSelect.value) {
      activeIconId.value = null;
    } else {
      selectedIds.value = [];
    }
  });
}

function exitMultiSelect(): void {
  multiSelect.value = false;
  selectedIds.value = [];
}

function handleSelectIcon(icon: SpecimenIconView): void {
  if (activeIconId.value === icon.id) {
    return;
  }
  runWithUnsavedGuard(() => {
    const prevTop = draftGridScrollRef.value?.scrollTop ?? 0;
    const wasClosed = !activeIconId.value;
    lastFocusedCellId.value = icon.id;
    activeIconId.value = icon.id;
    saveState.value = 'saved';
    saveError.value = '';
    clearInspectorSlugFeedback();
    if (wasClosed) {
      void nextTick(() => {
        const cell = draftGridScrollRef.value?.querySelector<HTMLElement>(
          `[data-icon-slug="${icon.slug}"] .specimen-tile`,
        );
        if (cell && draftGridScrollRef.value) {
          cell.scrollIntoView({ block: 'nearest' });
        } else if (draftGridScrollRef.value) {
          draftGridScrollRef.value.scrollTop = prevTop;
        }
      });
    }
  });
}

function stepInspector(delta: -1 | 1): void {
  const target = filteredIcons.value[activeFilteredIndex.value + delta];
  if (!target) {
    return;
  }
  runWithUnsavedGuard(() => {
    lastFocusedCellId.value = target.id;
    activeIconId.value = target.id;
    saveState.value = 'saved';
    saveError.value = '';
    clearInspectorSlugFeedback();
  });
}

function handleCloseInspector(restoreFocus = false): void {
  const prevScroll = draftGridScrollRef.value?.scrollTop ?? 0;
  const closingSlug = activeIcon.value?.slug ?? null;
  runWithUnsavedGuard(() => {
    activeIconId.value = null;
    saveState.value = 'saved';
    saveError.value = '';
    clearInspectorSlugFeedback();
    void nextTick(() => {
      if (draftGridScrollRef.value) {
        draftGridScrollRef.value.scrollTop = prevScroll;
      }
      if (restoreFocus && closingSlug) {
        const el = draftGridScrollRef.value?.querySelector<HTMLElement>(
          `[data-icon-slug="${closingSlug}"] .specimen-tile`,
        );
        el?.focus({ preventScroll: true });
      }
    });
  });
}

async function saveInspectorPatch(patch: InspectorDraftPatch): Promise<boolean> {
  const icon = activeIcon.value;
  if (!icon || !editable.value) {
    return false;
  }
  saveState.value = 'saving';
  saveError.value = '';
  clearInspectorSlugFeedback();
  try {
    let latest = icon;
    const slugChanged = patch.slug !== undefined && patch.slug !== icon.slug;
    const displayNameChanged =
      patch.displayName !== undefined && patch.displayName !== icon.displayName;
    const keywordsChanged = patch.keywords.join(',') !== icon.keywords.join(',');
    const metaChanged = slugChanged || displayNameChanged || keywordsChanged;
    if (metaChanged) {
      const updated = await projectsApi.updateIcon(projectId.value, icon.id, {
        ...(slugChanged
          ? {
              slug: patch.slug,
              confirmHistoryReuse: patch.confirmHistoryReuse || undefined,
            }
          : {}),
        ...(displayNameChanged ? { displayName: patch.displayName } : {}),
        ...(keywordsChanged ? { keywords: patch.keywords } : {}),
        expectedVersion: latest.version,
      });
      latest = updated.icon;
    }
    const transformChanged =
      Math.abs(patch.scale - latest.transform.scale) > 0.001 ||
      Math.abs(patch.offsetX - latest.transform.offsetX) > 0.01 ||
      Math.abs(patch.offsetY - latest.transform.offsetY) > 0.01 ||
      patch.rotate !== latest.transform.rotate;
    if (transformChanged) {
      const updated = await projectsApi.updateTransform(projectId.value, icon.id, {
        transform: {
          ...latest.transform,
          scale: patch.scale,
          offsetX: patch.offsetX,
          offsetY: patch.offsetY,
          rotate: patch.rotate,
        },
        expectedVersion: latest.version,
      });
      latest = updated.icon;
    }
    icons.value = icons.value.map((item) => (item.id === latest.id ? latest : item));
    if (route.query.icon === icon.slug && latest.slug !== icon.slug) {
      void router.replace({ query: { ...route.query, icon: latest.slug } });
    }
    if (project.value && (metaChanged || transformChanged)) {
      project.value = {
        ...project.value,
        draftRevision: project.value.draftRevision + 1,
        draftStatus: project.value.releaseCount > 0 ? 'changed' : project.value.draftStatus,
      };
    }
    saveState.value = 'saved';
    inspectorDirty.value = false;
    toast.show(`已保存「${latest.displayName || latest.slug}」`);
    return true;
  } catch (error) {
    saveState.value = 'error';
    if (error instanceof ApiError) {
      if (error.code === 'ICON_SLUG_CONFLICT') {
        slugSaveError.value = '英文标识已存在，请更换';
        return false;
      }
      if (error.code === 'SLUG_HISTORY_CONFIRMATION_REQUIRED') {
        const details = error.details as { history?: SlugHistoryInfo } | undefined;
        slugHistoryReuse.value = details?.history ?? null;
        slugSaveError.value = '该英文标识曾被使用，请勾选确认复用后再保存';
        return false;
      }
    }
    saveError.value = formatErrorMessage(error, '保存修改失败，请重试');
    return false;
  }
}

function handleDeleteSingleIcon(icon: SpecimenIconView): void {
  const execute = async (): Promise<void> => {
    const target = icons.value.find((i) => i.id === icon.id);
    if (!target) {
      return;
    }
    deletingIconId.value = icon.id;
    deleteError.value = '';
    try {
      await projectsApi.deleteIcon(projectId.value, icon.id, target.version);
      specimenGridRef.value?.closeDeleteAfterSuccess();
      if (activeIconId.value === icon.id) {
        activeIconId.value = null;
        inspectorDirty.value = false;
      }
      toast.show(`已删除图标「${target.displayName}」`);
      await loadIcons();
    } catch (error) {
      deleteError.value = formatErrorMessage(error, '删除图标失败，可点击重试');
    } finally {
      deletingIconId.value = null;
    }
  };

  if (inspectorDirty.value && activeIconId.value && activeIconId.value !== icon.id) {
    runWithUnsavedGuard(() => {
      void execute();
    });
  } else {
    void execute();
  }
}

function toggleCheck(id: string): void {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((k) => k !== id);
  } else {
    selectedIds.value = [...selectedIds.value, id];
  }
}

function toggleSelectAllVisible(): void {
  selectedIds.value = toggleVisible(selectedIds.value, visibleIds.value);
}

function onBatchCopied(succeededIds: string[]): void {
  if (succeededIds.length === 0) {
    return;
  }
  const doneSet = new Set(succeededIds);
  selectedIds.value = selectedIds.value.filter((id) => !doneSet.has(id));
}

function handleQuickBasket(item: SpecimenIconView): void {
  const raw = icons.value.find((i) => i.id === item.id);
  if (!raw || !project.value) {
    return;
  }
  const { added } = basket.addMany([
    {
      sourceType: 'draft',
      sourceProjectId: project.value.id,
      sourceProjectName: project.value.name,
      sourceIconId: raw.id,
      slug: raw.slug,
      displayName: raw.displayName,
      svg: getIconPreview(raw).svg,
      expectedSourceUpdatedAt: raw.updatedAt,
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

function toggleActiveBasket(): void {
  const icon = activeIcon.value;
  if (!icon || !project.value) {
    return;
  }
  const key = [project.value.id, 'draft', 'draft', icon.id].join('::');
  if (activeInBasket.value) {
    const removed = basket.removeKeys([key]);
    toast.show(`已将「${icon.displayName || icon.slug}」移出图标篮`, {
      action: {
        label: '撤销',
        onClick: () => basket.restoreMany(removed),
      },
    });
  } else {
    basket.addMany([
      {
        sourceType: 'draft',
        sourceProjectId: project.value.id,
        sourceProjectName: project.value.name,
        sourceIconId: icon.id,
        slug: icon.slug,
        displayName: icon.displayName,
        svg: getIconPreview(icon).svg,
        expectedSourceUpdatedAt: icon.updatedAt,
      },
    ]);
    toast.show(`已将「${icon.displayName}」加入图标篮`, {
      tone: 'ok',
      action: { label: '打开图标篮', onClick: () => basket.openDrawer() },
    });
  }
}

function addSelectedToBasket(): void {
  if (!project.value || selectedIds.value.length === 0) {
    return;
  }
  const set = new Set(selectedIds.value);
  const picked = icons.value.filter((i) => set.has(i.id));
  const { added, skipped } = basket.addMany(
    picked.map((icon) => ({
      sourceType: 'draft',
      sourceProjectId: project.value!.id,
      sourceProjectName: project.value!.name,
      sourceIconId: icon.id,
      slug: icon.slug,
      displayName: icon.displayName,
      svg: getIconPreview(icon).svg,
      expectedSourceUpdatedAt: icon.updatedAt,
    })),
  );
  toast.show(
    added > 0
      ? `已加入图标篮 ${added} 项${skipped > 0 ? `（${skipped} 项已在篮中）` : ''}`
      : '所选图标均已在图标篮中',
    {
      tone: 'ok',
      action: { label: '打开图标篮', onClick: () => basket.openDrawer() },
    },
  );
}

async function exportSelectedSvg(): Promise<void> {
  if (selectedIds.value.length === 0) {
    return;
  }
  exportingSvg.value = true;
  try {
    const res = await projectsApi.exportDraftSvgs(
      projectId.value,
      { mode: 'ids', ids: selectedIds.value },
      'adjusted',
    );
    saveBlob(res.blob, res.filename ?? `${project.value?.slug ?? 'draft'}-svg.zip`);
    toast.show(`已导出 ${selectedIds.value.length} 个草稿 SVG`);
  } catch (error) {
    toast.show(formatErrorMessage(error, '导出 SVG 失败'), 'danger');
  } finally {
    exportingSvg.value = false;
  }
}

async function executeBatchDelete(): Promise<void> {
  if (!editable.value || batchDeleting.value || selectedIds.value.length === 0) {
    return;
  }
  batchDeleting.value = true;
  batchDeleteError.value = '';
  try {
    const res = await projectsApi.deleteBatch(projectId.value, {
      mode: 'ids',
      ids: selectedIds.value,
    });
    batchBarRef.value?.closeDeleteAfterSuccess();
    toast.show(`已批量删除 ${res.deleted} 个草稿图标`);
    selectedIds.value = [];
    if (activeIconId.value && !icons.value.some((i) => i.id === activeIconId.value)) {
      activeIconId.value = null;
    }
    await loadProjectAll();
  } catch (error) {
    batchDeleteError.value = formatErrorMessage(error, '批量删除失败，请重试');
  } finally {
    batchDeleting.value = false;
  }
}

function openCreateGroupModal(): void {
  groupModalMode.value = 'create';
  groupNameInput.value = '';
  groupModalError.value = '';
  groupModalOpen.value = true;
}

function openRenameGroupModal(): void {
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
    groupModalError.value = '请输入分组名称';
    return;
  }
  groupBusy.value = true;
  groupModalError.value = '';
  try {
    if (groupModalMode.value === 'create') {
      const res = await projectsApi.createGroup(projectId.value, { name });
      toast.show(`已新建分组「${name}」`);
      groupModalOpen.value = false;
      await loadIcons();
      activeGroupId.value = res.group.id;
      return;
    }
    if (activeCustomGroup.value) {
      await projectsApi.renameGroup(projectId.value, activeCustomGroup.value.id, { name });
      toast.show(`分组已重命名为「${name}」`);
    }
    groupModalOpen.value = false;
    await loadIcons();
  } catch (error) {
    groupModalError.value = formatErrorMessage(error, '保存分组失败');
  } finally {
    groupBusy.value = false;
  }
}

async function confirmDeleteGroup(): Promise<void> {
  const grp = activeCustomGroup.value;
  if (!grp || deleteGroupBusy.value) {
    return;
  }
  deleteGroupBusy.value = true;
  deleteGroupError.value = '';
  try {
    await projectsApi.deleteGroup(projectId.value, grp.id);
    deleteGroupOpen.value = false;
    activeGroupId.value = '__all__';
    toast.show(`已删除分组「${grp.name}」，组内图标已归入未分组`);
    await loadIcons();
  } catch (error) {
    deleteGroupError.value = formatErrorMessage(error, '删除分组失败');
  } finally {
    deleteGroupBusy.value = false;
  }
}

async function handleUnarchive(): Promise<void> {
  if (!project.value) {
    return;
  }
  unarchiving.value = true;
  try {
    const res = await projectsApi.unarchiveProject(project.value.id);
    project.value = res.project;
    toast.show('项目已解除归档');
  } catch (error) {
    toast.show(formatErrorMessage(error, '解除归档失败'), 'danger');
  } finally {
    unarchiving.value = false;
  }
}

async function onPublished(): Promise<void> {
  publishOpen.value = false;
  await loadProjectAll();
}

async function onModalImported(): Promise<void> {
  await loadProjectAll();
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.isComposing || event.defaultPrevented) {
    return;
  }
  const target = event.target as HTMLElement | null;
  const inEditable = Boolean(
    target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable),
  );

  if (
    event.key === '/' &&
    !inEditable &&
    activeTab.value === 'draft' &&
    !aiStudioOpen.value &&
    !hasActiveModalLayer(document) &&
    !hasActivePopperLayer(document)
  ) {
    event.preventDefault();
    draftSearchInputRef.value?.focus();
    return;
  }

  if (
    activeTab.value === 'draft' &&
    !aiStudioOpen.value &&
    !hasActiveModalLayer(document) &&
    !hasActivePopperLayer(document) &&
    !document.querySelector('.basket-drawer') &&
    !document.querySelector('#appearance-menu')
  ) {
    if (activeIconId.value && !multiSelect.value) {
      if (shouldCloseOverlayOnEscape(event, 'drawer')) {
        event.preventDefault();
        handleCloseInspector(true);
      }
      return;
    }
    if (event.key === 'Escape' && multiSelect.value) {
      event.preventDefault();
      exitMultiSelect();
      return;
    }
    if (event.key === 'Escape' && search.value && !inEditable) {
      event.preventDefault();
      search.value = '';
    }
  }
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (anyUnsaved.value) {
    event.preventDefault();
    event.returnValue = '';
  }
}

onBeforeRouteLeave((to) => {
  if (!auth.user && to.name === 'login') return true;
  if (bypassRouteGuard.value || !anyUnsaved.value) {
    return true;
  }
  runWithUnsavedGuard(() => {
    bypassRouteGuard.value = true;
    void router.push(to.fullPath).finally(() => {
      bypassRouteGuard.value = false;
    });
  });
  return false;
});

let unregisterGuard: (() => void) | null = null;

onMounted(async () => {
  unregisterGuard = registerUnsavedGuard(runWithUnsavedGuard);
  window.addEventListener('keydown', onGlobalKeydown);
  window.addEventListener('beforeunload', onBeforeUnload);
  void projectsStore.fetchProjects('');
  void loadProjectAll();
  try {
    const status = await aiApi.getStatus();
    aiEnabled.value = status.enabled;
  } catch {
    aiEnabled.value = false;
  }
});

onBeforeUnmount(() => {
  document.body.classList.remove('ai-studio-active');
  unregisterGuard?.();
  window.removeEventListener('keydown', onGlobalKeydown);
  window.removeEventListener('beforeunload', onBeforeUnload);
});
</script>

<template>
  <div class="wb-shell">
    <!-- Row 1: Project Title (+ AI Back Icon) & Status | Contextual Actions -->
    <header class="wb-bar" :class="{ 'wb-bar-ai': aiStudioOpen && !aiStudioTargetIcon }">
      <div class="wb-bar-left">
        <button
          v-if="aiStudioOpen"
          type="button"
          class="btn btn-flat btn-icon wb-ai-back-btn"
          aria-label="返回草稿"
          title="返回草稿"
          data-testid="wb-creator-back-btn"
          @click="requestCloseAiStudio"
        >
          <AppIcon name="back" :size="16" />
        </button>
        <button
          ref="switcherAnchor"
          type="button"
          class="btn btn-flat wb-switcher-btn"
          aria-haspopup="menu"
          :aria-expanded="switcherOpen"
          @click="switcherOpen = !switcherOpen"
        >
          <strong class="wb-proj-name">{{ project?.name || '项目工作台' }}</strong>
          <AppIcon name="chevron-down" :size="13" />
        </button>

        <span v-if="project" class="tag" :class="statusTag.cls">{{ statusTag.label }}</span>
      </div>

      <div v-if="!aiStudioOpen" class="wb-bar-right">
        <button
          v-if="editable && activeTab === 'draft' && aiEnabled"
          ref="aiCreateBtnRef"
          type="button"
          class="btn btn-ai-ghost"
          data-testid="wb-ai-create-btn"
          @click="openAiStudio(null)"
        >
          <AppIcon name="sparkle" :size="15" />
          <span>AI 创作</span>
        </button>

        <button
          v-if="editable && activeTab === 'draft'"
          ref="addMenuAnchor"
          type="button"
          class="btn"
          aria-haspopup="menu"
          :aria-expanded="addMenuOpen"
          data-testid="wb-add-icon-btn"
          @click="addMenuOpen = !addMenuOpen"
        >
          <AppIcon name="plus" :size="14" />
          <span>添加图标</span>
        </button>

        <button
          v-if="editable"
          type="button"
          class="btn btn-blue"
          :disabled="icons.length === 0"
          data-testid="wb-publish-btn"
          @click="openPublishModal"
        >
          <AppIcon name="upload" :size="14" />
          <span>发布版本</span>
        </button>

        <button
          v-else-if="project?.status === 'archived' && canArchive"
          type="button"
          class="btn"
          :disabled="unarchiving"
          @click="handleUnarchive"
        >
          {{ unarchiving ? '处理中...' : '解除归档' }}
        </button>
      </div>
      <div v-else-if="aiWorkspaceRef" class="wb-bar-right">
        <AiPanelToggles
          :left="aiWorkspaceRef.leftOpen"
          :right="aiWorkspaceRef.rightOpen"
          @toggle="aiWorkspaceRef?.toggle($event)"
        />
        <button
          type="button"
          class="btn btn-xs wb-ai-draft-btn"
          title="返回项目草稿。只有确认入稿的图标才会加入"
          data-testid="wb-ai-draft-btn"
          @click="requestCloseAiStudio"
        >
          <span>草稿</span>
          <span class="mono">{{ icons.length }}</span>
        </button>
      </div>
    </header>

    <!-- Row 2: Full-width Subtabs (hidden when inside Full-Page AI Creation Studio) -->
    <nav
      v-if="!aiStudioOpen"
      ref="wbTabsRef"
      class="subtabs wb-tabs"
      aria-label="工作台子页签"
    >
      <button
        type="button"
        class="subtab"
        :class="{ active: activeTab === 'draft' }"
        @click="navigateTab('draft')"
      >
        <span>图标草稿</span>
        <span class="subtab-count mono">{{ icons.length }}</span>
      </button>
      <button
        type="button"
        class="subtab"
        :class="{ active: activeTab === 'versions' }"
        @click="navigateTab('versions')"
      >
        <span>版本管理</span>
        <span class="subtab-count mono">{{ totalReleaseCount }}</span>
      </button>
      <button
        type="button"
        class="subtab"
        :class="{ active: activeTab === 'settings' }"
        @click="navigateTab('settings')"
      >
        <span>项目设置</span>
        <span v-if="settingsDirty" class="tag tag-warn wb-dirty-badge">设置未保存</span>
      </button>
      <span class="subtab-indicator" :style="wbTabsIndicatorStyle" aria-hidden="true" />
    </nav>

    <!-- Archived Read-only Notice Banner -->
    <div v-if="project?.status === 'archived' && !aiStudioOpen" class="wb-archived-bar" role="status">
      <span>当前项目处于已归档只读状态，不可新增、编辑草稿或发布新版本；历史版本与下载不受影响。</span>
      <button
        v-if="canArchive"
        type="button"
        class="btn btn-sm"
        :disabled="unarchiving"
        @click="handleUnarchive"
      >
        {{ unarchiving ? '处理中...' : '解除归档' }}
      </button>
    </div>

    <!-- Project Switcher Popover -->
    <NearPopover
      :open="switcherOpen"
      :anchor-el="switcherAnchor"
      align="left"
      :width="268"
      role="menu"
      aria-label="切换项目"
      @close="switcherOpen = false"
    >
      <div class="pop-head">切换图标项目</div>
      <div class="switcher-list">
        <button
          v-for="p in projectsStore.projects"
          :key="p.id"
          type="button"
          class="pop-item"
          :class="{ active: p.id === projectId }"
          role="menuitem"
          @click="switchProject(p.id)"
        >
          <span>{{ p.name }}</span>
          <span class="mono" style="font-size: 11px">{{ p.iconCount }}</span>
        </button>
      </div>
    </NearPopover>

    <!-- Nearby Non-Modal Add Icon Menu -->
    <NearPopover
      :open="addMenuOpen"
      :anchor-el="addMenuAnchor"
      align="right"
      :width="228"
      role="menu"
      aria-label="添加图标"
      @close="addMenuOpen = false"
    >
      <div class="pop-head">添加图标</div>
      <button
        v-for="item in addIconMenuItems(aiEnabled)"
        :key="item.kind"
        type="button"
        class="pop-item add-menu-item"
        role="menuitem"
        :data-testid="item.testId"
        @click="item.kind === 'ai' ? openAiStudio(null, 'add-menu') : openAddModal(item.kind)"
      >
        <span class="add-menu-label">
          <AppIcon :name="item.icon" :size="15" />
          <span>{{ item.label }}</span>
        </span>
      </button>
    </NearPopover>

    <!-- Loading / Error states -->
    <div v-if="loadError" class="wb-center-box">
      <div class="form-error" role="alert">{{ loadError }}</div>
      <button type="button" class="btn btn-blue" @click="loadProjectAll">重试</button>
    </div>
    <div v-else-if="loading && !project" class="wb-center-box">
      <span class="field-hint">正在加载项目工作台...</span>
    </div>

    <!-- Main Workbench Body -->
    <div v-else-if="project" class="wb-body">
      <!-- Independent Full-Page AI Creation Studio -->
      <AiIconEditor
        v-if="activeTab === 'draft' && aiStudioOpen && aiStudioTargetIcon"
        ref="aiEditorRef"
        :key="`${project.id}-ai-${aiStudioTargetIcon.id}`"
        :project-id="project.id"
        :icons="icons"
        :icon="aiStudioTargetIcon"
        :manual="false"
        :visible="aiStudioOpen"
        :locked="!editable"
        @saved="closeAiStudio(true)"
        @close="requestCloseAiStudio"
      />
      <AiWorkspace
        v-else-if="activeTab === 'draft' && aiStudioOpen"
        ref="aiWorkspaceRef"
        :key="`${project.id}-ai-${auth.user?.id ?? ''}`"
        :project="project"
        :icons="icons"
        :group-id="defaultModalGroupId || undefined"
        :visible="aiStudioOpen"
        :locked="!editable"
        @refresh="refreshDraft"
        @close="requestCloseAiStudio"
      />

      <!-- Draft Workspace: Left Group Rail + Desktop CSS Subgrid Collection & Inspector -->
      <template v-else-if="activeTab === 'draft'">
        <div
          class="wb-draft-workspace"
          :class="{ 'has-inspector': Boolean(inspectorData && !multiSelect) }"
        >
          <aside class="group-rail" aria-label="图标分组">
            <div class="rail-head">
              <h4 class="rail-title">图标分组</h4>
              <button
                v-if="editable"
                type="button"
                class="btn btn-xs btn-flat rail-add-btn"
                title="新建分组"
                aria-label="新建分组"
                @click="openCreateGroupModal"
              >
                <AppIcon name="plus" :size="14" />
              </button>
            </div>

            <button
              type="button"
              class="rail-item"
              :class="{ on: activeGroupId === '__all__' }"
              @click="activeGroupId = '__all__'"
            >
              <AppIcon name="tiles" :size="15" />
              <span class="rail-label">全部图标</span>
              <small class="mono">{{ icons.length }}</small>
            </button>

            <button
              v-for="group in groups"
              :key="group.id"
              type="button"
              class="rail-item"
              :class="{ on: activeGroupId === group.id }"
              @click="activeGroupId = group.id"
            >
              <AppIcon name="folder" :size="15" />
              <span class="rail-label">{{ group.name }}</span>
              <small class="mono">{{ group.iconCount }}</small>
            </button>

            <button
              v-if="ungroupedCount > 0 || activeGroupId === '__ungrouped__'"
              type="button"
              class="rail-item"
              :class="{ on: activeGroupId === '__ungrouped__' }"
              @click="activeGroupId = '__ungrouped__'"
            >
              <AppIcon name="folder" :size="15" />
              <span class="rail-label">未分组</span>
              <small class="mono">{{ ungroupedCount }}</small>
            </button>

            <div v-if="editable && activeCustomGroup" class="rail-group-ops">
              <button type="button" class="btn btn-xs btn-flat" @click="openRenameGroupModal">
                重命名
              </button>
              <button
                type="button"
                class="btn btn-xs btn-flat rail-del-btn"
                @click="deleteGroupError = ''; deleteGroupOpen = true"
              >
                删除分组
              </button>
            </div>
          </aside>

          <section class="collection-col">
            <div class="collection-tools">
              <div class="search-box wb-search">
                <span class="search-box-icon"><AppIcon name="search" :size="15" /></span>
                <input
                  ref="draftSearchInputRef"
                  v-model="search"
                  type="search"
                  class="input"
                  placeholder="搜索名称、标识、Unicode 或关键词"
                  data-testid="wb-search-input"
                />
                <kbd v-if="!search" class="search-kbd mono" aria-hidden="true">/</kbd>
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
                data-testid="wb-multiselect-btn"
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
              ref="draftGridScrollRef"
              class="wb-grid-scroll specimen-panel"
              :class="{
                'specimen-surface-dark': specimenBg === 'dark',
                'has-batch-dock': multiSelect && selectedBatchItems.length > 0,
              }"
            >
              <div v-if="iconsLoading && icons.length === 0" class="wb-center-box">
                <span class="field-hint">正在加载草稿图标...</span>
              </div>

              <div v-else-if="specimenItems.length === 0" class="wb-center-box">
                <strong>{{ icons.length === 0 ? '从第一枚图标开始' : '没有符合条件的图标' }}</strong>
                <p class="field-hint">
                  {{
                    icons.length === 0
                      ? '可通过上方「添加图标」从本地 SVG、外部图库、其他项目导入，或点击「AI 创作」生成图标。'
                      : '尝试切换分组筛选或清空当前搜索词。'
                  }}
                </p>
                <div v-if="editable && icons.length === 0" class="empty-actions">
                  <button
                    v-if="aiEnabled"
                    type="button"
                    class="btn btn-ai-ghost"
                    @click="openAiStudio(null)"
                  >
                    <AppIcon name="sparkle" :size="14" />
                    <span>AI 创作</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-blue"
                    @click="openAddModal('external')"
                  >
                    <AppIcon name="tiles" :size="14" />
                    <span>从外部图库挑选</span>
                  </button>
                  <button
                    type="button"
                    class="btn"
                    @click="openAddModal('svg')"
                  >
                    <AppIcon name="upload" :size="14" />
                    <span>导入 SVG</span>
                  </button>
                </div>
                <button
                  v-else-if="search || activeGroupId !== '__all__'"
                  type="button"
                  class="btn"
                  @click="search = ''; activeGroupId = '__all__'"
                >
                  清除筛选
                </button>
              </div>

              <IconSpecimenGrid
                v-else
                ref="specimenGridRef"
                :icons="specimenItems"
                :active-id="activeIconId"
                :multi-select="multiSelect"
                :selected-ids="selectedIds"
                :specimen-bg="specimenBg"
                :glyph-size="previewSize"
                :editable="editable"
                :deleting-id="deletingIconId"
                :delete-error="deleteError"
                @select="handleSelectIcon"
                @toggle-check="toggleCheck"
                @quick-basket="handleQuickBasket"
                @delete-confirm="handleDeleteSingleIcon"
                @clear-delete-error="deleteError = ''"
              />
            </div>
          </section>

          <IconInspectorPanel
            v-if="inspectorData && !multiSelect"
            ref="inspectorRef"
            :icon="inspectorData"
            :editable="editable"
            :existing-slugs="otherIconSlugs"
            :specimen-bg="specimenBg"
            :save-state="saveState"
            :save-error="saveError"
            :slug-save-error="slugSaveError"
            :slug-history-reuse="slugHistoryReuse"
            :in-basket="activeInBasket"
            :ai-enabled="aiEnabled"
            :can-prev="canStepPrev"
            :can-next="canStepNext"
            @update:specimen-bg="(val) => (specimenBg = val)"
            @prev="stepInspector(-1)"
            @next="stepInspector(1)"
            @close="handleCloseInspector(true)"
            @dirty-change="(d) => (inspectorDirty = d)"
            @clear-slug-feedback="clearInspectorSlugFeedback"
            @save="saveInspectorPatch"
            @toggle-basket="toggleActiveBasket"
            @open-ai-adjust="openAiStudio(activeIcon)"
            @open-manual-adjust="openReplaceSvgModal"
          />
        </div>

        <!-- Floating Batch Dock positioned OUTSIDE the scrolling grid container -->
        <InlineBatchCopyBar
          v-if="multiSelect && selectedBatchItems.length > 0"
          ref="batchBarRef"
          :source-project-id="projectId"
          :selected-items="selectedBatchItems"
          :editable-draft="editable"
          :exporting="exportingSvg"
          :deleting="batchDeleting"
          :delete-error="batchDeleteError"
          @clear="selectedIds = []"
          @exit="exitMultiSelect"
          @remove="toggleCheck"
          @move="moveOpen = true"
          @add-to-basket="addSelectedToBasket"
          @export-svg="exportSelectedSvg"
          @add-keywords="keywordsModalOpen = true"
          @convert-monochrome="monochromeModalOpen = true"
          @batch-delete-confirm="executeBatchDelete"
          @clear-delete-error="batchDeleteError = ''"
          @copied="onBatchCopied"
        />
      </template>

      <!-- Versions Panel -->
      <WorkbenchVersionsPanel
        v-else-if="activeTab === 'versions'"
        :project="project"
        :releases="releases"
        :total-count="totalReleaseCount"
        @publish="openPublishModal"
      />

      <!-- Settings Panel -->
      <WorkbenchSettingsPanel
        v-else
        ref="settingsRef"
        :project="project"
        @updated="(p) => (project = p)"
        @dirty-change="(d) => (settingsDirty = d)"
      />
    </div>

    <!-- 4 Dedicated Single-Layer Import Modals -->
    <ImportSvgModal
      v-if="project"
      :open="activeAddModal === 'svg'"
      :project-id="project.id"
      :groups="groups"
      :default-group-id="defaultModalGroupId"
      :replace-icon="replaceSvgTarget"
      @close="closeAddModal"
      @imported="onModalImported"
      @groups-changed="loadIcons"
    />

    <ExternalLibraryModal
      v-if="project"
      :open="activeAddModal === 'external'"
      :project="project"
      :groups="groups"
      :existing-icons="icons"
      :default-group-id="defaultModalGroupId"
      :initial-source-id="externalInitialSourceId"
      @close="closeAddModal"
      @imported="onModalImported"
      @groups-changed="loadIcons"
    />

    <CrossProjectImportModal
      v-if="project"
      :open="activeAddModal === 'cross'"
      :project="project"
      :groups="groups"
      :existing-icons="icons"
      :default-group-id="defaultModalGroupId"
      @close="closeAddModal"
      @imported="onModalImported"
      @groups-changed="loadIcons"
    />

    <CustomLibraryModal
      :open="activeAddModal === 'custom'"
      @close="closeAddModal"
      @created="onCustomLibraryCreated"
    />

    <!-- Batch Modals -->
    <BatchMoveGroupModal
      v-if="editable"
      :open="moveOpen"
      :project-id="projectId"
      :groups="groups"
      :selection="{ mode: 'ids', ids: selectedIds }"
      :selected-count="selectedIds.length"
      @close="moveOpen = false"
      @applied="selectedIds = []; loadIcons()"
    />

    <BatchAddKeywordsModal
      v-if="editable"
      :open="keywordsModalOpen"
      :project-id="projectId"
      :selection="{ mode: 'ids', ids: selectedIds }"
      :selected-count="selectedIds.length"
      @close="keywordsModalOpen = false"
      @applied="loadIcons()"
    />

    <BatchMonochromeModal
      v-if="editable"
      :open="monochromeModalOpen"
      :project-id="projectId"
      :selection="{ mode: 'ids', ids: selectedIds }"
      :selected-count="selectedIds.length"
      @close="monochromeModalOpen = false"
      @applied="loadIcons()"
    />

    <!-- 3-branch Unsaved Leave Guard Modal -->
    <RModal
      :open="unsavedGuardOpen"
      :title="aiHasUnsaved ? '确定离开 AI 创作？' : '保留本次修改？'"
      size="sm"
      @close="guardStay"
    >
      <div class="guard-body">
        <div v-if="guardError" class="form-error" role="alert">{{ guardError }}</div>
        <p class="field-hint">
          {{
            aiHasUnsaved
              ? aiStudio?.leaveMessage
              : '当前图标调整或项目设置存在未保存修改，离开后改动将丢失。请选择如何处理：'
          }}
        </p>
      </div>
      <template #footer>
        <RButton @click="guardStay">{{ aiHasUnsaved ? '继续创作' : '留在此页' }}</RButton>
        <RButton variant="danger" @click="guardDiscardAndProceed">{{ aiHasUnsaved ? '放弃并离开' : '放弃修改' }}</RButton>
        <RButton
          v-if="canSaveFromGuard"
          variant="primary"
          :disabled="guardBusy"
          @click="guardSaveAndProceed"
        >
          {{ guardBusy ? '保存中...' : guardError ? '重试并继续' : '保存并继续' }}
        </RButton>
      </template>
    </RModal>

    <!-- Create / Rename Group Modal -->
    <RModal
      :open="groupModalOpen"
      :title="groupModalMode === 'create' ? '新建图标分组' : '重命名分组'"
      size="sm"
      @close="groupModalOpen = false"
    >
      <div style="display: flex; flex-direction: column; gap: 12px">
        <div v-if="groupModalError" class="form-error" role="alert">{{ groupModalError }}</div>
        <RInput
          v-model="groupNameInput"
          label="分组名称"
          placeholder="例如：导航、操作、状态"
          @keydown.enter.prevent="submitGroupModal"
        />
      </div>
      <template #footer>
        <RButton @click="groupModalOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="groupBusy" @click="submitGroupModal">
          {{ groupBusy ? '保存中...' : '确定' }}
        </RButton>
      </template>
    </RModal>

    <!-- Delete Group Confirmation Modal -->
    <RModal
      :open="deleteGroupOpen"
      title="删除图标分组？"
      size="sm"
      @close="deleteGroupOpen = false"
    >
      <div class="guard-body">
        <div v-if="deleteGroupError" class="form-error" role="alert">{{ deleteGroupError }}</div>
        <p class="field-hint">
          删除分组「{{ activeCustomGroup?.name }}」后，组内图标不会被删除，将自动归入「未分组」。
        </p>
      </div>
      <template #footer>
        <RButton :disabled="deleteGroupBusy" @click="deleteGroupOpen = false">取消</RButton>
        <RButton variant="danger" :disabled="deleteGroupBusy" @click="confirmDeleteGroup">
          {{ deleteGroupBusy ? '删除中...' : '确认删除分组' }}
        </RButton>
      </template>
    </RModal>

    <!-- Publish Release Wizard -->
    <PublishWizardModal
      v-if="project"
      :open="publishOpen"
      :project-id="project.id"
      :project="project"
      @close="publishOpen = false"
      @published="onPublished"
    />
  </div>
</template>

<style scoped>
.wb-shell {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
}

.wb-bar {
  flex-shrink: 0;
  padding: 8px var(--edge);
  min-height: 58px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.wb-bar-left,
.wb-bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.wb-ai-back-btn {
  color: var(--ink-2);
}

.wb-bar-ai {
  min-height: 48px;
  padding-block: 5px;
  flex-wrap: nowrap;
}

.wb-bar-ai > div {
  flex-wrap: nowrap;
  min-width: 0;
}

.wb-bar-ai .wb-ai-back-btn,
.wb-bar-ai .wb-bar-right {
  flex: none;
}

.wb-bar-ai .wb-switcher-btn {
  min-width: 0;
}

.wb-ai-draft-btn {
  height: 28px;
  min-height: 28px;
  gap: 6px;
  font-size: 12px;
}

.wb-ai-draft-btn .mono {
  font-size: 11px;
  color: var(--ink-2);
}

.wb-switcher-btn {
  max-width: 260px;
}

.wb-proj-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 16px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.wb-tabs {
  margin-bottom: 0;
  flex-shrink: 0;
  padding: 0 var(--edge);
  background: var(--bg);
}

.wb-dirty-badge {
  margin-left: 6px;
}

.wb-archived-bar {
  flex-shrink: 0;
  padding: 8px var(--edge);
  border-bottom: 1px solid var(--line);
  background: var(--amber-soft);
  color: var(--ink);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.switcher-list {
  max-height: 280px;
  overflow-y: auto;
}

.add-menu-item {
  width: 100%;
  min-height: var(--ctrl-h);
}

.add-menu-label {
  display: inline-flex;
  align-items: center;
  gap: 9px;
}

.wb-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.wb-draft-workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.group-rail {
  width: clamp(194px, 15vw, 248px);
  flex-shrink: 0;
  border-right: 1px solid var(--line);
  padding: 16px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.rail-head {
  padding: 0 8px 6px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.rail-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
}

.rail-add-btn {
  width: 28px;
  height: 28px;
  min-height: 28px;
  padding: 0;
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

.rail-group-ops {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.rail-del-btn {
  color: var(--danger);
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

.wb-search {
  flex: 1;
  max-width: 390px;
  min-width: 160px;
}

.search-kbd {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  padding: 1px 5px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink-3);
  font-size: 11px;
  pointer-events: none;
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

.subtab-count {
  min-width: 20px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  background: var(--bg-well);
  color: var(--ink-2);
}

.subtab.active .subtab-count {
  background: var(--soft);
  color: var(--accent);
}

.tool-icon-btn.on,
.btn-selected {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.wb-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.wb-grid-scroll.has-batch-dock {
  padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px));
}

.wb-center-box {
  flex: 1;
  padding: 64px var(--edge);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
}

.empty-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.guard-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* Desktop CSS Subgrid: aligns collection toolbar & wrapping inspector header on a single 1px crosshair */
@media (min-width: 961px) {
  .wb-draft-workspace.has-inspector {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) clamp(334px, 28vw, 400px);
    grid-template-rows: auto minmax(0, 1fr);
  }

  .wb-draft-workspace.has-inspector > .group-rail {
    grid-row: 1 / -1;
  }

  .wb-draft-workspace.has-inspector > .collection-col,
  .wb-draft-workspace.has-inspector > :deep(.inspector-panel) {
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
  .wb-draft-workspace {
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

  .rail-head {
    padding: 0;
  }

  .rail-title {
    display: none;
  }

  .rail-add-btn {
    width: 36px;
    height: 36px;
    min-height: 36px;
    border: 1px solid var(--line);
  }

  .rail-item {
    width: auto;
    flex: none;
    white-space: nowrap;
  }

  .rail-group-ops {
    margin-top: 0;
    padding-top: 0;
    border-top: 0;
    flex: none;
  }

  .wb-draft-workspace.has-inspector > .group-rail,
  .wb-draft-workspace.has-inspector > .collection-col {
    display: none;
  }
}

@media (max-width: 760px) {
  .wb-bar-ai {
    min-height: 40px;
    padding-block: 1px;
  }

  .wb-bar-ai .tag {
    display: none;
  }

  .tool-icon-btn {
    width: var(--ctrl-h);
    height: var(--ctrl-h);
    min-height: var(--ctrl-h);
  }

  .collection-tools {
    padding: 7px var(--edge);
  }

  .wb-search {
    flex: 1 1 100%;
    max-width: none;
  }

  .tools-grow {
    display: none;
  }
}
</style>
