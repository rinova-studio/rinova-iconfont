<script setup lang="ts">
import {
  createProjectSchema,
  type BackupImportResponse,
  type ProjectPreviewIcon,
  type ProjectSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { backupsApi } from '../api/backups';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import BackupImportModal from '../components/backup/BackupImportModal.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RTag from '../components/base/RTag.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import { useAuthStore } from '../stores/auth';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { mapBackupError } from '../utils/backup';
import { saveBlob } from '../utils/download';
import { toFriendlyErrorMessage } from '../utils/error-messages';
import { formatDate, formatVersionLabel } from '../utils/format';
import {
  canManageProjectArchive,
  matchesDeleteConfirmName,
} from '../utils/project-admin';

type FilterTab = 'all' | 'draft' | 'published' | 'archived';

const auth = useAuthStore();
const projectsStore = useProjectsStore();
const toast = useToastStore();
const router = useRouter();

const filterTab = ref<FilterTab>('all');
const search = ref('');
const openMenuId = ref<string | null>(null);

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

const deleteNameMatched = computed(() =>
  deleteTarget.value ? matchesDeleteConfirmName(deleteConfirmName.value, deleteTarget.value.name) : false,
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
  variant: 'default' | 'blue' | 'mint' | 'amber';
} {
  if (project.status === 'archived') {
    return { label: '已归档 · 只读', variant: 'amber' };
  }
  if (project.releaseCount === 0) {
    return { label: '纯草稿 · 未上架首页', variant: 'default' };
  }
  if (project.draftStatus === 'changed') {
    return { label: '草稿有未发布变更', variant: 'blue' };
  }
  const ver = project.latestReleaseVersion ? formatVersionLabel(project.latestReleaseVersion) : '最新';
  return { label: `与 ${ver} 一致`, variant: 'mint' };
}

function miniPreview(project: ProjectSummary): Array<ProjectPreviewIcon | null> {
  const list: Array<ProjectPreviewIcon | null> = [];
  const source = project.previewIcons ?? [];
  for (let idx = 0; idx < 5; idx += 1) {
    list.push(source[idx] ?? null);
  }
  return list;
}

function openWorkbench(projectId: string): void {
  void router.push(`/workbench/${projectId}/draft`);
}

function openSettings(projectId: string): void {
  openMenuId.value = null;
  void router.push(`/workbench/${projectId}/settings`);
}

function openHomeUsage(projectId: string): void {
  openMenuId.value = null;
  void router.push(`/use/${projectId}`);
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
    name: createForm.name,
    slug: createForm.slug || undefined,
    description: createForm.description || undefined,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (field === 'name' || field === 'slug' || field === 'description') {
        createErrors[field] = issue.message;
      }
    }
    return;
  }

  createBusy.value = true;
  try {
    const response = await projectsApi.create(parsed.data);
    createOpen.value = false;
    toast.show(`已创建项目「${response.project.name}」`);
    await router.push(`/workbench/${response.project.id}/draft`);
  } catch (error) {
    createSubmitError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '创建项目失败')
        : '创建项目失败';
  } finally {
    createBusy.value = false;
  }
}

async function exportBackup(project: ProjectSummary): Promise<void> {
  openMenuId.value = null;
  exportingProjectId.value = project.id;
  try {
    const result = await backupsApi.exportProjectBackup(project.id);
    saveBlob(result.blob, result.filename ?? `${project.slug}-backup.zip`);
    toast.show(`已导出项目「${project.name}」备份`);
  } catch (error) {
    toast.show(mapBackupError(error, '导出项目备份失败'), 'danger');
  } finally {
    exportingProjectId.value = null;
  }
}

function openBackupImport(): void {
  backupImportOpen.value = true;
}

async function onBackupImported(result: BackupImportResponse): Promise<void> {
  backupImportOpen.value = false;
  await projectsStore.fetchProjects('');
  await router.push(`/workbench/${result.project.id}/draft`);
}

function openArchiveConfirm(project: ProjectSummary): void {
  openMenuId.value = null;
  archiveTarget.value = project;
  archiveError.value = '';
}

async function submitArchiveToggle(): Promise<void> {
  const target = archiveTarget.value;
  if (!target) {
    return;
  }
  archiveBusy.value = true;
  archiveError.value = '';
  try {
    const response =
      target.status === 'archived'
        ? await projectsApi.unarchiveProject(target.id)
        : await projectsApi.archiveProject(target.id);
    toast.show(
      response.project.status === 'archived'
        ? `已归档项目「${response.project.name}」`
        : `已解除归档「${response.project.name}」`,
    );
    archiveTarget.value = null;
    await projectsStore.fetchProjects('');
  } catch (error) {
    archiveError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '操作失败')
        : '操作失败';
  } finally {
    archiveBusy.value = false;
  }
}

