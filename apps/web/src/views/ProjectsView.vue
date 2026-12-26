<script setup lang="ts">
import {
  createProjectSchema,
  type BackupImportResponse,
  type ProjectPreviewIcon,
  type ProjectSummary,
} from '@rinova/shared';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { backupsApi } from '../api/backups';
import { projectsApi } from '../api/projects';
import BackupImportModal from '../components/backup/BackupImportModal.vue';
import AppIcon from '../components/base/AppIcon.vue';
import NearPopover from '../components/base/NearPopover.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import { useSlidingTabBar } from '../composables/useSlidingTabBar';
import { useAuthStore } from '../stores/auth';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { mapBackupError } from '../utils/backup';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatDate, formatVersionLabel } from '../utils/format';
import { canManageProjectArchive, matchesDeleteConfirmName } from '../utils/project-admin';

type FilterTab = 'all' | 'active' | 'archived';

const auth = useAuthStore();
const projectsStore = useProjectsStore();
const toast = useToastStore();
const router = useRouter();

const filterTab = ref<FilterTab>('all');
const search = ref('');

const filterTabsRef = ref<HTMLElement | null>(null);
const filterTabKey = computed(() => `${filterTab.value}:${projectsStore.projects.length}`);
const { indicatorStyle: filterIndicatorStyle } = useSlidingTabBar(filterTabsRef, filterTabKey);

const moreProject = ref<ProjectSummary | null>(null);
const moreAnchor = ref<HTMLElement | null>(null);

const createOpen = ref(false);
const createBusy = ref(false);
const createSubmitError = ref('');
const createForm = reactive({ name: '', slug: '', description: '' });
const createErrors = reactive({ name: '', slug: '', description: '' });

const archiveTarget = ref<ProjectSummary | null>(null);
const archiveBusy = ref(false);
const archiveError = ref('');

const deleteTarget = ref<ProjectSummary | null>(null);
const deleteConfirmName = ref('');
const deleteBusy = ref(false);
const deleteError = ref('');

const backupImportOpen = ref(false);
const exportingProjectId = ref<string | null>(null);
const downloadingProjectId = ref<string | null>(null);

const deleteNameMatched = computed(() =>
  deleteTarget.value
    ? matchesDeleteConfirmName(deleteConfirmName.value, deleteTarget.value.name)
    : false,
);

const allProjects = computed(() => projectsStore.projects);

const activeCount = computed(
  () => allProjects.value.filter((p) => p.status !== 'archived').length,
);
const archivedCount = computed(
  () => allProjects.value.filter((p) => p.status === 'archived').length,
);

const filteredProjects = computed(() => {
  const q = search.value.trim().toLowerCase();
  return allProjects.value.filter((project) => {
    if (filterTab.value === 'active' && project.status === 'archived') {
      return false;
    }
    if (filterTab.value === 'archived' && project.status !== 'archived') {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      project.name.toLowerCase().includes(q) ||
      project.slug.toLowerCase().includes(q) ||
      (project.description ?? '').toLowerCase().includes(q)
    );
  });
});

function formatIndex(idx: number): string {
  return String(idx + 1).padStart(2, '0');
}

function statusBadge(project: ProjectSummary): {
  label: string;
  cls: string;
} {
  if (project.status === 'archived') {
    return { label: '已归档 · 只读', cls: 'tag-warn' };
  }
  if (project.releaseCount === 0) {
    return { label: '草稿 · 未发布', cls: '' };
  }
  if (project.draftStatus === 'changed') {
    return { label: '有未发布修改', cls: 'tag-accent' };
  }
  const ver = project.latestReleaseVersion
    ? formatVersionLabel(project.latestReleaseVersion)
    : '最新';
  return { label: `与 ${ver} 一致`, cls: 'tag-mint' };
}

function miniPreview(project: ProjectSummary): ProjectPreviewIcon[] {
  return (project.previewIcons ?? []).slice(0, 5);
}

