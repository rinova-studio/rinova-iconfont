<script setup lang="ts">
import {
  createGroupSchema,
  type IconItem,
  type IconSelection,
  type ProjectSummary,
  type ReleaseDetail,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import BatchAddKeywordsModal from '../components/workbench/BatchAddKeywordsModal.vue';
import BatchBar from '../components/workbench/BatchBar.vue';
import BatchDeleteModal from '../components/workbench/BatchDeleteModal.vue';
import BatchDownloadModal from '../components/workbench/BatchDownloadModal.vue';
import BatchMonochromeModal from '../components/workbench/BatchMonochromeModal.vue';
import BatchMoveGroupModal from '../components/workbench/BatchMoveGroupModal.vue';
import FontConfigModal from '../components/workbench/FontConfigModal.vue';
import IconDrawer from '../components/workbench/IconDrawer.vue';
import ImportSvgModal from '../components/workbench/ImportSvgModal.vue';
import PublishWizardModal from '../components/workbench/PublishWizardModal.vue';
import { useAuthStore } from '../stores/auth';
import { useProjectsStore } from '../stores/projects';
import { useSelectionStore } from '../stores/selection';
import { useSpecimenStore, type CellBackground } from '../stores/specimen';
import { useToastStore } from '../stores/toast';
import { formatDateTime, formatUnicode } from '../utils/format';
import { getIconPreview } from '../utils/preview';
import {
  archiveActionBlockedReason,
  canManageProjectArchive,
  mapProjectActionError,
} from '../utils/project-admin';

const route = useRoute();
const router = useRouter();
const store = useSpecimenStore();
const selection = useSelectionStore();
const toast = useToastStore();
const auth = useAuthStore();
const projectsStore = useProjectsStore();

const projectId = computed(() => String(route.params.projectId ?? ''));
const project = computed(() => store.project);
const isEditable = computed(() => project.value?.status === 'active');

type BatchModalKind = 'move' | 'keywords' | 'delete' | 'monochrome' | 'download';

const batchModal = ref<BatchModalKind | null>(null);
const batchSelection = ref<IconSelection | null>(null);
const batchSelectedCount = ref(0);

let searchTimer: ReturnType<typeof setTimeout> | undefined;

function reloadIcons(): void {
  void store.fetchIcons(projectId.value);
}

function selectGroup(value: string): void {
  if (store.activeGroup === value) {
    return;
  }
  store.activeGroup = value;
  store.page = 1;
  reloadIcons();
}

function clearSearch(): void {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  store.query = '';
  store.page = 1;
  reloadIcons();
}

function clearFiltersAndReload(): void {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  store.clearFilters();
  reloadIcons();
}

function goToPage(target: number): void {
  if (target < 1 || target > store.totalPages || store.loadingIcons) {
    return;
  }
  store.page = target;
  reloadIcons();
}

watch(
  () => store.query,
  () => {
    if (searchTimer) {
      clearTimeout(searchTimer);
    }
    searchTimer = setTimeout(() => {
      store.page = 1;
      reloadIcons();
    }, 250);
  },
);

let latestVersionSeq = 0;
const latestVersion = ref<string | null>(null);
const publishOpen = ref(false);
const canPublish = computed(
  () => project.value?.status === 'active' && !project.value.isPublishing,
);
const publishDisabledReason = computed(() => {
  if (!project.value) {
    return '项目尚未加载';
  }
  if (project.value.status === 'archived') {
    return '项目已归档（只读），解除归档后方可发布新版本';
  }
  if (project.value.isPublishing) {
    return '项目正在发布中，请稍后刷新再试';
  }
  return '';
});

async function loadLatestVersion(): Promise<void> {
  const seq = ++latestVersionSeq;
  const id = projectId.value;
  if (!id) {
    latestVersion.value = null;
    return;
  }
  try {
    const response = await projectsApi.listReleases(id);
    if (seq !== latestVersionSeq) {
      return;
    }
    latestVersion.value = response.releases[0]?.version ?? null;
  } catch {
    if (seq === latestVersionSeq) {
      latestVersion.value = null;
    }
  }
}

function openPublish(): void {
  if (!project.value) {
    return;
  }
  if (!canPublish.value) {
    toast.show(publishDisabledReason.value, 'danger');
    return;
  }
  publishOpen.value = true;
}

async function onPublished(release: ReleaseDetail): Promise<void> {
  latestVersion.value = release.version;
  await store.refreshAll(projectId.value);
  await loadLatestVersion();
}

onMounted(() => {
  selection.resetAll();
  void store.load(projectId.value);
  void loadLatestVersion();
});

watch(projectId, (next, previous) => {
  if (next && next !== previous) {
    selection.resetAll();
    batchModal.value = null;
    batchSelection.value = null;
    publishOpen.value = false;
    latestVersion.value = null;
    void store.load(next);
    void loadLatestVersion();
  }
});

watch(
  () => [store.query, store.activeGroup] as const,
  ([q, groupId]) => {
    selection.syncContext({ q, groupId });
  },
);

watch(
  () => store.total,
  (total) => {
    selection.setTotal(total);
  },
);

onBeforeUnmount(() => {
  latestVersionSeq += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  selection.resetAll();
});

const activeGroupObject = computed(
  () => store.groups.find((group) => group.id === store.activeGroup) ?? null,
);

function groupName(icon: IconItem): string {
  if (!icon.groupId) {
    return '未分组';
  }
  return store.groups.find((group) => group.id === icon.groupId)?.name ?? '未分组';
}

function sourceLabel(icon: IconItem): string {
  if (icon.sourceMeta.kind === 'paste') {
    return '粘贴源码';
  }
  if (icon.sourceMeta.kind === 'local_file') {
    return `本地 · ${icon.sourceMeta.sourceName}`;
  }
  return icon.sourceMeta.sourceName;
}

function cellBackgroundClass(): string {
  if (store.preview.cellBg === 'white') {
    return 'bg-white';
  }
  if (store.preview.cellBg === 'dark') {
    return 'bg-dark';
  }
  return '';
}

const swatchBackground = computed(() => store.preview.fgColor || 'var(--ink)');

function cycleForeground(): void {
  const options = ['', '#0038FF', '#D92626'];
  const index = options.indexOf(store.preview.fgColor);
  store.preview.fgColor = options[(index + 1) % options.length] ?? '';
}

function cycleBackground(): void {
  const order: CellBackground[] = ['default', 'white', 'dark'];
  const index = order.indexOf(store.preview.cellBg);
  store.preview.cellBg = order[(index + 1) % order.length] ?? 'default';
}

const importOpen = ref(false);
const defaultImportGroupId = computed(() =>
  store.activeGroup !== 'all' && store.activeGroup !== 'ungrouped' ? store.activeGroup : '',
);

function openImport(): void {
  if (isEditable.value) {
    importOpen.value = true;
  }
}

async function onImported(icons: IconItem[]): Promise<void> {
  selection.resetAll();
  await store.refreshAfterImport(projectId.value);
  const last = icons[icons.length - 1];
  if (last) {
    store.setHoveredIcon(last.id);
  }
}

const drawerIconId = ref<string | null>(null);

function openDrawer(icon: IconItem): void {
  drawerIconId.value = icon.id;
}

function onCellActivate(icon: IconItem): void {
  if (selection.selectMode) {
    selection.toggle(icon.id);
    return;
  }
  openDrawer(icon);
}

function openBatchModal(kind: BatchModalKind): void {
  const payload = selection.toSelection();
  if (!payload) {
    return;
  }
  batchSelection.value = payload;
  batchSelectedCount.value = selection.selectedCount;
  batchModal.value = kind;
}

function closeBatchModal(): void {
  batchModal.value = null;
  batchSelection.value = null;
}

async function onBatchApplied(): Promise<void> {
  selection.clear();
  await store.refreshAll(projectId.value);
}

function selectAllIcons(): void {
  selection.selectAll(store.total);
}

function invertSelection(): void {
  selection.invert(store.total);
}

function exitSelectMode(): void {
  closeBatchModal();
  selection.exitSelectMode();
}

async function onDrawerUpdated(icon: IconItem): Promise<void> {
  store.applyIconUpdate(icon);
  await store.refreshAll(projectId.value);
}

function onDrawerDeleted(iconId: string): void {
  store.removeIcon(iconId);
  drawerIconId.value = null;
  void store.refreshAll(projectId.value);
}

const fontConfigOpen = ref(false);

function openFontConfig(): void {
  if (!project.value) {
    return;
  }
  if (!isEditable.value) {
    toast.show('项目已归档（只读），解除归档后方可修改字体配置', 'danger');
    return;
  }
  fontConfigOpen.value = true;
}

function onFontConfigSaved(updatedProject: ProjectSummary): void {
  store.setProject(updatedProject);
  fontConfigOpen.value = false;
}

const unarchiveBusy = ref(false);
const canUnarchive = computed(() =>
  project.value ? canManageProjectArchive(project.value, auth.user) : false,
);
const unarchiveBlockedReason = computed(() =>
  project.value ? archiveActionBlockedReason(project.value) : '',
);

async function handleUnarchive(): Promise<void> {
  if (!project.value || unarchiveBusy.value) {
    return;
  }
  const blocked = archiveActionBlockedReason(project.value);
  if (blocked) {
    toast.show(blocked, 'danger');
    return;
  }
  unarchiveBusy.value = true;
  try {
    const response = await projectsApi.unarchiveProject(projectId.value);
    store.setProject(response.project);
    projectsStore.syncProject(response.project);
    toast.show('已解除归档，恢复可编辑状态');
  } catch (caught) {
    toast.show(mapProjectActionError(caught, '解除归档失败，请稍后重试'), 'danger');
    if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
      await store.refreshAll(projectId.value);
    }
  } finally {
    unarchiveBusy.value = false;
  }
}

