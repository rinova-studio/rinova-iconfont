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
import { useAuthStore } from '../stores/auth';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { mapBackupError } from '../utils/backup';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatDate, formatVersionLabel } from '../utils/format';
import { canManageProjectArchive, matchesDeleteConfirmName } from '../utils/project-admin';

type FilterTab = 'all' | 'draft' | 'published' | 'archived';

const auth = useAuthStore();
const projectsStore = useProjectsStore();
const toast = useToastStore();
const router = useRouter();

const filterTab = ref<FilterTab>('all');
const search = ref('');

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

const filteredProjects = computed(() => {
  const q = search.value.trim().toLowerCase();
  return allProjects.value.filter((project) => {
    if (filterTab.value === 'draft' && (project.status === 'archived' || project.releaseCount > 0)) {
      return false;
    }
    if (
      filterTab.value === 'published' &&
      (project.status === 'archived' || project.releaseCount === 0)
    ) {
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

const draftOnlyCount = computed(
  () => allProjects.value.filter((p) => p.status !== 'archived' && p.releaseCount === 0).length,
);
const publishedActiveCount = computed(
  () => allProjects.value.filter((p) => p.status !== 'archived' && p.releaseCount > 0).length,
);
const archivedCount = computed(
  () => allProjects.value.filter((p) => p.status === 'archived').length,
);

function statusBadge(project: ProjectSummary): {
  label: string;
  cls: string;
} {
  if (project.status === 'archived') {
    return { label: '已归档 · 只读', cls: 'tag-warn' };
  }
  if (project.releaseCount === 0) {
    return { label: '纯草稿 · 未发布', cls: '' };
  }
  if (project.draftStatus === 'changed') {
    return { label: '有未发布修改', cls: 'tag-accent' };
  }
  const ver = project.latestReleaseVersion
    ? formatVersionLabel(project.latestReleaseVersion)
    : '最新';
  return { label: `与 ${ver} 一致`, cls: 'tag-mint' };
}

function miniPreview(project: ProjectSummary): Array<ProjectPreviewIcon | null> {
  const list: Array<ProjectPreviewIcon | null> = [];
  const source = project.previewIcons ?? [];
  for (let idx = 0; idx < 5; idx += 1) {
    list.push(source[idx] ?? null);
  }
  return list;
}

function openWorkbench(projectId: string, iconSlug?: string): void {
  void router.push({
    path: `/workbench/${projectId}/draft`,
    query: iconSlug ? { icon: iconSlug } : undefined,
  });
}

function openSettings(projectId: string, event: MouseEvent): void {
  event.stopPropagation();
  moreProject.value = null;
  void router.push(`/workbench/${projectId}/settings`);
}

function openMore(project: ProjectSummary, event: MouseEvent): void {
  event.stopPropagation();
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
    <!-- Streamlined toolbar without redundant decorative heading (R08) -->
    <div class="projects-bar">
      <div class="subtabs projects-tabs">
        <button
          type="button"
          class="subtab"
          :class="{ active: filterTab === 'all' }"
          @click="filterTab = 'all'"
        >
          全部 ({{ allProjects.length }})
        </button>
        <button
          type="button"
          class="subtab"
          :class="{ active: filterTab === 'draft' }"
          @click="filterTab = 'draft'"
        >
          纯草稿 ({{ draftOnlyCount }})
        </button>
        <button
          type="button"
          class="subtab"
          :class="{ active: filterTab === 'published' }"
          @click="filterTab = 'published'"
        >
          已发布 ({{ publishedActiveCount }})
        </button>
        <button
          type="button"
          class="subtab"
          :class="{ active: filterTab === 'archived' }"
          @click="filterTab = 'archived'"
        >
          已归档 ({{ archivedCount }})
        </button>
      </div>

      <div class="projects-actions">
        <div class="search-box projects-search">
          <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
          <input
            v-model="search"
            type="text"
            class="input"
            placeholder="搜索项目名称或标识..."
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

        <button type="button" class="btn" @click="backupImportOpen = true">
          <AppIcon name="upload" :size="14" />
          <span>从备份恢复</span>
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
            ? '尝试修改筛选或搜索词。'
            : '新建一个图标项目后，即可开始 AI 创作、上传 SVG、管理草稿与发布字体包。'
        }}
      </p>
      <button type="button" class="btn btn-blue" @click="openCreate">
        <AppIcon name="plus" :size="14" />
        <span>新建项目</span>
      </button>
    </div>

    <!-- Full-row click to workbench, no redundant "进入工作台" button (R08) -->
    <div v-else class="project-list" data-testid="projects-list">
      <div
        v-for="project in filteredProjects"
        :key="project.id"
        class="project-row wave-surface"
        role="button"
        tabindex="0"
        :data-project-slug="project.slug"
        @click="openWorkbench(project.id)"
        @keydown.enter.prevent="openWorkbench(project.id)"
      >
        <div class="proj-main">
          <div class="proj-title-line">
            <strong class="proj-name">{{ project.name }}</strong>
            <span class="mono proj-slug">{{ project.slug }}</span>
            <span class="tag" :class="statusBadge(project).cls">
              {{ statusBadge(project).label }}
            </span>
          </div>
          <p class="proj-desc">{{ project.description || '暂无项目说明' }}</p>
          <div class="proj-meta mono">
            <span>草稿 {{ project.iconCount }} 图标</span>
            <span>·</span>
            <span>
              {{
                project.releaseCount > 0
                  ? `最新 ${formatVersionLabel(project.latestReleaseVersion)}（共 ${project.releaseCount} 版）`
                  : '尚未发布版本'
              }}
            </span>
            <span>·</span>
            <span>更新于 {{ formatDate(project.updatedAt) }}</span>
          </div>
        </div>

        <!-- 5 mini previews jumping directly to draft icon inspector -->
        <div class="proj-thumbs">
          <button
            v-for="(icon, idx) in miniPreview(project)"
            :key="icon?.slug ?? `empty-${idx}`"
            type="button"
            class="mini-tile"
            :disabled="!icon"
            :title="icon ? `${icon.displayName} (${icon.slug}) — 直达草稿检查器` : '空位'"
            @click.stop="icon && openWorkbench(project.id, icon.slug)"
          >
            <SvgGlyph
              v-if="icon"
              :svg="icon.svg"
              :size="18"
              :preserve-color="icon.preserveColor"
            />
          </button>
        </div>

        <!-- Row tail: Settings + nearby More menu only (R08) -->
        <div class="proj-ops" @click.stop>
          <button
            type="button"
            class="btn btn-sm"
            title="项目设置"
            @click="openSettings(project.id, $event)"
          >
            <AppIcon name="settings" :size="13" />
            <span>设置</span>
          </button>
          <button
            type="button"
            class="btn btn-sm btn-icon"
            aria-label="更多操作"
            aria-haspopup="menu"
            :aria-expanded="moreProject?.id === project.id"
            @click="openMore(project, $event)"
          >
            <AppIcon name="more" :size="14" />
          </button>
        </div>
      </div>
    </div>

    <!-- Nearby non-modal More menu -->
    <NearPopover
      :open="Boolean(moreProject)"
      :anchor-el="moreAnchor"
      :width="216"
      role="menu"
      aria-label="项目更多操作"
      @close="moreProject = null"
    >
      <template v-if="moreProject">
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
          :disabled="exportingProjectId === moreProject.id"
          @click="exportBackup(moreProject)"
        >
          <span>{{ exportingProjectId === moreProject.id ? '导出中...' : '导出项目备份' }}</span>
          <AppIcon name="archive" :size="13" />
        </button>

        <template v-if="canManageProjectArchive(moreProject, auth.user)">
          <div class="pop-sep"></div>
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
  max-width: 1360px;
  margin: 0 auto;
  padding: 20px 32px 72px;
}

.projects-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--line);
  margin-bottom: 14px;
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
  margin-bottom: 8px;
}

.projects-search {
  width: 240px;
}

.projects-empty {
  border: 1px solid var(--line);
  padding: 56px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.project-list {
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  border-right: 1px solid var(--line);
}

.project-row {
  border-bottom: 1px solid var(--line);
  background-color: var(--bg);
  padding: 16px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  cursor: pointer;
}

.proj-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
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
}

.proj-slug {
  font-size: 11.5px;
  color: var(--ink-3);
}

.proj-desc {
  font-size: 12.5px;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.proj-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--ink-3);
}

.proj-thumbs {
  display: grid;
  grid-template-columns: repeat(5, 36px);
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  flex-shrink: 0;
}

.mini-tile {
  width: 36px;
  height: 36px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  display: flex;
  align-items: center;
  justify-content: center;
}

.mini-tile:not(:disabled):hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.mini-tile:disabled {
  background: var(--bg-subtle);
  cursor: default;
}

.proj-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.confirm-desc {
  font-size: 13px;
  color: var(--ink-2);
  line-height: 1.6;
}

@media (max-width: 900px) {
  .project-row {
    flex-wrap: wrap;
  }

  .proj-thumbs {
    order: 3;
  }
}

@media (max-width: 640px) {
  .projects-page {
    padding: 16px 16px 64px;
  }

  .projects-search {
    width: 100%;
  }
}
</style>