function openWorkbench(projectId: string, iconSlug?: string): void {
  void router.push({
    path: `/workbench/${projectId}/draft`,
    query: iconSlug ? { icon: iconSlug } : undefined,
  });
}

function openAiCreator(projectId: string): void {
  moreProject.value = null;
  void router.push({ path: `/workbench/${projectId}/draft`, query: { openCreator: 'ai' } });
}

function openVersions(projectId: string): void {
  moreProject.value = null;
  void router.push(`/workbench/${projectId}/versions`);
}

function openSettings(projectId: string): void {
  moreProject.value = null;
  void router.push(`/workbench/${projectId}/settings`);
}

function openMore(project: ProjectSummary, event: MouseEvent): void {
  if (moreProject.value?.id === project.id) {
    moreProject.value = null;
    return;
  }
  moreProject.value = project;
  moreAnchor.value = event.currentTarget as HTMLElement;
}

function openPublishedUsage(projectId: string): void {
  moreProject.value = null;
  void router.push(`/use/${projectId}`);
}

async function downloadLatestRelease(project: ProjectSummary): Promise<void> {
  moreProject.value = null;
  downloadingProjectId.value = project.id;
  try {
    const { releases } = await projectsApi.listReleases(project.id);
    const latest = releases[0];
    if (!latest) {
      toast.show('该项目暂无可下载的已发布版本', 'danger');
      return;
    }
    const result = await projectsApi.downloadReleaseZip(project.id, latest.id);
    saveBlob(result.blob, result.filename ?? `${project.slug}-${latest.version}.zip`);
    toast.show(`已下载 ${project.name} ${formatVersionLabel(latest.version)}`);
  } catch (error) {
    toast.show(formatErrorMessage(error, '下载最新版本失败'), 'danger');
  } finally {
    downloadingProjectId.value = null;
  }
}

function openCreate(): void {
  createForm.name = '';
  createForm.slug = '';
  createForm.description = '';
  createErrors.name = '';
  createErrors.slug = '';
  createErrors.description = '';
  createSubmitError.value = '';
  createOpen.value = true;
}

async function submitCreate(): Promise<void> {
  createErrors.name = '';
  createErrors.slug = '';
  createErrors.description = '';
  createSubmitError.value = '';

  const parsed = createProjectSchema.safeParse({
    name: createForm.name.trim(),
    slug: createForm.slug.trim(),
    description: createForm.description.trim() || undefined,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === 'name' || key === 'slug' || key === 'description') {
        createErrors[key] = issue.message;
      }
    }
    return;
  }

  createBusy.value = true;
  try {
    const project = await projectsStore.createProject(parsed.data);
    createOpen.value = false;
    toast.show(`已创建项目「${project.name}」`);
    await router.push(`/workbench/${project.id}/draft`);
  } catch (error) {
    createSubmitError.value = formatErrorMessage(error, '创建项目失败');
  } finally {
    createBusy.value = false;
  }
}

async function exportBackup(project: ProjectSummary): Promise<void> {
  moreProject.value = null;
  exportingProjectId.value = project.id;
  try {
    const result = await backupsApi.exportProjectBackup(project.id);
    saveBlob(result.blob, result.filename ?? `${project.slug}-backup.zip`);
    toast.show(`已导出项目「${project.name}」备份`);
  } catch (error) {
    toast.show(mapBackupError(error, '导出备份失败'), 'danger');
  } finally {
    exportingProjectId.value = null;
  }
}

function openArchiveConfirm(project: ProjectSummary): void {
  moreProject.value = null;
  archiveError.value = '';
  archiveTarget.value = project;
}

