<script setup lang="ts">
import type {
  GroupItem,
  IconItem,
  ProjectSummary,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { aiApi } from '../api/ai';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
import { shouldCloseOverlayOnEscape } from '../components/base/escape-guard';
import NearPopover from '../components/base/NearPopover.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import IconInspectorPanel, {
  type InspectorDraftPatch,
  type InspectorIconData,
} from '../components/workbench/IconInspectorPanel.vue';
import IconSpecimenGrid, {
  type SpecimenIconView,
} from '../components/workbench/IconSpecimenGrid.vue';
import InlineBatchCopyBar, {
  type BatchCopySourceItem,
} from '../components/workbench/InlineBatchCopyBar.vue';
import InlineCreatorView, {
  type CreatorAddTab,
  type CreatorEditTab,
} from '../components/workbench/InlineCreatorView.vue';
import PublishWizardModal from '../components/workbench/PublishWizardModal.vue';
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
const downloadingLatest = ref(false);

// Header switcher & More popover
const switcherOpen = ref(false);
const switcherAnchor = ref<HTMLElement | null>(null);
const moreOpen = ref(false);
const moreAnchor = ref<HTMLElement | null>(null);

// Draft toolbar & state
const activeGroupId = ref<string>('__all__');
const search = ref('');
const specimenBg = ref<'light' | 'dark'>('light');
const draftGridScrollRef = ref<HTMLElement | null>(null);
const savedScrollTop = ref(0);
const lastFocusedCellId = ref<string | null>(null);

// Inline Creator
const creatorOpen = ref(false);
const creatorMode = ref<'add' | 'edit'>('add');
const creatorInitialTab = ref<CreatorAddTab | CreatorEditTab>('ai');
const creatorTargetIcon = ref<IconItem | null>(null);
const creatorRef = ref<InstanceType<typeof InlineCreatorView> | null>(null);

// Inspector + 4-state save guard
const activeIconId = ref<string | null>(null);
const inspectorRef = ref<InstanceType<typeof IconInspectorPanel> | null>(null);
const settingsRef = ref<InstanceType<typeof WorkbenchSettingsPanel> | null>(null);
const inspectorDirty = ref(false);
const settingsDirty = ref(false);
const saveState = ref<'saved' | 'dirty' | 'saving' | 'error'>('saved');
const saveError = ref('');