watch(
  () => store.project,
  (next) => {
    if (next) {
      projectsStore.syncProject(next);
    }
  },
);

const projectionGlyph = computed(() =>
  store.projectionIcon ? getIconPreview(store.projectionIcon) : null,
);

function glyphFor(icon: IconItem) {
  return getIconPreview(icon);
}

const groupModalOpen = ref(false);
const groupNameInput = ref('');
const groupError = ref('');
const groupBusy = ref(false);

function openGroupModal(): void {
  groupNameInput.value = '';
  groupError.value = '';
  groupModalOpen.value = true;
}

async function submitGroup(): Promise<void> {
  groupError.value = '';
  const parsed = createGroupSchema.safeParse({ name: groupNameInput.value });
  if (!parsed.success) {
    groupError.value = parsed.error.issues[0]?.message ?? '请检查分组名称';
    return;
  }
  groupBusy.value = true;
  try {
    const response = await projectsApi.createGroup(projectId.value, parsed.data);
    groupModalOpen.value = false;
    toast.show(`已新建分组「${response.group.name}」`);
    await Promise.all([
      store.fetchProject(projectId.value),
      store.fetchGroups(projectId.value),
    ]);
  } catch (caught) {
    groupError.value = caught instanceof ApiError ? caught.message : '创建分组失败，请稍后重试';
  } finally {
    groupBusy.value = false;
  }
}