async function confirmArchiveToggle(): Promise<void> {
  if (!archiveTarget.value) {
    return;
  }
  archiveBusy.value = true;
  archiveError.value = '';
  try {
    if (archiveTarget.value.status === 'active') {
      await projectsApi.archiveProject(archiveTarget.value.id);
      toast.show(`项目「${archiveTarget.value.name}」已归档`);
    } else {
      await projectsApi.unarchiveProject(archiveTarget.value.id);
      toast.show(`项目「${archiveTarget.value.name}」已解除归档`);
    }
    archiveTarget.value = null;
    await projectsStore.fetchProjects('');
  } catch (error) {
    archiveError.value = formatErrorMessage(error, '更新归档状态失败');
  } finally {
    archiveBusy.value = false;
  }
}

function openDeleteConfirm(project: ProjectSummary): void {
  moreProject.value = null;
  deleteConfirmName.value = '';
  deleteError.value = '';
  deleteTarget.value = project;
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value || !deleteNameMatched.value) {
    return;
  }
  deleteBusy.value = true;
  deleteError.value = '';
  try {
    await projectsApi.deleteProject(deleteTarget.value.id, {
      confirmName: deleteConfirmName.value.trim(),
    });
    toast.show(`已永久删除项目「${deleteTarget.value.name}」`);
    deleteTarget.value = null;
    await projectsStore.fetchProjects('');
  } catch (error) {
    deleteError.value = formatErrorMessage(error, '删除项目失败');
  } finally {
    deleteBusy.value = false;
  }
}

function onBackupImported(result: BackupImportResponse): void {
  backupImportOpen.value = false;
  toast.show(`已从备份恢复项目「${result.project.name}」`);
  void projectsStore.fetchProjects('');
}

onMounted(() => {
  void projectsStore.fetchProjects('');
});
</script>

