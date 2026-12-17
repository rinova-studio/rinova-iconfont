<script setup lang="ts">
import {
  createProjectSchema,
  updateProjectSchema,
  type ProjectSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { backupsApi, type BackupImportResult } from '../api/backups';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import BackupImportModal from '../components/backup/BackupImportModal.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RTag from '../components/base/RTag.vue';
import { useAuthStore } from '../stores/auth';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { mapBackupError } from '../utils/backup';
import { saveBlob } from '../utils/download';
import { formatDateTime } from '../utils/format';
import {
  archiveActionBlockedReason,
  canExportProjectBackup,
  canManageProjectArchive,
  canPermanentDeleteProject,
  mapProjectActionError,
  matchesDeleteConfirmName,
} from '../utils/project-admin';

const store = useProjectsStore();
const toast = useToastStore();
const router = useRouter();
const auth = useAuthStore();

const searchQuery = ref('');
let searchTimer: ReturnType<typeof setTimeout> | undefined;

watch(searchQuery, (value) => {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  searchTimer = setTimeout(() => {
    void store.fetchProjects(value);
  }, 250);
});

onMounted(() => {
  void store.fetchProjects(searchQuery.value);
});

onBeforeUnmount(() => {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
});

const createOpen = ref(false);
const createBusy = ref(false);
const createName = ref('');
const createSlug = ref('');
const createErrors = ref<Record<string, string>>({});
const createSubmitError = ref('');

function openCreate(): void {
  createName.value = '';
  createSlug.value = '';
  createErrors.value = {};
  createSubmitError.value = '';
  createOpen.value = true;
}

async function submitCreate(): Promise<void> {
  createErrors.value = {};
  createSubmitError.value = '';
  const parsed = createProjectSchema.safeParse({
    name: createName.value,
    slug: createSlug.value,
  });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '');
      if (key && !errors[key]) {
        errors[key] = issue.message;
      }
    }
    createErrors.value = errors;
    return;
  }
  createBusy.value = true;
  try {
    const project = await store.createProject(parsed.data);
    createOpen.value = false;
    toast.show(`已创建项目「${project.name}」`);
    void store.fetchProjects(searchQuery.value);
    await router.push(`/projects/${project.id}`);
  } catch (caught) {
    createSubmitError.value = caught instanceof ApiError ? caught.message : '创建项目失败，请稍后重试';
  } finally {
    createBusy.value = false;
  }
}

const renameOpen = ref(false);
const renameBusy = ref(false);
const renameTarget = ref<ProjectSummary | null>(null);
const renameName = ref('');
const renameError = ref('');
const renameSubmitError = ref('');

function openRename(project: ProjectSummary): void {
  renameTarget.value = project;
  renameName.value = project.name;
  renameError.value = '';
  renameSubmitError.value = '';
  renameOpen.value = true;
}

async function submitRename(): Promise<void> {
  if (!renameTarget.value) {
    return;
  }
  renameError.value = '';
  renameSubmitError.value = '';
  const parsed = updateProjectSchema.safeParse({ name: renameName.value });
  if (!parsed.success) {
    renameError.value = parsed.error.issues[0]?.message ?? '请检查项目名称';
    return;
  }
  renameBusy.value = true;
  try {
    await store.renameProject(renameTarget.value.id, parsed.data);
    renameOpen.value = false;
    toast.show('项目名称已更新');
  } catch (caught) {
    renameSubmitError.value = caught instanceof ApiError ? caught.message : '改名失败，请稍后重试';
  } finally {
    renameBusy.value = false;
  }
}

function draftTag(project: ProjectSummary): { variant: 'default' | 'blue' | 'mint' | 'warn'; label: string } {
  if (project.status === 'archived') {
    return { variant: 'warn', label: 'ARCHIVED · 只读' };
  }
  if (project.isPublishing) {
    return { variant: 'blue', label: '发布中...' };
  }
  if (project.draftStatus === 'empty') {
    return { variant: 'default', label: '草稿为空' };
  }
  if (project.draftStatus === 'unreleased') {
    return { variant: 'blue', label: '未发布 · 有草稿' };
  }
  if (project.draftStatus === 'changed') {
    return { variant: 'blue', label: '草稿有变更' };
  }
  return { variant: 'mint', label: '与最新一致' };
}