const deleteGroupOpen = ref(false);
const deleteGroupBusy = ref(false);

function askDeleteGroup(): void {
  if (activeGroupObject.value) {
    deleteGroupOpen.value = true;
  }
}

async function confirmDeleteGroup(): Promise<void> {
  const target = activeGroupObject.value;
  if (!target) {
    return;
  }
  deleteGroupBusy.value = true;
  try {
    await projectsApi.deleteGroup(projectId.value, target.id);
    deleteGroupOpen.value = false;
    toast.show(`已删除分组「${target.name}」，组内图标已移至「未分组」`);
    store.activeGroup = 'all';
    store.page = 1;
    await store.refreshAll(projectId.value);
  } catch (caught) {
    toast.show(caught instanceof ApiError ? caught.message : '删除分组失败，请稍后重试', 'danger');
  } finally {
    deleteGroupBusy.value = false;
  }
}
</script>

<template>
  <div class="workbench">
    <div v-if="!project && store.loading" class="page-pad mono loading-line">LOADING PROJECT...</div>

    <div v-else-if="!project" class="page-pad">
      <div class="card-box empty-box">
        <div class="mono empty-kicker">PROJECT UNAVAILABLE</div>
        <div class="empty-title">{{ store.error || '项目不存在' }}</div>
        <RButton variant="primary" @click="router.push('/projects')">返回项目索引</RButton>
      </div>
    </div>

    <template v-else>
      <div v-if="project.status === 'archived'" class="archive-banner" role="status">
        <span class="archive-banner-text">
          ARCHIVED · 「{{ project.name }}」已归档（只读模式）：全体成员可查看与下载历史 ZIP，不可修改草稿或发布。
        </span>
        <RButton
          v-if="canUnarchive"
          size="sm"
          :disabled="unarchiveBusy || Boolean(unarchiveBlockedReason)"
          :title="unarchiveBlockedReason || '解除归档后恢复编辑与发布'"
          @click="handleUnarchive"
        >
          {{ unarchiveBusy ? 'UNARCHIVING...' : '解除归档' }}
        </RButton>
      </div>

      <section class="editorial-band">
        <div class="ed-left">
          <div class="ed-kicker">
            <span>{{ project.slug.toUpperCase() }} · 共享草稿</span>
            <span>
              {{
                latestVersion
                  ? `最新 ${latestVersion}`
                  : project.latestReleaseId
                    ? '已发布'
                    : '未发布'
              }}
              · DRAFT REV {{ project.draftRevision }}
            </span>
          </div>
          <div>
            <h1 class="ed-h1">
              {{ project.name }}<span>.</span><br />
              Glyph Specimen
            </h1>
          </div>
          <div class="ed-bottom">
            <p class="ed-desc">
              悬停下方任意图元即可在右侧实时 96px 投影检视；拖入一个或多个 SVG 文件或粘贴源码，经安全净化后加入共享草稿；点击任意图标可滑出右侧制图抽屉。
            </p>
            <div class="ed-actions">
              <RButton variant="primary" :disabled="!isEditable" @click="openImport">
                + IMPORT SVG
              </RButton>
              <RButton
                @click="router.push({ path: '/library', query: { projectId: projectId } })"
              >
                ICONIFY LIBRARY
              </RButton>
              <RButton
                :disabled="!isEditable"
                :title="!isEditable ? '项目已归档（只读），解除归档后方可修改字体配置' : '字体生成配置'"
                @click="openFontConfig"
              >
                FONT CONFIG
              </RButton>
              <RButton
                variant="primary"
                :disabled="!canPublish"
                :title="publishDisabledReason || '发布新版本'"
                @click="openPublish"
              >
                PUBLISH
              </RButton>
              <span v-if="project.status === 'archived'" class="mono publish-note">
                ARCHIVED · 只读，不可发布
              </span>
              <span v-else-if="project.isPublishing" class="mono publish-note">
                发布中 · 暂不可重复发布
              </span>
            </div>
          </div>
        </div>

        <div class="ed-right">
          <div class="proj-top">
            <span>LIVE PROJECTION · 96PX</span>
            <span v-if="store.projectionIcon">
              {{ formatUnicode(store.projectionIcon.unicode) }} ·
              {{ sourceLabel(store.projectionIcon) }}
            </span>
            <span v-else>—</span>
          </div>
          <div class="proj-stage">
            <div class="proj-cross-h"></div>
            <div class="proj-cross-v"></div>
            <div v-if="store.projectionIcon && projectionGlyph" class="proj-glyph-wrap">
              <SvgGlyph
                :svg="projectionGlyph.svg"
                :preserve-color="projectionGlyph.preserveColor"
                :color="projectionGlyph.preserveColor ? null : store.preview.fgColor || null"
              />
            </div>
            <span v-else class="mono proj-empty">NO GLYPHS</span>
          </div>
          <div class="proj-foot">
            <span class="proj-foot-left mono">
              <template v-if="store.projectionIcon">
                .{{ project.fontConfig.prefix }}{{ store.projectionIcon.slug }}
              </template>
              <template v-else>—</template>
            </span>
            <span v-if="store.projectionIcon" class="proj-foot-right mono">
              {{ store.projectionIcon.displayName || store.projectionIcon.slug }} ·
              {{ store.projectionIcon.updatedByName ?? '未知' }} ·
              {{ formatDateTime(store.projectionIcon.updatedAt) }}
            </span>
          </div>
        </div>
      </section>

      <div class="ruler">
        <div class="ruler-groups">
          <button
            class="r-tab"
            :class="{ active: store.activeGroup === 'all' }"
            type="button"
            @click="selectGroup('all')"
          >
            全部 ({{ project.iconCount }})
          </button>
          <button
            v-for="group in store.groups"
            :key="group.id"
            class="r-tab"
            :class="{ active: store.activeGroup === group.id }"
            type="button"
            @click="selectGroup(group.id)"
          >
            {{ group.name }} ({{ group.iconCount }})
          </button>
          <button
            class="r-tab"
            :class="{ active: store.activeGroup === 'ungrouped' }"
            type="button"
            @click="selectGroup('ungrouped')"
          >
            未分组 ({{ store.ungroupedCount }})
          </button>
          <RButton v-if="isEditable" size="sm" @click="openGroupModal">+ 分组</RButton>
          <RButton
            v-if="isEditable && activeGroupObject"
            size="sm"
            variant="danger"
            @click="askDeleteGroup"
          >
            删此组
          </RButton>
        </div>

        <div class="ruler-tools">
          <input
            v-model="store.query"
            class="r-search"
            placeholder="标识 / 名称 / 关键词 / Unicode"
            aria-label="搜索图标"
          />
          <button v-if="store.query" class="btn btn-sm" type="button" @click="clearSearch">
            清空
          </button>
          <span class="mono tool-label">{{ store.preview.size }}PX</span>
          <input
            v-model.number="store.preview.size"
            class="size-range"
            type="range"
            min="20"
            max="54"
            aria-label="预览字号"
          />
          <button
            class="swatch"
            type="button"
            title="切换预览前景色"
            aria-label="切换预览前景色"
            :style="{ background: swatchBackground }"
            @click="cycleForeground"
          ></button>
          <RButton size="sm" @click="cycleBackground">
            BG:{{ store.preview.cellBg.toUpperCase() }}
          </RButton>
          <RButton
            size="sm"
            :variant="selection.selectMode ? 'primary' : 'default'"
            :aria-pressed="selection.selectMode ? 'true' : 'false'"
            @click="selection.toggleSelectMode()"
          >
            {{ selection.selectMode ? '完成多选' : '多选' }}
          </RButton>
        </div>
      </div>

      <div v-if="store.icons.length === 0 && store.loadingIcons" class="page-pad matrix-empty mono">
        LOADING GLYPHS...
      </div>
      <div v-else-if="store.icons.length === 0" class="page-pad matrix-empty">
        <template v-if="store.hasActiveFilter">
          <div class="mono empty-kicker">NO MATCHING GLYPHS</div>
          <p class="field-hint">当前分组或搜索条件下没有图标。</p>
          <RButton @click="clearFiltersAndReload">清空筛选恢复全部</RButton>
        </template>
        <template v-else>
          <div class="mono empty-kicker">NO GLYPHS YET</div>
          <p class="field-hint">项目草稿还是空的，导入单枚 SVG 以开始维护图标。</p>
          <RButton v-if="isEditable" variant="primary" @click="openImport">
            + IMPORT SVG
          </RButton>
        </template>
      </div>

      <template v-else>
        <section class="matrix" aria-label="字形矩阵">
          <div
            v-for="icon in store.icons"
            :key="icon.id"
            class="cell"
            :class="[
              cellBackgroundClass(),
              {
                selected: selection.selectMode && selection.isSelected(icon.id),
                'select-mode': selection.selectMode,
              },
            ]"
            role="button"
            tabindex="0"
            :aria-label="
              selection.selectMode
                ? `${selection.isSelected(icon.id) ? '取消选择图标' : '选择图标'} ${icon.displayName || icon.slug}`
                : `编辑图标 ${icon.displayName || icon.slug}`
            "
            :aria-pressed="selection.selectMode ? (selection.isSelected(icon.id) ? 'true' : 'false') : undefined"
            @mouseenter="store.setHoveredIcon(icon.id)"
            @click="onCellActivate(icon)"
            @keydown.enter="onCellActivate(icon)"
            @keydown.space.prevent="onCellActivate(icon)"
          >
            <div class="cell-top">
              <span
                >{{ selection.selectMode ? (selection.isSelected(icon.id) ? '■ ' : '□ ') : ''
                }}{{ formatUnicode(icon.unicode) }}</span
              >
              <span>{{ icon.mode === 'svg-only' ? 'SVG ONLY' : groupName(icon) }}</span>
            </div>
            <div class="cell-mid">
              <div
                class="cell-glyph"
                :style="{ width: `${store.preview.size}px`, height: `${store.preview.size}px` }"
              >
                <SvgGlyph
                  :svg="glyphFor(icon).svg"
                  :preserve-color="glyphFor(icon).preserveColor"
                  :color="glyphFor(icon).preserveColor ? null : store.preview.fgColor || null"
                />
              </div>
            </div>
            <div class="cell-foot">
              <span class="cell-name">{{ icon.displayName || icon.slug }}</span>
              <span class="cell-slug">{{ icon.slug }}</span>
            </div>
          </div>
        </section>

        <div v-if="store.totalPages > 1" class="pagination">
          <RButton
            size="sm"
            :disabled="store.page <= 1 || store.loadingIcons"
            @click="goToPage(store.page - 1)"
          >
            ← 上一页
          </RButton>
          <span class="mono pagination-info">
            第 {{ store.page }} / {{ store.totalPages }} 页 · 共 {{ store.total }} 枚
          </span>
          <RButton
            size="sm"
            :disabled="store.page >= store.totalPages || store.loadingIcons"
            @click="goToPage(store.page + 1)"
          >
            下一页 →
          </RButton>
        </div>
      </template>

      <BatchBar
        v-if="selection.selectMode && selection.selectedCount > 0"
        :selected-count="selection.selectedCount"
        :total-count="store.total"
        :editable="isEditable"
        @select-all="selectAllIcons"
        @invert="invertSelection"
        @download="openBatchModal('download')"
        @move="openBatchModal('move')"
        @monochrome="openBatchModal('monochrome')"
        @keywords="openBatchModal('keywords')"
        @delete="openBatchModal('delete')"
        @exit="exitSelectMode"
      />

      <BatchMoveGroupModal
        v-if="batchSelection && batchModal === 'move'"
        :open="true"
        :project-id="projectId"
        :selection="batchSelection"
        :selected-count="batchSelectedCount"
        :groups="store.groups"
        @close="closeBatchModal"
        @applied="onBatchApplied"
      />
      <BatchAddKeywordsModal
        v-if="batchSelection && batchModal === 'keywords'"
        :open="true"
        :project-id="projectId"
        :selection="batchSelection"
        :selected-count="batchSelectedCount"
        @close="closeBatchModal"
        @applied="onBatchApplied"
      />
      <BatchDeleteModal
        v-if="batchSelection && batchModal === 'delete'"
        :open="true"
        :project-id="projectId"
        :selection="batchSelection"
        :selected-count="batchSelectedCount"
        @close="closeBatchModal"
        @applied="onBatchApplied"
      />
      <BatchMonochromeModal
        v-if="batchSelection && batchModal === 'monochrome'"
        :open="true"
        :project-id="projectId"
        :selection="batchSelection"
        :selected-count="batchSelectedCount"
        @close="closeBatchModal"
        @applied="onBatchApplied"
      />
      <BatchDownloadModal
        v-if="batchSelection && batchModal === 'download'"
        :open="true"
        :project-id="projectId"
        :project-slug="project.slug"
        :selection="batchSelection"
        :selected-count="batchSelectedCount"
        @close="closeBatchModal"
      />

      <ImportSvgModal
        :open="importOpen"
        :project-id="projectId"
        :groups="store.groups"
        :default-group-id="defaultImportGroupId"
        @close="importOpen = false"
        @imported="onImported"
      />

      <FontConfigModal
        :open="fontConfigOpen"
        :project-id="projectId"
        :project="project"
        @close="fontConfigOpen = false"
        @saved="onFontConfigSaved"
      />

      <PublishWizardModal
        :open="publishOpen"
        :project-id="projectId"
        :project="project"
        @close="publishOpen = false"
        @published="onPublished"
      />

      <IconDrawer
        :open="drawerIconId !== null"
        :project-id="projectId"
        :icon-id="drawerIconId"
        :project="project"
        :groups="store.groups"
        @close="drawerIconId = null"
        @updated="onDrawerUpdated"
        @deleted="onDrawerDeleted"
      />

      <RModal :open="groupModalOpen" title="新建图标分组" size="sm" @close="groupModalOpen = false">
        <form class="modal-form" novalidate @submit.prevent="submitGroup">
          <RInput
            v-model="groupNameInput"
            label="分组名称"
            placeholder="例如：表单、数据、媒体"
            autocomplete="off"
            autofocus
            :error="groupError"
          />
          <p class="field-hint">
            每个图标最多属于一个分组；分组仅用于管理，不影响 Class、Unicode 或发布结构。
          </p>
        </form>
        <template #footer>
          <RButton :disabled="groupBusy" @click="groupModalOpen = false">取消</RButton>
          <RButton variant="primary" :disabled="groupBusy" @click="submitGroup">
            {{ groupBusy ? 'CREATING...' : '创建' }}
          </RButton>
        </template>
      </RModal>

      <RModal :open="deleteGroupOpen" title="删除图标分组" size="sm" @close="deleteGroupOpen = false">
        <p class="confirm-text">
          确定删除分组「{{ activeGroupObject?.name }}」？组内
          {{ activeGroupObject?.iconCount ?? 0 }}
          枚图标将自动移至「未分组」，不影响 Class、Unicode 与发布结构。
        </p>
        <template #footer>
          <RButton :disabled="deleteGroupBusy" @click="deleteGroupOpen = false">取消</RButton>
          <RButton variant="danger" :disabled="deleteGroupBusy" @click="confirmDeleteGroup">
            {{ deleteGroupBusy ? 'DELETING...' : '删除分组' }}
          </RButton>
        </template>
      </RModal>
    </template>
  </div>