function openDeleteModal(project: ProjectSummary): void {
  openMenuId.value = null;
  deleteTarget.value = project;
  deleteConfirmName.value = '';
  deleteError.value = '';
}

async function submitDelete(): Promise<void> {
  const target = deleteTarget.value;
  if (!target || !deleteNameMatched.value) {
    return;
  }
  deleteBusy.value = true;
  deleteError.value = '';
  try {
    await projectsApi.deleteProject(target.id, { confirmName: deleteConfirmName.value.trim() });
    toast.show(`已永久删除项目「${target.name}」`);
    deleteTarget.value = null;
    await projectsStore.fetchProjects('');
  } catch (error) {
    deleteError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '永久删除失败')
        : '永久删除失败';
  } finally {
    deleteBusy.value = false;
  }
}

function closeMenuOutside(): void {
  openMenuId.value = null;
}

function closeMenuOnEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && openMenuId.value) {
    openMenuId.value = null;
  }
}

onMounted(() => {
  void projectsStore.fetchProjects('');
  window.addEventListener('pointerdown', closeMenuOutside);
  window.addEventListener('keydown', closeMenuOnEscape);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', closeMenuOutside);
  window.removeEventListener('keydown', closeMenuOnEscape);
});
</script>

<template>
  <div class="page-pad">
    <div class="page-head">
      <div>
        <div class="page-kicker">团队共享项目总控</div>
        <h1 class="page-title">项目管理</h1>
        <p class="page-desc">
          所有团队成员共享维护项目草稿与版本发布。发布正式版本后，项目会自动上架至首页广场。
        </p>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap">
        <RButton @click="openBackupImport">导入项目备份</RButton>
        <RButton variant="primary" @click="openCreate">+ 新建项目</RButton>
      </div>
    </div>

    <div class="filter-bar">
      <div class="seg-filter" role="tablist" aria-label="项目状态筛选">
        <button
          type="button"
          role="tab"
          :aria-selected="filterTab === 'all'"
          class="seg-btn"
          :class="{ active: filterTab === 'all' }"
          @click="filterTab = 'all'"
        >
          全部项目 <span class="mono">({{ allProjects.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="filterTab === 'draft'"
          class="seg-btn"
          :class="{ active: filterTab === 'draft' }"
          @click="filterTab = 'draft'"
        >
          草稿未发布 <span class="mono">({{ draftOnlyCount }})</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="filterTab === 'published'"
          class="seg-btn"
          :class="{ active: filterTab === 'published' }"
          @click="filterTab = 'published'"
        >
          已发布活跃 <span class="mono">({{ publishedActiveCount }})</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="filterTab === 'archived'"
          class="seg-btn"
          :class="{ active: filterTab === 'archived' }"
          @click="filterTab = 'archived'"
        >
          已归档 <span class="mono">({{ archivedCount }})</span>
        </button>
      </div>

      <input
        v-model="search"
        type="search"
        class="input search-input"
        placeholder="搜索项目名称、标识或简介…"
        aria-label="搜索项目"
      />
    </div>

    <div v-if="projectsStore.error" class="form-error" style="margin-bottom: 16px">
      {{ projectsStore.error }}
    </div>

    <div v-if="projectsStore.loading && allProjects.length === 0" class="state-box">
      <span class="mono" style="color: var(--ink-3)">加载中…</span>
    </div>

    <div v-else-if="filteredProjects.length === 0" class="state-box empty-card">
      <p style="color: var(--ink-2)">
        {{ allProjects.length === 0 ? '还没有任何项目，点击右上角创建第一个图标项目。' : '没有匹配当前筛选条件的项目。' }}
      </p>
      <RButton v-if="allProjects.length === 0" variant="primary" @click="openCreate">
        + 新建项目
      </RButton>
      <RButton v-else @click="filterTab = 'all'; search = ''">恢复显示全部</RButton>
    </div>

    <!-- 5-Column Architectural Row List -->
    <div v-else class="proj-list">
      <div
        v-for="(project, idx) in filteredProjects"
        :key="project.id"
        class="proj-row"
      >
        <div class="proj-idx mono">{{ String(idx + 1).padStart(2, '0') }}</div>

        <button type="button" class="proj-main" @click="openWorkbench(project.id)">
          <div class="proj-title-line">
            <span class="proj-name">{{ project.name }}</span>
            <span class="mono proj-slug">{{ project.slug }}</span>
            <RTag :variant="statusBadge(project).variant">{{ statusBadge(project).label }}</RTag>
          </div>
          <p class="proj-desc">
            {{ project.description || '点击进入工作台管理本地图标、外部引入与版本发布。' }}
          </p>
        </button>

        <div class="mini-strip" aria-hidden="true">
          <span
            v-for="(icon, cellIdx) in miniPreview(project)"
            :key="icon ? `${project.id}-${icon.slug}` : `${project.id}-e-${cellIdx}`"
            class="mini-cell"
          >
            <span v-if="icon" class="mini-ico">
              <SvgGlyph :svg="icon.svg" :preserve-color="icon.preserveColor" />
            </span>
          </span>
        </div>

        <div class="proj-stats mono">
          <div class="stat-top">
            <strong>{{ project.iconCount }}</strong> 枚 ·
            {{ project.latestReleaseVersion ? formatVersionLabel(project.latestReleaseVersion) : '未发布' }}
          </div>
          <div class="stat-sub">
            {{ project.creatorName || '成员' }} · {{ formatDate(project.updatedAt) }}
          </div>
        </div>

        <div class="proj-actions" @pointerdown.stop>
          <RButton
            v-if="project.releaseCount > 0"
            size="sm"
            @click="openHomeUsage(project.id)"
          >
            在首页查看
          </RButton>
          <RButton
            size="sm"
            variant="primary"
            @click="openWorkbench(project.id)"
          >
            进入工作台
          </RButton>
          <div class="menu-wrap">
            <button
              type="button"
              class="btn btn-sm"
              aria-label="更多操作"
              @click="openMenuId = openMenuId === project.id ? null : project.id"
            >
              ⋯
            </button>
            <div v-if="openMenuId === project.id" class="popover row-menu" role="menu">
              <button type="button" class="pop-item" role="menuitem" @click="openSettings(project.id)">
                项目设置
              </button>
              <button
                type="button"
                class="pop-item"
                role="menuitem"
                :disabled="exportingProjectId === project.id"
                @click="exportBackup(project)"
              >
                {{ exportingProjectId === project.id ? '导出中…' : '导出项目备份' }}
              </button>
              <button
                v-if="canManageProjectArchive(project, auth.user)"
                type="button"
                class="pop-item"
                role="menuitem"
                :disabled="project.isPublishing"
                @click="openArchiveConfirm(project)"
              >
                {{ project.status === 'archived' ? '解除归档' : '归档项目' }}
              </button>
              <template v-if="auth.isAdmin && project.status === 'archived'">
                <div class="pop-sep"></div>
                <button
                  type="button"
                  class="pop-item danger"
                  role="menuitem"
                  @click="openDeleteModal(project)"
                >
                  永久删除项目
                </button>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Create Project Modal -->
    <RModal :open="createOpen" title="新建项目" size="sm" @close="createOpen = false">
      <form id="create-project-form" class="form-stack" @submit.prevent="submitCreate">
        <div v-if="createSubmitError" class="form-error">{{ createSubmitError }}</div>
        <RInput
          v-model="createForm.name"
          label="项目名称"
          placeholder="例如：管理后台图标库"
          :error="createErrors.name"
          required
        />
        <RInput
          v-model="createForm.slug"
          label="英文标识（选填）"
          placeholder="例如：admin-console（留空自动生成）"
          :error="createErrors.slug"
        />
        <div class="field">
          <label class="field-label">项目简介（选填）</label>
          <textarea
            v-model="createForm.description"
            class="textarea"
            style="min-height: 72px; font-family: var(--sans)"
            placeholder="简短描述该项目服务的业务系统或设计风格…"
          ></textarea>
          <span v-if="createErrors.description" class="field-error">{{ createErrors.description }}</span>
        </div>
      </form>
      <template #footer>
        <RButton @click="createOpen = false">取消</RButton>
        <RButton
          type="submit"
          form="create-project-form"
          variant="primary"
          :disabled="createBusy"
        >
          {{ createBusy ? '创建中…' : '创建并进入工作台' }}
        </RButton>
      </template>
    </RModal>

    <!-- Archive / Unarchive Modal -->
    <RModal
      :open="Boolean(archiveTarget)"
      :title="archiveTarget?.status === 'archived' ? '解除归档' : '归档项目'"
      size="sm"
      @close="archiveTarget = null"
    >
      <div v-if="archiveError" class="form-error">{{ archiveError }}</div>
      <p v-if="archiveTarget" style="color: var(--ink-2); line-height: 1.6">
        <template v-if="archiveTarget.status === 'archived'">
          确定解除归档「<strong>{{ archiveTarget.name }}</strong>」？恢复后全体成员可继续编辑草稿与发布新版本。
        </template>
        <template v-else>
          确定归档「<strong>{{ archiveTarget.name }}</strong>」？归档后项目进入只读状态，不可编辑或发布，已发布版本仍可在首页正常浏览与下载。
        </template>
      </p>
      <template #footer>
        <RButton @click="archiveTarget = null">取消</RButton>
        <RButton
          :variant="archiveTarget?.status === 'archived' ? 'primary' : 'danger'"
          :disabled="archiveBusy"
          @click="submitArchiveToggle"
        >
          {{ archiveBusy ? '处理中…' : archiveTarget?.status === 'archived' ? '确认解除' : '确认归档' }}
        </RButton>
      </template>
    </RModal>

    <!-- Permanent Delete Modal (Admin only) -->
    <RModal
      :open="Boolean(deleteTarget)"
      title="永久删除已归档项目"
      size="sm"
      @close="deleteTarget = null"
    >
      <div v-if="deleteError" class="form-error">{{ deleteError }}</div>
      <div v-if="deleteTarget" class="form-stack">
        <div class="danger-note">
          此操作不可撤销，将永久删除项目「<strong>{{ deleteTarget.name }}</strong>」的全部草稿图标、历史版本、ZIP 文件与编码记录。
        </div>
        <RInput
          v-model="deleteConfirmName"
          :label="`请输入完整项目名称「${deleteTarget.name}」以确认`"
          :placeholder="deleteTarget.name"
        />
      </div>
      <template #footer>
        <RButton @click="deleteTarget = null">取消</RButton>
        <RButton
          variant="danger"
          :disabled="!deleteNameMatched || deleteBusy"
          @click="submitDelete"
        >
          {{ deleteBusy ? '删除中…' : '永久删除' }}
        </RButton>
      </template>
    </RModal>

    <!-- Backup Import Modal -->
    <BackupImportModal
      :open="backupImportOpen"
      @close="backupImportOpen = false"
      @imported="onBackupImported"
    />
  </div>
</template>

<style scoped>
.filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}

.search-input {
  width: 260px;
}

.proj-list {
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  border-right: 1px solid var(--line);
  background: var(--bg);
}

.proj-row {
  display: grid;
  grid-template-columns: 46px minmax(260px, 1.5fr) 168px 180px auto;
  align-items: center;
  gap: 18px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--line);
  transition: background 0.12s var(--ease);
}

.proj-row:hover {
  background: var(--bg-subtle);
}

.proj-idx {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent);
}

