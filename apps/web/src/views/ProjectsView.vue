<script setup lang="ts">
import {
  createProjectSchema,
  updateProjectSchema,
  type ProjectSummary,
} from '@rinova/shared';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RTag from '../components/base/RTag.vue';
import { useProjectsStore } from '../stores/projects';
import { useToastStore } from '../stores/toast';
import { formatDateTime } from '../utils/format';

const store = useProjectsStore();
const toast = useToastStore();
const router = useRouter();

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
</style>