</template>

<style scoped>
.workbench {
  min-height: calc(100vh - 54px);
}

.archive-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 9px 32px;
  background: var(--bg-3);
  border-left: 4px solid var(--klein);
  border-bottom: 1px solid var(--line);
  font-family: var(--mono);
  font-size: 11px;
  color: var(--ink-2);
}

.archive-banner-text {
  line-height: 1.5;
}

.loading-line {
  font-size: 12px;
  color: var(--ink-3);
}

.editorial-band {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  border-bottom: 1px solid var(--line);
}

@media (max-width: 960px) {
  .editorial-band {
    grid-template-columns: 1fr;
  }

  .ed-left {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}

.ed-left {
  padding: 40px 32px 34px;
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 24px;
}

.ed-kicker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.ed-h1 {
  font-size: clamp(40px, 4.8vw, 66px);
  font-weight: 600;
  letter-spacing: -0.045em;
  line-height: 0.98;
}

.ed-h1 span {
  color: var(--klein);
}

.ed-bottom {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
}

.ed-desc {
  max-width: 430px;
  font-size: 13px;
  color: var(--ink-2);
  line-height: 1.6;
}

.ed-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

.publish-note {
  font-size: 10.5px;
  color: var(--warn);
}

.ed-right {
  display: flex;
  flex-direction: column;
  background: var(--bg-2);
}

.proj-top {
  padding: 12px 24px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--ink-3);
}