function openProject(project: ProjectSummary): void {
  void router.push(`/projects/${project.id}`);
}

function clearSearch(): void {
  searchQuery.value = '';
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  void store.fetchProjects('');
}

const importOpen = ref(false);
const archiveBusyId = ref<string | null>(null);
const exportBusyId = ref<string | null>(null);

async function onBackupImported(result: BackupImportResult): Promise<void> {
  importOpen.value = false;
  if (result.mode === 'new') {
    toast.show(`已导入项目「${result.project.name}」`);
  } else {
    toast.show(`已覆盖项目「${result.project.name}」，覆盖前自动备份已留存`);
  }
  await store.fetchProjects(searchQuery.value);
}

async function toggleArchive(project: ProjectSummary): Promise<void> {
  const blocked = archiveActionBlockedReason(project);
  if (blocked) {
    toast.show(blocked, 'danger');
    return;
  }
  if (archiveBusyId.value) {
    return;
  }
  const nextAction = project.status === 'archived' ? 'unarchive' : 'archive';
  archiveBusyId.value = project.id;
  try {
    const response =
      nextAction === 'unarchive'
        ? await projectsApi.unarchiveProject(project.id)
        : await projectsApi.archiveProject(project.id);
    store.syncProject(response.project);
    toast.show(
      nextAction === 'unarchive'
        ? `已解除归档「${response.project.name}」，恢复可编辑状态`
        : `已归档「${response.project.name}」，项目切换为只读`,
    );
  } catch (caught) {
    toast.show(
      mapProjectActionError(
        caught,
        nextAction === 'unarchive' ? '解除归档失败，请稍后重试' : '归档失败，请稍后重试',
      ),
      'danger',
    );
    if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
      void store.fetchProjects(searchQuery.value);
    }
  } finally {
    archiveBusyId.value = null;
  }
}

async function exportBackup(project: ProjectSummary): Promise<void> {
  if (exportBusyId.value) {
    return;
  }
  exportBusyId.value = project.id;
  try {
    const { blob, filename } = await backupsApi.exportProjectBackup(project.id);
    const name = filename ?? `${project.slug}-backup.rinova-project.zip`;
    saveBlob(blob, name);
    toast.show(`已导出项目备份 ${name}`);
  } catch (caught) {
    toast.show(mapBackupError(caught, '导出项目备份失败，请稍后重试'), 'danger');
  } finally {
    exportBusyId.value = null;
  }
}

const deleteTarget = ref<ProjectSummary | null>(null);
const deleteConfirmName = ref('');
const deleteBusy = ref(false);
const deleteError = ref('');

const deleteMatched = computed(() =>
  deleteTarget.value ? matchesDeleteConfirmName(deleteConfirmName.value, deleteTarget.value.name) : false,
);

function openDelete(project: ProjectSummary): void {
  deleteTarget.value = project;
  deleteConfirmName.value = '';
  deleteError.value = '';
}

function closeDelete(): void {
  if (deleteBusy.value) {
    return;
  }
  deleteTarget.value = null;
  deleteError.value = '';
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value;
  if (!target || deleteBusy.value || !deleteMatched.value) {
    return;
  }
  deleteBusy.value = true;
  deleteError.value = '';
  try {
    await projectsApi.deleteProject(target.id, { confirmName: deleteConfirmName.value.trim() });
    deleteTarget.value = null;
    toast.show(`已永久删除项目「${target.name}」`);
    await store.fetchProjects(searchQuery.value);
  } catch (caught) {
    deleteError.value = mapProjectActionError(caught, '永久删除失败，请稍后重试');
    if (caught instanceof ApiError && caught.status === 404) {
      deleteTarget.value = null;
      toast.show(deleteError.value, 'danger');
      void store.fetchProjects(searchQuery.value);
      return;
    }
    if (caught instanceof ApiError && (caught.status === 409 || caught.status === 400)) {
      void store.fetchProjects(searchQuery.value);
    }
  } finally {
    deleteBusy.value = false;
  }
}
</script>