<template>
  <div class="projects-page">
    <!-- Sticky full-bleed toolbar -->
    <div class="projects-bar">
      <div class="projects-bar-left">
        <div class="search-box projects-search">
          <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
          <input
            v-model="search"
            type="text"
            class="input"
            placeholder="搜索项目名称、标识或简介"
          />
          <button
            v-if="search"
            type="button"
            class="search-box-clear"
            aria-label="清空"
            @click="search = ''"
          >
            <AppIcon name="close" :size="13" />
          </button>
        </div>

        <div
          ref="filterTabsRef"
          class="subtabs projects-tabs"
          role="tablist"
          aria-label="项目状态筛选"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="filterTab === 'all'"
            class="subtab"
            :class="{ active: filterTab === 'all' }"
            @click="filterTab = 'all'"
          >
            全部 ({{ allProjects.length }})
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="filterTab === 'active'"
            class="subtab"
            :class="{ active: filterTab === 'active' }"
            @click="filterTab = 'active'"
          >
            使用中 ({{ activeCount }})
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="filterTab === 'archived'"
            class="subtab"
            :class="{ active: filterTab === 'archived' }"
            @click="filterTab = 'archived'"
          >
            已归档 ({{ archivedCount }})
          </button>
          <span class="subtab-indicator" :style="filterIndicatorStyle" aria-hidden="true" />
        </div>
      </div>

      <div class="projects-actions">
        <button type="button" class="btn" @click="backupImportOpen = true">
          <AppIcon name="archive" :size="14" />
          <span>导入项目备份</span>
        </button>

        <button
          type="button"
          class="btn btn-blue"
          data-testid="create-project-btn"
          @click="openCreate"
        >
          <AppIcon name="plus" :size="14" />
          <span>新建项目</span>
        </button>
      </div>
    </div>

    <div v-if="projectsStore.loading && allProjects.length === 0" class="projects-empty">
      <span class="field-hint">正在加载项目列表...</span>
    </div>

    <div v-else-if="filteredProjects.length === 0" class="projects-empty">
      <strong>{{ search || filterTab !== 'all' ? '未找到匹配的项目' : '还没有任何图标项目' }}</strong>
      <p class="field-hint">
        {{
          search || filterTab !== 'all'
            ? '尝试修改筛选条件或清空搜索关键词。'
            : '新建一个图标项目后，即可开始 AI 创作、上传 SVG、管理草稿与发布字体包。'
        }}
      </p>
      <button type="button" class="btn btn-blue" @click="openCreate">
        <AppIcon name="plus" :size="14" />
        <span>新建项目</span>
      </button>
    </div>

    <!-- Continuous hairline 5-column project list -->
    <div v-else class="project-list" data-testid="projects-list">
      <article
        v-for="(project, idx) in filteredProjects"
        :key="project.id"
        class="project-row wave-surface"
        :data-project-slug="project.slug"
      >
        <button
          type="button"
          class="row-open"
          :aria-label="`进入项目「${project.name}」工作台`"
          @click="openWorkbench(project.id)"
        />

        <span class="proj-idx mono">{{ formatIndex(idx) }}</span>

        <div class="proj-main">
          <div class="proj-title-line">
            <strong class="proj-name">{{ project.name }}</strong>
            <span class="mono proj-slug">{{ project.slug }}</span>
            <span class="tag" :class="statusBadge(project).cls">
              {{ statusBadge(project).label }}
            </span>
          </div>
          <p class="proj-desc">{{ project.description || '暂无项目说明' }}</p>
        </div>

        <!-- Up to 5 borderless clickable 22px mini previews -->
        <div class="proj-thumbs">
          <button
            v-for="icon in miniPreview(project)"
            :key="icon.slug"
            type="button"
            class="mini-tile"
            :title="`${icon.displayName} (${icon.slug}) — 直达草稿检查器`"
            @click="openWorkbench(project.id, icon.slug)"
          >
            <SvgGlyph
              :svg="icon.svg"
              :size="22"
              :preserve-color="icon.preserveColor"
            />
          </button>
          <span v-if="miniPreview(project).length === 0" class="proj-thumbs-empty mono">
            暂无图标
          </span>
        </div>

        <div class="proj-stats mono">
          <div class="proj-stats-primary">
            {{ project.iconCount }} 枚 ·
            {{
              project.releaseCount > 0
                ? formatVersionLabel(project.latestReleaseVersion)
                : '未发布'
            }}
          </div>
          <div class="proj-stats-time">更新于 {{ formatDate(project.updatedAt) }}</div>
        </div>

        <div class="proj-ops">
          <button
            type="button"
            class="btn btn-flat"
            @click="openSettings(project.id)"
          >
            <AppIcon name="settings" :size="14" />
            <span>设置</span>
          </button>
          <button
            type="button"
            class="btn btn-flat"
            aria-haspopup="menu"
            :aria-expanded="moreProject?.id === project.id"
            @click="openMore(project, $event)"
          >
            <span>更多</span>
            <AppIcon name="chevron-down" :size="12" />
          </button>
        </div>
      </article>
    </div>

    <!-- Nearby non-modal More menu -->
    <NearPopover
      :open="Boolean(moreProject)"
      :anchor-el="moreAnchor"
      :width="220"
      role="menu"
      aria-label="项目更多操作"
      @close="moreProject = null"
    >
      <template v-if="moreProject">
        <button
          v-if="moreProject.status === 'active'"
          type="button"
          class="pop-item"
          role="menuitem"
          @click="openAiCreator(moreProject.id)"
        >
          <span>AI 创作</span>
          <AppIcon name="sparkle" :size="13" />
        </button>

        <button
          v-if="moreProject.releaseCount > 0"
          type="button"
          class="pop-item"
          role="menuitem"
          @click="openPublishedUsage(moreProject.id)"
        >
          <span>查看已发布版本</span>
          <AppIcon name="external" :size="13" />
        </button>

        <button
          v-if="moreProject.releaseCount > 0"
          type="button"
          class="pop-item"
          role="menuitem"
          :disabled="downloadingProjectId === moreProject.id"
          @click="downloadLatestRelease(moreProject)"
        >
          <span>{{ downloadingProjectId === moreProject.id ? '下载中...' : '下载最新 ZIP' }}</span>
          <AppIcon name="download" :size="13" />
        </button>

        <button
          type="button"
          class="pop-item"
          role="menuitem"
          @click="openVersions(moreProject.id)"
        >
          <span>版本管理</span>
          <AppIcon name="layers" :size="13" />
        </button>

        <button
          type="button"
          class="pop-item"
          role="menuitem"
          :disabled="exportingProjectId === moreProject.id"
          @click="exportBackup(moreProject)"
        >
          <span>{{ exportingProjectId === moreProject.id ? '导出中...' : '导出项目备份' }}</span>
          <AppIcon name="archive" :size="13" />
        </button>

        <template v-if="canManageProjectArchive(moreProject, auth.user)">
          <div class="pop-sep" />
          <button
            type="button"
            class="pop-item"
            role="menuitem"
            @click="openArchiveConfirm(moreProject)"
          >
            <span>{{ moreProject.status === 'active' ? '归档项目' : '解除归档' }}</span>
            <AppIcon name="archive" :size="13" />
          </button>
        </template>

        <template v-if="moreProject.status === 'archived' && auth.isAdmin">
          <button
            type="button"
            class="pop-item danger"
            role="menuitem"
            @click="openDeleteConfirm(moreProject)"
          >
            <span>永久删除项目</span>
            <AppIcon name="trash" :size="13" />
          </button>
        </template>
      </template>
    </NearPopover>

    <!-- Create Project Modal -->
    <RModal :open="createOpen" title="新建图标项目" size="sm" @close="createOpen = false">
      <div class="modal-form">
        <div v-if="createSubmitError" class="form-error" role="alert">{{ createSubmitError }}</div>
        <RInput
          v-model="createForm.name"
          label="项目名称"
          placeholder="例如：移动端通用图标"
          :error="createErrors.name"
          required
        />
        <RInput
          v-model="createForm.slug"
          label="英文标识 (slug)"
          placeholder="例如：mobile-core"
          hint="用于字体文件名、CSS 前缀与 MCP 检索标识，创建后不可修改"
          :error="createErrors.slug"
          mono
          required
        />
        <div class="field">
          <label class="field-label">项目说明（可选）</label>
          <textarea
            v-model="createForm.description"
            class="textarea"
            rows="3"
            placeholder="简要说明这套图标库的使用场景..."
          />
          <span v-if="createErrors.description" class="field-error">{{ createErrors.description }}</span>
        </div>
      </div>
      <template #footer>
        <RButton @click="createOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="createBusy" @click="submitCreate">
          {{ createBusy ? '创建中...' : '创建并进入工作台' }}
        </RButton>
      </template>
    </RModal>

    <!-- Archive / Unarchive Modal -->
    <RModal
      :open="Boolean(archiveTarget)"
      :title="archiveTarget?.status === 'active' ? '确认归档项目' : '确认解除归档'"
      size="sm"
      @close="archiveTarget = null"
    >
      <div class="modal-form">
        <div v-if="archiveError" class="form-error" role="alert">{{ archiveError }}</div>
        <p class="confirm-desc">
          {{
            archiveTarget?.status === 'active'
              ? `归档后，项目「${archiveTarget?.name}」将变为只读状态（仍可查阅、导出及在首页下载已发布版本，无法修改草稿或发布新版本）。`
              : `解除归档后，项目「${archiveTarget?.name}」将恢复可编辑状态。`
          }}
        </p>
      </div>
      <template #footer>
        <RButton @click="archiveTarget = null">取消</RButton>
        <RButton variant="primary" :disabled="archiveBusy" @click="confirmArchiveToggle">
          {{ archiveBusy ? '处理中...' : archiveTarget?.status === 'active' ? '确认归档' : '确认解除归档' }}
        </RButton>
      </template>
    </RModal>

    <!-- Permanent Delete Modal -->
    <RModal
      :open="Boolean(deleteTarget)"
      title="永久删除项目"
      size="sm"
      @close="deleteTarget = null"
    >
      <div class="modal-form">
        <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
        <p class="confirm-desc">
          此操作将永久删除已归档项目 <strong>{{ deleteTarget?.name }}</strong> 及其所有草稿、历史版本与 ZIP 文件，且无法恢复。
        </p>
        <RInput
          v-model="deleteConfirmName"
          :label="`请输入项目名称「${deleteTarget?.name ?? ''}」确认删除`"
          :placeholder="deleteTarget?.name ?? ''"
        />
      </div>
      <template #footer>
        <RButton @click="deleteTarget = null">取消</RButton>
        <RButton
          variant="danger"
          :disabled="!deleteNameMatched || deleteBusy"
          @click="confirmDelete"
        >
          {{ deleteBusy ? '删除中...' : '永久删除' }}
        </RButton>
      </template>
    </RModal>

    <BackupImportModal
      :open="backupImportOpen"
      @close="backupImportOpen = false"
      @imported="onBackupImported"
    />
  </div>