.proj-stage {
  flex: 1;
  min-height: 204px;
  position: relative;
  display: grid;
  place-items: center;
  background-image: linear-gradient(to right, var(--line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--line) 1px, transparent 1px);
  background-size: 28px 28px;
}

.proj-cross-h {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: color-mix(in srgb, var(--klein) 24%, transparent);
  pointer-events: none;
}

.proj-cross-v {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  background: color-mix(in srgb, var(--klein) 24%, transparent);
  pointer-events: none;
}

.proj-glyph-wrap {
  width: 96px;
  height: 96px;
  position: relative;
  z-index: 1;
  color: var(--ink);
}

.proj-empty {
  position: relative;
  z-index: 1;
  font-size: 11px;
  color: var(--ink-3);
}

.proj-foot {
  padding: 11px 24px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 11.5px;
}

.proj-foot-left {
  color: var(--klein);
  font-weight: 700;
}

.proj-foot-right {
  color: var(--ink-3);
}

.ruler {
  position: sticky;
  top: 54px;
  z-index: 30;
  background: var(--bg);
  border-bottom: 1px solid var(--line);
  padding: 0 32px;
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.ruler-groups {
  display: flex;
  align-items: center;
  gap: 18px;
  overflow-x: auto;
  scrollbar-width: none;
}

.ruler-groups::-webkit-scrollbar {
  display: none;
}

.r-tab {
  font-size: 12.5px;
  color: var(--ink-2);
  white-space: nowrap;
  padding: 14px 0;
  position: relative;
}

.r-tab:hover {
  color: var(--ink);
}

.r-tab.active {
  color: var(--ink);
  font-weight: 700;
}

.r-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: var(--ink);
}