.proj-main {
  text-align: left;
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
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ink);
}

.proj-main:hover .proj-name {
  color: var(--accent);
}

.proj-slug {
  font-size: 11px;
  color: var(--ink-3);
}

.proj-desc {
  font-size: 12px;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-strip {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  background: var(--bg);
}

.mini-cell {
  width: 32px;
  height: 32px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  display: grid;
  place-items: center;
  color: var(--ink-2);
}

.mini-ico {
  width: 15px;
  height: 15px;
  display: inline-flex;
}

.proj-stats {
  font-size: 11.5px;
  color: var(--ink-2);
  text-align: right;
}

.stat-top strong {
  color: var(--ink);
}

.stat-sub {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--ink-3);
}

.proj-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: flex-end;
}

.menu-wrap {
  position: relative;
}

.row-menu {
  width: 170px;
}

.form-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.danger-note {
  background: var(--danger-soft);
  border: 1px solid rgba(197, 48, 48, 0.3);
  border-left: 4px solid var(--danger);
  padding: 10px 12px;
  font-size: 12px;
  color: var(--danger);
  line-height: 1.55;
}

.state-box {
  padding: 52px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.empty-card {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

@media (max-width: 1080px) {
  .proj-row {
    grid-template-columns: 36px 1fr;
    gap: 10px;
  }

  .mini-strip {
    display: none;
  }

  .proj-stats {
    grid-column: 2;
    text-align: left;
  }

  .proj-actions {
    grid-column: 2;
    justify-content: flex-start;
  }
}
</style>