</template>

<style scoped>
.projects-page {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.projects-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0 var(--pad);
  min-height: 54px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.projects-bar-left {
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
  min-width: 0;
}

.projects-search {
  width: 260px;
}

.projects-tabs {
  border-bottom: none;
  margin-bottom: -1px;
}

.projects-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 0;
}

.projects-empty {
  padding: 72px var(--pad);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.project-list {
  display: flex;
  flex-direction: column;
  padding-bottom: 56px;
}

.project-row {
  position: relative;
  border-bottom: 1px solid var(--line);
  background-color: var(--bg);
  padding: 16px var(--pad);
  display: grid;
  grid-template-columns: 42px minmax(180px, 2fr) 1.5fr 1fr auto;
  align-items: center;
  gap: 18px;
}

.row-open {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: transparent;
  border: none;
  cursor: pointer;
}

.row-open:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.proj-idx,
.proj-main,
.proj-stats {
  position: relative;
  z-index: 2;
  pointer-events: none;
}

.proj-idx {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-3);
}

.proj-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.proj-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.proj-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
  transition: color 0.14s ease;
}

.project-row:hover .proj-name,
.project-row:focus-within .proj-name {
  color: var(--accent);
}

.proj-slug {
  font-size: 12px;
  color: var(--ink-3);
}