// Subtabs sliding indicator (declared after refs it depends on)
const wbTabsRef = ref<HTMLElement | null>(null);
const activeTabKey = computed(
  () =>
    `${activeTab.value}:${icons.value.length}:${releases.value.length}:${settingsDirty.value ? 1 : 0}:${creatorOpen.value ? 1 : 0}`,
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

// Publish & Unarchive
const publishOpen = ref(false);
const unarchiving = ref(false);

const editable = computed(() => project.value?.status === 'active');
const canArchive = computed(
  () => Boolean(project.value) && canManageProjectArchive(project.value!, auth.user),
);

const creatorHasUnsaved = computed(
  () => creatorOpen.value && Boolean(creatorRef.value?.hasUnsavedWork),
);

const anyUnsaved = computed(
  () =>
    (activeTab.value === 'draft' && (inspectorDirty.value || creatorHasUnsaved.value)) ||
    (activeTab.value === 'settings' && settingsDirty.value),
);

const canSaveFromGuard = computed(
  () =>
    (activeTab.value === 'draft' && inspectorDirty.value && !creatorOpen.value) ||
    (activeTab.value === 'settings' && settingsDirty.value),
);

const filteredIcons = computed(() => {
  const q = search.value.trim().toLowerCase();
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
      unicodeText: formatUnicode(icon.unicode),
      className: `${prefix.value}${icon.slug}`,
      mode: icon.mode,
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
    unicodeText: formatUnicode(icon.unicode),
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
const someVisibleSelected = computed(
  () => selectedVisibleCount.value > 0 && selectedVisibleCount.value < visibleIds.value.length,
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

// trimScope: intersect selectedIds with visibleIds whenever filter changes
watch(visibleIds, (nextVisible) => {
  if (!multiSelect.value || selectedIds.value.length === 0) {
    return;
  }
  const set = new Set(nextVisible);
  const trimmed = selectedIds.value.filter((id) => set.has(id));
  if (trimmed.length !== selectedIds.value.length) {
    selectedIds.value = trimmed;
  }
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
    const patch = inspectorRef.value?.getCurrentPatch();
    if (patch) {
      ok = await saveInspectorPatch(patch);
      if (!ok) {
        guardError.value = saveError.value || '保存图标修改失败，请重试';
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
    if (creatorOpen.value) {
      creatorRef.value?.discardUnsavedWork();
    }
    inspectorRef.value?.discardDraft();
    inspectorDirty.value = false;
    saveState.value = 'saved';
    saveError.value = '';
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

function applyRouteOpenCreator(): void {
  const openCreatorParam = typeof route.query.openCreator === 'string' ? route.query.openCreator : '';
  if (!openCreatorParam || activeTab.value !== 'draft' || !editable.value) {
    return;
  }
  if (openCreatorParam === 'ai') {
    creatorMode.value = 'add';
    creatorInitialTab.value = 'ai';
    creatorTargetIcon.value = null;
    creatorOpen.value = true;
  } else if (openCreatorParam === 'ai-adjust') {
    const slug = typeof route.query.icon === 'string' ? route.query.icon : '';
    const target = icons.value.find((i) => i.slug === slug) ?? activeIcon.value;
    if (target) {
      creatorMode.value = 'edit';
      creatorInitialTab.value = 'ai-adjust';
      creatorTargetIcon.value = target;
      creatorOpen.value = true;
    }
  }
  const restQuery = { ...route.query };
  delete restQuery.openCreator;
  void router.replace({ query: restQuery });
}

async function loadIcons(): Promise<void> {
  iconsLoading.value = true;
  try {
    const [groupsRes, iconsRes] = await Promise.all([
      projectsApi.listGroups(projectId.value),
      projectsApi.listIcons(projectId.value, { page: 1, pageSize: 500 }),
    ]);
    groups.value = groupsRes.groups;
    ungroupedCount.value = groupsRes.ungroupedCount;
    icons.value = iconsRes.icons;
    selectedIds.value = selectedIds.value.filter((id) =>
      iconsRes.icons.some((icon) => icon.id === id),
    );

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
    iconsLoading.value = false;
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

watch(projectId, () => {
  activeIconId.value = null;
  creatorOpen.value = false;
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
  if (tab === activeTab.value && !creatorOpen.value) {
    return;
  }
  runWithUnsavedGuard(() => {
    creatorOpen.value = false;
    bypassRouteGuard.value = true;
    void router.push(`/workbench/${projectId.value}/${tab}`).finally(() => {
      bypassRouteGuard.value = false;
    });
  });
}

function goProjectsList(): void {
  runWithUnsavedGuard(() => {
    bypassRouteGuard.value = true;
    void router.push('/projects').finally(() => {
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

function openCreator(
  mode: 'add' | 'edit',
  tab: CreatorAddTab | CreatorEditTab,
  icon?: IconItem | null,
): void {
  runWithUnsavedGuard(() => {
    savedScrollTop.value = draftGridScrollRef.value?.scrollTop ?? 0;
    creatorMode.value = mode;
    creatorInitialTab.value = tab;
    creatorTargetIcon.value = icon ?? null;
    creatorOpen.value = true;
  });
}

function requestCloseCreator(): void {
  runWithUnsavedGuard(() => {
    void closeCreator(false);
  });
}

async function closeCreator(reload = false): Promise<void> {
  creatorOpen.value = false;
  if (reload) {
    await loadProjectAll();
  }
  await nextTick();
  if (draftGridScrollRef.value) {
    draftGridScrollRef.value.scrollTop = savedScrollTop.value;
  }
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

function handleSelectIcon(icon: SpecimenIconView): void {
  if (activeIconId.value === icon.id) {
    return;
  }
  runWithUnsavedGuard(() => {
    lastFocusedCellId.value = icon.id;
    activeIconId.value = icon.id;
    saveState.value = 'saved';
    saveError.value = '';
  });
}

function handleCloseInspector(restoreFocus = false): void {
  const prevScroll = draftGridScrollRef.value?.scrollTop ?? 0;
  const focusId = lastFocusedCellId.value ?? activeIconId.value;
  runWithUnsavedGuard(() => {
    activeIconId.value = null;
    saveState.value = 'saved';
    saveError.value = '';
    void nextTick(() => {
      if (draftGridScrollRef.value) {
        draftGridScrollRef.value.scrollTop = prevScroll;
      }
      if (restoreFocus && focusId) {
        const el = draftGridScrollRef.value?.querySelector<HTMLElement>(
          `[data-icon-id="${focusId}"]`,
        );
        el?.focus();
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
  try {
    let latest = icon;
    const metaChanged =
      patch.displayName !== icon.displayName ||
      patch.keywords.join(',') !== icon.keywords.join(',');
    if (metaChanged) {
      const updated = await projectsApi.updateIcon(projectId.value, icon.id, {
        displayName: patch.displayName,
        keywords: patch.keywords,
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
    saveState.value = 'saved';
    inspectorDirty.value = false;
    toast.show(`已保存「${latest.displayName}」`);
    return true;
  } catch (error) {
    saveState.value = 'error';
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
  if (visibleIds.value.length === 0) {
    return;
  }
  if (allVisibleSelected.value) {
    const visibleSet = new Set(visibleIds.value);
    selectedIds.value = selectedIds.value.filter((id) => !visibleSet.has(id));
  } else {
    selectedIds.value = Array.from(new Set([...selectedIds.value, ...visibleIds.value]));
  }
}

function onBatchCopied(succeededIds: string[]): void {
  if (succeededIds.length === 0) {
    return;
  }
  const doneSet = new Set(succeededIds);
  selectedIds.value = selectedIds.value.filter((id) => !doneSet.has(id));
}

function toggleActiveBasket(): void {
  const icon = activeIcon.value;
  if (!icon || !project.value) {
    return;
  }
  const key = [project.value.id, 'draft', 'draft', icon.id].join('::');
  if (activeInBasket.value) {
    basket.removeKeys([key]);
    toast.show('已从图标篮移出');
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
    toast.show(`已将「${icon.displayName}」加入图标篮`);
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
    skipped > 0
      ? `已加入图标篮 ${added} 项（${skipped} 项自动去重）`
      : `已将 ${added} 个图标加入图标篮`,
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
  if (selectedIds.value.length === 0) {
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
    await loadIcons();
  } catch (error) {
    batchDeleteError.value = formatErrorMessage(error, '批量删除失败，请重试');
  } finally {
    batchDeleting.value = false;
  }
}

async function downloadLatestZip(): Promise<void> {
  moreOpen.value = false;
  const latest = releases.value[0];
  if (!project.value || !latest) {
    toast.show('该项目暂无已发布版本', 'danger');
    return;
  }
  downloadingLatest.value = true;
  try {
    const res = await projectsApi.downloadReleaseZip(project.value.id, latest.id);
    saveBlob(res.blob, res.filename ?? `${project.value.slug}-${latest.version}.zip`);
    toast.show(`已下载 ${project.value.name} ${formatVersionLabel(latest.version)}`);
  } catch (error) {
    toast.show(formatErrorMessage(error, '下载最新版本失败'), 'danger');
  } finally {
    downloadingLatest.value = false;
  }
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
      await projectsApi.createGroup(projectId.value, { name });
      toast.show(`已新建分组「${name}」`);
    } else if (activeGroupId.value !== '__all__' && activeGroupId.value !== '__ungrouped__') {
      await projectsApi.renameGroup(projectId.value, activeGroupId.value, { name });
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

function onGlobalKeydown(event: KeyboardEvent): void {
  if (
    activeTab.value === 'draft' &&
    !creatorOpen.value &&
    activeIconId.value &&
    !multiSelect.value
  ) {
    if (shouldCloseOverlayOnEscape(event, 'drawer')) {
      handleCloseInspector(true);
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
  unregisterGuard?.();
  window.removeEventListener('keydown', onGlobalKeydown);
  window.removeEventListener('beforeunload', onBeforeUnload);
});
</script>

<template>
  <div class="wb-shell">
    <!-- Row 1: Breadcrumb + Project Switcher + Status | Contextual Actions -->
    <header class="wb-bar">
      <div class="wb-bar-left">
        <button type="button" class="btn btn-flat wb-crumb" @click="goProjectsList">
          <AppIcon name="back" :size="14" />
          <span>项目管理</span>
        </button>
        <span class="wb-sep" aria-hidden="true">/</span>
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

      <div class="wb-bar-right">
        <template v-if="creatorOpen">
          <button
            type="button"
            class="btn btn-flat"
            data-testid="wb-creator-back-btn"
            @click="requestCloseCreator"
          >
            <AppIcon name="back" :size="14" />
            <span>返回图标草稿</span>
          </button>
        </template>

        <template v-else>
          <button
            ref="moreAnchor"
            type="button"
            class="btn btn-flat"
            aria-label="项目更多操作"
            aria-haspopup="menu"
            :aria-expanded="moreOpen"
            @click="moreOpen = !moreOpen"
          >
            <span>更多</span>
            <AppIcon name="chevron-down" :size="12" />
          </button>

          <button
            v-if="editable && activeTab === 'draft'"
            type="button"
            class="btn"
            data-testid="wb-add-icon-btn"
            @click="openCreator('add', 'ai')"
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
        </template>
      </div>
    </header>

    <!-- Row 2: Full-width Subtabs with FLIP 3px Sliding Indicator -->
    <nav
      v-if="!creatorOpen"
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
        图标草稿 ({{ icons.length }})
      </button>
      <button
        type="button"
        class="subtab"
        :class="{ active: activeTab === 'versions' }"
        @click="navigateTab('versions')"
      >
        版本管理 ({{ releases.length }})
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

    <!-- Workbench Header More Popover -->
    <NearPopover
      :open="moreOpen"
      :anchor-el="moreAnchor"
      :width="220"
      role="menu"
      aria-label="工作台更多操作"
      @close="moreOpen = false"
    >
      <button
        v-if="project && project.releaseCount > 0"
        type="button"
        class="pop-item"
        role="menuitem"
        @click="
          () => {
            const pid = project?.id;
            moreOpen = false;
            if (!pid) return;
            runWithUnsavedGuard(() => {
              bypassRouteGuard = true;
              router.push(`/use/${pid}`).finally(() => (bypassRouteGuard = false));
            });
          }
        "
      >
        <span>查看已发布版本</span>
        <AppIcon name="external" :size="13" />
      </button>

      <button
        v-if="project && project.releaseCount > 0"
        type="button"
        class="pop-item"
        role="menuitem"
        :disabled="downloadingLatest"
        @click="downloadLatestZip"
      >
        <span>{{ downloadingLatest ? '下载中...' : '下载最新 ZIP' }}</span>
        <AppIcon name="download" :size="13" />
      </button>

      <button
        type="button"
        class="pop-item"
        role="menuitem"
        @click="
          moreOpen = false;
          navigateTab('versions');
        "
      >
        <span>版本管理</span>
        <AppIcon name="layers" :size="13" />
      </button>

      <button
        v-if="editable"
        type="button"
        class="pop-item"
        role="menuitem"
        @click="
          moreOpen = false;
          groupModalMode = 'create';
          groupNameInput = '';
          groupModalError = '';
          groupModalOpen = true;
        "
      >
        <span>新建分组</span>
        <AppIcon name="plus" :size="13" />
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
      <!-- Inline Creator Mode (Add / Edit) -->
      <InlineCreatorView
        v-if="activeTab === 'draft' && creatorOpen"
        :key="project.id"
        ref="creatorRef"
        :project="project"
        :groups="groups"
        :existing-icons="icons"
        :mode="creatorMode"
        :initial-tab="creatorInitialTab"
        :target-icon="creatorTargetIcon"
        :default-group-id="
          activeGroupId !== '__all__' && activeGroupId !== '__ungrouped__' ? activeGroupId : null
        "
        @close="requestCloseCreator"
        @saved="closeCreator(true)"
        @refresh="loadIcons"
      />

      <!-- Draft Specimen Wall + Non-modal Right Inspector -->
      <div v-else-if="activeTab === 'draft'" class="wb-draft-split">
        <div class="wb-draft-main">
          <div class="wb-draft-toolbar">
            <div class="wb-group-tabs" role="tablist" aria-label="分组筛选">
              <button
                type="button"
                role="tab"
                :aria-selected="activeGroupId === '__all__'"
                class="wb-group-tab"
                :class="{ active: activeGroupId === '__all__' }"
                @click="activeGroupId = '__all__'"
              >
                全部 ({{ icons.length }})
              </button>
              <button
                v-for="group in groups"
                :key="group.id"
                type="button"
                role="tab"
                :aria-selected="activeGroupId === group.id"
                class="wb-group-tab"
                :class="{ active: activeGroupId === group.id }"
                @click="activeGroupId = group.id"
              >
                {{ group.name }} ({{ group.iconCount }})
              </button>
              <button
                v-if="ungroupedCount > 0"
                type="button"
                role="tab"
                :aria-selected="activeGroupId === '__ungrouped__'"
                class="wb-group-tab"
                :class="{ active: activeGroupId === '__ungrouped__' }"
                @click="activeGroupId = '__ungrouped__'"
              >
                未分组 ({{ ungroupedCount }})
              </button>
            </div>

            <div class="wb-tools-right">
              <div class="search-box wb-search">
                <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
                <input
                  v-model="search"
                  type="text"
                  class="input"
                  placeholder="搜索图标名称、标识或关键词"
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

              <div class="seg-filter" role="group" aria-label="预览底色">
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: specimenBg === 'light' }"
                  :aria-pressed="specimenBg === 'light'"
                  @click="specimenBg = 'light'"
                >
                  <span class="swatch-box swatch-light" aria-hidden="true" />
                  <span>浅底</span>
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: specimenBg === 'dark' }"
                  :aria-pressed="specimenBg === 'dark'"
                  @click="specimenBg = 'dark'"
                >
                  <span class="swatch-box swatch-dark" aria-hidden="true" />
                  <span>深底</span>
                </button>
              </div>

              <button
                type="button"
                class="btn"
                :class="{ 'btn-selected': multiSelect }"
                :aria-pressed="multiSelect"
                @click="toggleMultiSelect"
              >
                <AppIcon name="layers" :size="14" />
                <span>{{ multiSelect ? '退出多选' : '多选' }}</span>
              </button>
            </div>
          </div>

          <div ref="draftGridScrollRef" class="wb-grid-scroll">
            <div v-if="iconsLoading && icons.length === 0" class="wb-center-box">
              <span class="field-hint">正在加载草稿图标...</span>
            </div>
            <div v-else-if="specimenItems.length === 0" class="wb-center-box">
              <strong>{{ icons.length === 0 ? '草稿区暂无图标' : '未找到匹配的草稿图标' }}</strong>
              <p class="field-hint">
                {{
                  icons.length === 0
                    ? '点击上方「添加图标」，可通过 AI 创作、上传 SVG、外部图标库或从其他项目导入。'
                    : '尝试调整分组或清空搜索词。'
                }}
              </p>
              <button
                v-if="editable && icons.length === 0"
                type="button"
                class="btn btn-blue"
                @click="openCreator('add', 'ai')"
              >
                <AppIcon name="plus" :size="14" />
                <span>添加图标</span>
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
              :glyph-size="34"
              :editable="editable"
              :deleting-id="deletingIconId"
              :delete-error="deleteError"
              @select="handleSelectIcon"
              @toggle-check="toggleCheck"
              @delete-confirm="handleDeleteSingleIcon"
              @clear-delete-error="deleteError = ''"
            />
          </div>

          <InlineBatchCopyBar
            v-if="multiSelect"
            ref="batchBarRef"
            :source-project-id="projectId"
            :visible-count="visibleIds.length"
            :selected-visible-count="selectedVisibleCount"
            :all-visible-selected="allVisibleSelected"
            :some-visible-selected="someVisibleSelected"
            :selected-items="selectedBatchItems"
            :editable-draft="editable"
            :exporting="exportingSvg"
            :deleting="batchDeleting"
            :delete-error="batchDeleteError"
            @toggle-select-all="toggleSelectAllVisible"
            @exit-multi-select="
              multiSelect = false;
              selectedIds = [];
            "
            @add-to-basket="addSelectedToBasket"
            @export-svg="exportSelectedSvg"
            @batch-delete-confirm="executeBatchDelete"
            @clear-delete-error="batchDeleteError = ''"
            @copied="onBatchCopied"
          />
        </div>

        <IconInspectorPanel
          v-if="inspectorData && !multiSelect"
          ref="inspectorRef"
          :icon="inspectorData"
          :editable="editable"
          :specimen-bg="specimenBg"
          :save-state="saveState"
          :save-error="saveError"
          :in-basket="activeInBasket"
          :ai-enabled="aiEnabled"
          @update:specimen-bg="(val) => (specimenBg = val)"
          @close="handleCloseInspector(false)"
          @dirty-change="(d) => (inspectorDirty = d)"
          @save="saveInspectorPatch"
          @toggle-basket="toggleActiveBasket"
          @open-ai-adjust="openCreator('edit', 'ai-adjust', activeIcon)"
          @open-manual-adjust="openCreator('edit', 'manual', activeIcon)"
        />
      </div>

      <!-- Versions Panel -->
      <WorkbenchVersionsPanel
        v-else-if="activeTab === 'versions'"
        :project="project"
        :releases="releases"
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

    <!-- 3-branch Unsaved Leave Guard Modal -->
    <RModal
      :open="unsavedGuardOpen"
      title="有未保存的修改"
      size="sm"
      @close="guardStay"
    >
      <div class="guard-body">
        <div v-if="guardError" class="form-error" role="alert">{{ guardError }}</div>
        <p class="field-hint">
          {{
            creatorHasUnsaved
              ? '当前创作区仍有未入库的待处理内容或画布改动，离开后这些改动将丢失。'
              : '当前图标调整或项目设置存在未保存修改，离开后改动将丢失。请选择如何处理：'
          }}
        </p>
      </div>
      <template #footer>
        <RButton @click="guardStay">取消</RButton>
        <RButton @click="guardDiscardAndProceed">放弃修改</RButton>
        <RButton
          v-if="canSaveFromGuard"
          variant="primary"
          :disabled="guardBusy"
          @click="guardSaveAndProceed"
        >
          {{ guardBusy ? '保存中...' : guardError ? '重试并继续' : '保存后继续' }}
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
        <RInput v-model="groupNameInput" label="分组名称" placeholder="例如：导航、操作、状态" />
      </div>
      <template #footer>
        <RButton @click="groupModalOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="groupBusy" @click="submitGroupModal">
          {{ groupBusy ? '保存中...' : '确定' }}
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
}

.wb-bar {
  flex-shrink: 0;
  padding: 6px var(--pad);
  min-height: 52px;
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

.wb-crumb {
  color: var(--ink-2);
  padding-left: 4px;
}

.wb-sep {
  color: var(--ink-3);
  font-size: 13px;
}

.wb-switcher-btn {
  max-width: 240px;
}

.wb-proj-name {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 15px;
  font-weight: 700;
}

.wb-tabs {
  flex-shrink: 0;
  padding: 0 var(--pad);
  background: var(--bg);
}

.wb-dirty-badge {
  margin-left: 6px;
}

.switcher-list {
  max-height: 280px;
  overflow-y: auto;
}

.wb-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.wb-draft-split {
  flex: 1;
  min-height: 0;
  display: flex;
}

.wb-draft-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.wb-draft-toolbar {
  flex-shrink: 0;
  padding: 0 var(--pad);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.wb-group-tabs {
  display: flex;
  align-items: center;
  gap: 16px;
  overflow-x: auto;
  scrollbar-width: none;
}

.wb-group-tab {
  position: relative;
  height: 44px;
  padding: 0 2px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-2);
  white-space: nowrap;
  border-bottom: 2px solid transparent;
  transition: color 0.14s ease, border-color 0.14s ease;
}

.wb-group-tab:hover {
  color: var(--ink);
}

.wb-group-tab.active {
  color: var(--accent);
  font-weight: 600;
  border-bottom-color: var(--accent);
}

.wb-tools-right {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  flex-wrap: wrap;
}

.wb-search {
  width: 240px;
}

.swatch-box {
  width: 11px;
  height: 11px;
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

.wb-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0;
}

.wb-center-box {
  flex: 1;
  padding: 64px var(--pad);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
}

.guard-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

@media (max-width: 800px) {
  .wb-draft-split {
    flex-direction: column;
  }

  .wb-draft-split :deep(.inspector) {
    width: 100%;
    height: 52%;
    max-height: 52%;
    border-left: none;
    border-top: 1px solid var(--line);
  }
}

@media (max-height: 540px), (max-width: 600px) and (max-height: 720px) {
  .wb-shell,
  .wb-body,
  .wb-draft-split,
  .wb-draft-main {
    height: auto;
    min-height: unset;
  }

  .wb-grid-scroll {
    overflow: visible;
  }
}
</style>