<template>
  <div class="page-pad">
    <div class="page-head">
      <div>
        <div class="page-kicker">SHARED PROJECTS · R03</div>
        <h1 class="page-title">全部共享项目</h1>
      </div>
      <div class="head-actions">
        <input
          v-model="searchQuery"
          class="input project-search"
          placeholder="搜索项目名称或标识..."
          aria-label="搜索项目"
        />
        <RButton @click="importOpen = true">导入项目备份</RButton>
        <RButton variant="primary" @click="openCreate">+ 新建项目</RButton>
      </div>
    </div>

    <div v-if="store.error" class="form-error list-error" role="alert">
      {{ store.error }}
      <RButton size="sm" @click="store.fetchProjects(searchQuery)">重试</RButton>
    </div>
    <div v-else-if="store.loading && !store.loaded" class="empty-box mono">LOADING PROJECTS...</div>
    <div v-else-if="store.projects.length === 0" class="card-box empty-box">
      <template v-if="searchQuery.trim()">
        <div class="mono empty-kicker">NO MATCHING PROJECTS</div>
        <div class="empty-title">没有匹配的项目</div>
        <p class="field-hint">尝试更换关键词，或清空搜索查看全部共享项目。</p>
        <RButton @click="clearSearch">清空搜索</RButton>
      </template>
      <template v-else>
        <div class="mono empty-kicker">NO PROJECTS YET</div>
        <div class="empty-title">团队还没有项目</div>
        <p class="field-hint">新建首个图标项目，所有成员即可共同维护和发布。</p>
        <RButton variant="primary" @click="openCreate">+ 新建项目</RButton>
      </template>
    </div>

    <ul v-else class="project-list">
      <li v-for="(project, index) in store.projects" :key="project.id" class="row-line project-row">
        <div class="project-main" @click="openProject(project)">
          <span class="mono project-index">{{ String(index + 1).padStart(2, '0') }}</span>
          <span class="row-title">{{ project.name }}</span>
          <span class="mono project-slug">{{ project.slug }}</span>
          <RTag :variant="draftTag(project).variant">{{ draftTag(project).label }}</RTag>
        </div>
        <div class="project-side">
          <span class="mono project-meta">
            图标 {{ project.iconCount }} · 最新
            {{ project.latestReleaseId ? `已发布 ${project.releaseCount} 版` : '未发布' }} · 创建者
            {{ project.creatorName }} · 更新于 {{ formatDateTime(project.updatedAt) }}
          </span>
          <RButton
            v-if="canExportProjectBackup(project, auth.user)"
            size="sm"
            :disabled="exportBusyId === project.id"
            @click="exportBackup(project)"
          >
            {{ exportBusyId === project.id ? 'EXPORTING...' : '导出备份' }}
          </RButton>
          <RButton
            v-if="canManageProjectArchive(project, auth.user)"
            size="sm"
            :disabled="archiveBusyId === project.id || Boolean(archiveActionBlockedReason(project))"
            :title="
              archiveActionBlockedReason(project) ||
              (project.status === 'archived' ? '解除归档后恢复编辑与发布' : '归档后项目切换为只读')
            "
            @click="toggleArchive(project)"
          >
            {{
              archiveBusyId === project.id
                ? 'PROCESSING...'
                : project.status === 'archived'
                  ? '解除归档'
                  : '归档'
            }}
          </RButton>
          <RButton
            v-if="canPermanentDeleteProject(project, auth.user)"
            size="sm"
            variant="danger"
            @click="openDelete(project)"
          >
            永久删除
          </RButton>
          <RButton size="sm" @click="openRename(project)">改名</RButton>
          <RButton size="sm" variant="primary" @click="openProject(project)">打开 →</RButton>
        </div>
      </li>
    </ul>

    <RModal :open="createOpen" title="新建共享项目" size="sm" @close="createOpen = false">
      <form class="modal-form" novalidate @submit.prevent="submitCreate">
        <RInput
          v-model="createName"
          label="项目名称"
          placeholder="例如：运营中台"
          autocomplete="off"
          autofocus
          :error="createErrors.name"
        />
        <RInput
          v-model="createSlug"
          label="项目标识（用于 ZIP 包名，选填）"
          placeholder="例如：ops-console"
          mono
          autocomplete="off"
          hint="仅支持小写字母、数字和单个连字符；留空将根据项目名称自动生成。"
          :error="createErrors.slug"
        />
        <p class="field-hint">
          新项目默认字体名和基础 Class 为 <span class="mono">iconfont</span>，前缀为
          <span class="mono">icon-</span>，全体成员立即可见并协作。
        </p>
        <div v-if="createSubmitError" class="form-error" role="alert">{{ createSubmitError }}</div>
      </form>
      <template #footer>
        <RButton :disabled="createBusy" @click="createOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="createBusy" @click="submitCreate">
          {{ createBusy ? 'CREATING...' : '创建项目' }}
        </RButton>
      </template>
    </RModal>

    <RModal :open="renameOpen" title="修改项目名称" size="sm" @close="renameOpen = false">
      <form class="modal-form" novalidate @submit.prevent="submitRename">
        <RInput
          v-model="renameName"
          label="项目名称"
          placeholder="输入新的项目名称"
          autocomplete="off"
          autofocus
          :error="renameError"
        />
        <p class="field-hint">仅修改项目显示名称，项目标识与图标内容保持不变。</p>
        <div v-if="renameSubmitError" class="form-error" role="alert">{{ renameSubmitError }}</div>
      </form>
      <template #footer>
        <RButton :disabled="renameBusy" @click="renameOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="renameBusy" @click="submitRename">
          {{ renameBusy ? 'SAVING...' : '保存名称' }}
        </RButton>
      </template>
    </RModal>

    <RModal
      :open="Boolean(deleteTarget)"
      title="永久删除已归档项目"
      size="sm"
      @close="closeDelete"
    >
      <template v-if="deleteTarget">
        <div class="mono delete-kicker">PERMANENT DELETE · R22</div>
        <div class="card-box danger-card">
          此操作<strong>无法撤销</strong>。将永久清除「<strong>{{ deleteTarget.name }}</strong>」的全部图标、配置、草稿、历史版本与资源包（不影响其他项目与共享图库）。
        </div>
        <form class="modal-form" novalidate @submit.prevent="confirmDelete">
          <RInput
            v-model="deleteConfirmName"
            :label="`请输入项目名称「${deleteTarget.name}」以确认删除`"
            :placeholder="deleteTarget.name"
            autocomplete="off"
            autofocus
            mono
          />
          <p class="field-hint">名称必须与项目名称完全一致（忽略首尾空格）后，删除按钮才会启用。</p>
          <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
        </form>
      </template>
      <template #footer>
        <RButton :disabled="deleteBusy" @click="closeDelete">取消</RButton>
        <RButton variant="danger" :disabled="deleteBusy || !deleteMatched" @click="confirmDelete">
          {{ deleteBusy ? 'DELETING...' : '永久删除' }}
        </RButton>
      </template>
    </RModal>

    <BackupImportModal
      :open="importOpen"
      @close="importOpen = false"
      @imported="onBackupImported"
    />
  </div>
</template>

<style scoped>
.head-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.project-search {
  width: 220px;
}

.project-row {
  align-items: center;
}

.project-main {
  display: flex;
  align-items: baseline;
  gap: 14px;
  flex-wrap: wrap;
  cursor: pointer;
  min-width: 0;
}

.project-main:hover .row-title {
  color: var(--klein);
}

.project-main .row-title {
  transition: color 0.12s var(--ease);
}

.project-index {
  color: var(--ink-3);
  font-size: 12px;
}

.project-slug {
  font-size: 11.5px;
  color: var(--ink-3);
}

.project-side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.project-meta {
  font-size: 11px;
  color: var(--ink-3);
  margin-right: 6px;
}

.empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 20px;
  text-align: center;
}

.empty-kicker {
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.empty-title {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.list-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.delete-kicker {
  font-size: 10.5px;
  color: var(--danger);
  letter-spacing: 0.04em;
}

.danger-card {
  border-left: 4px solid var(--danger);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-2);
}
</style>