.proj-desc {
  font-size: 13px;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.proj-thumbs {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  /* 样张之间的空白仍属于整行点击区，只有样张自己接收点击。 */
  pointer-events: none;
}

.mini-tile {
  pointer-events: auto;
  width: 36px;
  height: 36px;
  background: transparent;
  border: none;
  color: var(--ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.12s ease, color 0.12s ease, transform 0.12s ease;
}

.mini-tile:hover,
.mini-tile:focus-visible {
  box-shadow: inset 0 0 0 2px var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  transform: translateY(-1px);
}

.proj-thumbs-empty {
  font-size: 12px;
  color: var(--ink-3);
}

.proj-stats {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: right;
  font-size: 12px;
}

.proj-stats-primary {
  color: var(--ink);
  font-weight: 600;
}

.proj-stats-time {
  font-size: 11px;
  color: var(--ink-3);
}

.proj-ops {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 4px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.confirm-desc {
  font-size: 13.5px;
  color: var(--ink-2);
  line-height: 1.6;
}

@media (max-width: 1050px) {
  .project-row {
    grid-template-columns: 36px minmax(180px, 2fr) 1fr auto;
  }

  .proj-thumbs {
    display: none;
  }
}

@media (max-width: 800px) {
  .projects-bar {
    padding-top: 8px;
  }

  .projects-search {
    width: 100%;
  }

  .projects-bar-left {
    width: 100%;
    gap: 8px;
  }

  .project-row {
    grid-template-columns: 32px 1fr;
    gap: 10px 12px;
    padding: 14px var(--pad);
  }

  .proj-stats {
    grid-column: 2;
    text-align: left;
    flex-direction: row;
    align-items: center;
    gap: 10px;
  }

  .proj-ops {
    grid-column: 2;
    justify-content: flex-start;
  }
}
</style>
