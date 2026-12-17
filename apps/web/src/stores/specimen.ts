import type { GroupItem, IconItem, ProjectSummary } from '@rinova/shared';
import { defineStore } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';

export type CellBackground = 'default' | 'white' | 'dark';

export const useSpecimenStore = defineStore('specimen', () => {
  const project = ref<ProjectSummary | null>(null);
  const groups = ref<GroupItem[]>([]);
  const ungroupedCount = ref(0);
  const icons = ref<IconItem[]>([]);
  const total = ref(0);
  const page = ref(1);
  const pageSize = ref(24);
  const totalPages = ref(0);
  const loading = ref(false);
  const loadingIcons = ref(false);
  const error = ref('');

  const query = ref('');
  const activeGroup = ref('all');
  const hoveredIconId = ref<string | null>(null);

  const preview = reactive({
    size: 36,
    fgColor: '',
    cellBg: 'default' as CellBackground,
  });

  const projectionIcon = computed<IconItem | null>(() => {
    if (icons.value.length === 0) {
      return null;
    }
    return icons.value.find((icon) => icon.id === hoveredIconId.value) ?? icons.value[0] ?? null;
  });

  const hasActiveFilter = computed(() => query.value.trim() !== '' || activeGroup.value !== 'all');

  let iconRequestSeq = 0;

  function resetForProject(): void {
    groups.value = [];
    ungroupedCount.value = 0;
    icons.value = [];
    total.value = 0;
    page.value = 1;
    totalPages.value = 0;
    query.value = '';
    activeGroup.value = 'all';
    hoveredIconId.value = null;
    error.value = '';
  }

  async function fetchProject(projectId: string): Promise<void> {
    const response = await projectsApi.get(projectId);
    project.value = response.project;
  }

  async function fetchGroups(projectId: string): Promise<void> {
    const response = await projectsApi.listGroups(projectId);
    groups.value = response.groups;
    ungroupedCount.value = response.ungroupedCount;
    if (
      activeGroup.value !== 'all' &&
      activeGroup.value !== 'ungrouped' &&
      !groups.value.some((group) => group.id === activeGroup.value)
    ) {
      activeGroup.value = 'all';
    }
  }

  async function fetchIcons(projectId: string): Promise<void> {
    const seq = iconRequestSeq + 1;
    iconRequestSeq = seq;
    loadingIcons.value = true;
    try {
      const response = await projectsApi.listIcons(projectId, {
        q: query.value.trim() || undefined,
        groupId: activeGroup.value === 'all' ? undefined : activeGroup.value,
        page: page.value,
        pageSize: pageSize.value,
      });
      if (seq !== iconRequestSeq) {
        return;
      }
      if (response.totalPages > 0 && response.page > response.totalPages) {
        page.value = response.totalPages;
        await fetchIcons(projectId);
        return;
      }
      icons.value = response.icons;
      total.value = response.total;
      page.value = response.page;
      pageSize.value = response.pageSize;
      totalPages.value = response.totalPages;
      if (!icons.value.some((icon) => icon.id === hoveredIconId.value)) {
        hoveredIconId.value = icons.value[0]?.id ?? null;
      }
    } catch (caught) {
      if (seq === iconRequestSeq) {
        error.value = caught instanceof ApiError ? caught.message : '加载图标失败';
      }
    } finally {
      if (seq === iconRequestSeq) {
        loadingIcons.value = false;
      }
    }
  }

  async function load(projectId: string): Promise<void> {
    resetForProject();
    loading.value = true;
    try {
      await Promise.all([fetchProject(projectId), fetchGroups(projectId), fetchIcons(projectId)]);
    } catch (caught) {
      error.value = caught instanceof ApiError ? caught.message : '加载项目失败';
    } finally {
      loading.value = false;
    }
  }

  async function refreshAll(projectId: string): Promise<void> {
    try {
      await Promise.all([fetchProject(projectId), fetchGroups(projectId)]);
      await fetchIcons(projectId);
    } catch (caught) {
      error.value = caught instanceof ApiError ? caught.message : '刷新项目失败';
    }
  }

  async function refreshAfterImport(projectId: string): Promise<void> {
    query.value = '';
    activeGroup.value = 'all';
    page.value = 1;
    await refreshAll(projectId);
  }

  function setHoveredIcon(iconId: string | null): void {
    hoveredIconId.value = iconId;
  }

  function setProject(nextProject: ProjectSummary): void {
    project.value = nextProject;
  }

  function applyIconUpdate(nextIcon: IconItem): void {
    const index = icons.value.findIndex((icon) => icon.id === nextIcon.id);
    if (index >= 0) {
      icons.value[index] = nextIcon;
    }
  }

  function removeIcon(iconId: string): void {
    icons.value = icons.value.filter((icon) => icon.id !== iconId);
    total.value = Math.max(0, total.value - 1);
    if (hoveredIconId.value === iconId) {
      hoveredIconId.value = icons.value[0]?.id ?? null;
    }
  }

  function clearFilters(): void {
    query.value = '';
    activeGroup.value = 'all';
    page.value = 1;
  }

  return {
    project,
    groups,
    ungroupedCount,
    icons,
    total,
    page,
    pageSize,
    totalPages,
    loading,
    loadingIcons,
    error,
    query,
    activeGroup,
    hoveredIconId,
    preview,
    projectionIcon,
    hasActiveFilter,
    load,
    fetchProject,
    fetchGroups,
    fetchIcons,
    refreshAll,
    refreshAfterImport,
    setHoveredIcon,
    setProject,
    applyIconUpdate,
    removeIcon,
    clearFilters,
  };
});