.ruler-tools {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 6px 0;
}

.r-search {
  border: none;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  padding: 4px 0;
  width: 190px;
  font-size: 12.5px;
}

.r-search:focus {
  border-bottom-color: var(--klein);
}

.tool-label {
  font-size: 11px;
  color: var(--ink-3);
}

.size-range {
  width: 76px;
  accent-color: var(--klein);
}

.swatch {
  width: 14px;
  height: 14px;
  border: 1px solid var(--line-strong);
  display: inline-block;
  flex-shrink: 0;
}

.matrix {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  border-bottom: 1px solid var(--line);
}

.cell {
  cursor: pointer;
  aspect-ratio: 1 / 1;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 15px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  background: var(--bg);
  color: var(--ink);
  transition: background 0.14s var(--ease), color 0.14s var(--ease);
}

.cell.bg-white {
  background: #ffffff;
  color: #0b0b0c;
}

.cell.bg-dark {
  background: #141417;
  color: #f4f4f1;
}

.cell:hover {
  background: var(--klein) !important;
  color: #ffffff !important;
}

.cell.selected {
  box-shadow: inset 0 0 0 2px var(--klein);
}

.cell-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--mono);
  font-size: 10.5px;
  opacity: 0.6;
}

.cell:hover .cell-top {
  opacity: 0.92;
}

.cell-mid {
  flex: 1;
  display: grid;
  place-items: center;
}

.cell-glyph {
  color: inherit;
}

.cell:hover .cell-glyph :deep(svg) {
  color: #ffffff !important;
}

.cell-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.cell-name {
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-slug {
  font-family: var(--mono);
  font-size: 10.5px;
  opacity: 0.58;
}

.cell:hover .cell-slug {
  opacity: 0.92;
}

.matrix-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  color: var(--ink-2);
}

.empty-kicker {
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 20px 32px 36px;
  flex-wrap: wrap;
}

.pagination-info {
  font-size: 11px;
  color: var(--ink-3);
}

.empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 20px;
  text-align: center;
}

.empty-title {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

@media (max-width: 640px) {
  .ed-left {
    padding: 28px 16px 24px;
  }

  .ruler {
    padding: 0 16px;
  }
}
</style>
