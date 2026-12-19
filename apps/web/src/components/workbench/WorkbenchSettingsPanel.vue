<script setup lang="ts">
import {
  fontConfigSchema,
  type FontFormat,
  type ProjectSummary,
  updateProjectSchema,
} from '@rinova/shared';
import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { backupsApi } from '../../api/backups';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { mapBackupError } from '../../utils/backup';
import { saveBlob } from '../../utils/download';
import { toFriendlyErrorMessage } from '../../utils/error-messages';
import {
  canManageProjectArchive,
  matchesDeleteConfirmName,
} from '../../utils/project-admin';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';

const props = defineProps<{
  project: ProjectSummary;
}>();

const emit = defineEmits<{
  updated: [project: ProjectSummary];
}>();

const auth = useAuthStore();
const router = useRouter();
const toast = useToastStore();

const basicForm = reactive({
  name: '',
  description: '',
});
const basicBusy = ref(false);
const basicError = ref('');

const fontForm = reactive({
  fontName: '',
  baseClass: '',
  prefix: '',
  fontDir: '',
  fileName: '',
  formats: [] as FontFormat[],
});
const fontBusy = ref(false);
const fontError = ref('');

const exporting = ref(false);
const archiveOpen = ref(false);
const archiveBusy = ref(false);
const deleteOpen = ref(false);
const deleteConfirmName = ref('');
const deleteBusy = ref(false);
const deleteError = ref('');

const isActive = computed(() => props.project.status === 'active');
const canArchive = computed(() => canManageProjectArchive(props.project, auth.user));
const canDelete = computed(() => auth.user?.role === 'admin');
const deleteMatched = computed(() =>
  matchesDeleteConfirmName(deleteConfirmName.value, props.project.name),
);

function syncFromProject(project: ProjectSummary): void {
  basicForm.name = project.name;
  basicForm.description = project.description ?? '';
  fontForm.fontName = project.fontConfig.fontName;
  fontForm.baseClass = project.fontConfig.baseClass;
  fontForm.prefix = project.fontConfig.prefix;
  fontForm.fontDir = project.fontConfig.fontDir;
  fontForm.fileName = project.fontConfig.fileName;
  fontForm.formats = [...project.fontConfig.formats];
}

watch(
  () => props.project,
  (project) => syncFromProject(project),
  { immediate: true },
);

const cssPreview = computed(() => {
  const dir = fontForm.fontDir.trim()
    ? `${fontForm.fontDir.trim().replace(/\/+$/, '')}/`
    : '';
  const name = fontForm.fileName.trim() || 'iconfont';
  const family = fontForm.fontName.trim() || 'iconfont';
  const srcParts = fontForm.formats.map(
    (fmt) => `url('./${dir}${name}.${fmt}') format('${fmt === 'ttf' ? 'truetype' : fmt}')`,
  );
  return `@font-face {
  font-family: "${family}";
  src: ${srcParts.length > 0 ? srcParts.join(',\n       ') : '/* 未选择字体格式 */'};
}

.${fontForm.baseClass || 'iconfont'} { font-family: "${family}" !important; }
.${fontForm.prefix || 'icon-'}home::before { content: "\\e001"; }`;
});

function toggleFormat(format: FontFormat): void {
  if (!isActive.value) {
    return;
  }
  if (fontForm.formats.includes(format)) {
    fontForm.formats = fontForm.formats.filter((item) => item !== format);
  } else {
    fontForm.formats = (['woff2', 'woff', 'ttf'] as FontFormat[]).filter(
      (item) => item === format || fontForm.formats.includes(item),
    );
  }
}

async function saveBasic(): Promise<void> {
  basicError.value = '';
  const parsed = updateProjectSchema.safeParse({
    name: basicForm.name,
    description: basicForm.description,
  });
  if (!parsed.success) {
    basicError.value = parsed.error.issues[0]?.message ?? '请检查输入';
    return;
  }
  basicBusy.value = true;
  try {
    const res = await projectsApi.rename(props.project.id, parsed.data);
    emit('updated', res.project);
    toast.show('已保存项目基础信息');
  } catch (error) {
    basicError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '保存失败')
        : '保存失败';
  } finally {
    basicBusy.value = false;
  }
}

async function saveFontConfig(): Promise<void> {
  fontError.value = '';
  const parsed = fontConfigSchema.safeParse({
    fontName: fontForm.fontName,
    baseClass: fontForm.baseClass,
    prefix: fontForm.prefix,
    fontDir: fontForm.fontDir,
    fileName: fontForm.fileName,
    formats: fontForm.formats,
  });
  if (!parsed.success) {
    fontError.value = parsed.error.issues[0]?.message ?? '字体配置有误';
    return;
  }
  fontBusy.value = true;
  try {
    const res = await projectsApi.updateFontConfig(props.project.id, parsed.data);
    emit('updated', res.project);
    toast.show('已保存字体编译配置');
  } catch (error) {
    fontError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '保存字体配置失败')
        : '保存字体配置失败';
  } finally {
    fontBusy.value = false;
  }
}

async function exportProjectBackup(): Promise<void> {
  exporting.value = true;
  try {
    const result = await backupsApi.exportProjectBackup(props.project.id);
    saveBlob(result.blob, result.filename ?? `${props.project.slug}-backup.zip`);
    toast.show(`已导出项目「${props.project.name}」备份`);
  } catch (error) {
    toast.show(mapBackupError(error, '导出项目备份失败'), 'danger');
  } finally {
    exporting.value = false;
  }
}

async function toggleArchive(): Promise<void> {
  archiveBusy.value = true;
  try {
    const res =
      props.project.status === 'archived'
        ? await projectsApi.unarchiveProject(props.project.id)
        : await projectsApi.archiveProject(props.project.id);
    emit('updated', res.project);
    archiveOpen.value = false;
    toast.show(res.project.status === 'archived' ? '项目已归档' : '项目已解除归档');
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '操作失败')
        : '操作失败',
      'danger',
    );
  } finally {
    archiveBusy.value = false;
  }
}

async function confirmPermanentDelete(): Promise<void> {
  if (!deleteMatched.value) {
    return;
  }
  deleteBusy.value = true;
  deleteError.value = '';
  try {
    await projectsApi.deleteProject(props.project.id, {
      confirmName: deleteConfirmName.value.trim(),
    });
    toast.show(`已永久删除项目「${props.project.name}」`);
    deleteOpen.value = false;
    await router.push('/projects');
  } catch (error) {
    deleteError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '永久删除失败')
        : '永久删除失败';
  } finally {
    deleteBusy.value = false;
  }
}
</script>

<template>
  <div class="settings-wrap">
    <!-- 1. Basic Info -->
    <section class="settings-card">
      <div class="sc-head">
        <div>
          <h3 class="sc-title">基础信息</h3>
          <p class="sc-desc">项目标识用于生成下载压缩包文件名，创建后保持只读。</p>
        </div>
        <RTag>{{ project.creatorName || '成员' }} 创建</RTag>
      </div>

      <div v-if="basicError" class="form-error">{{ basicError }}</div>

      <div class="grid-2">
        <RInput
          v-model="basicForm.name"
          label="项目名称"
          :disabled="!isActive"
        />
        <RInput
          :model-value="project.slug"
          label="项目英文标识（只读）"
          disabled
        />
      </div>

      <div class="field">
        <label class="field-label">项目简介</label>
        <textarea
          v-model="basicForm.description"
          class="textarea"
          style="min-height: 76px; font-family: var(--sans)"
          :disabled="!isActive"
          placeholder="简要描述项目的业务用途与图标风格…"
        ></textarea>
      </div>

      <div class="sc-foot">
        <RButton
          variant="primary"
          :disabled="!isActive || basicBusy"
          @click="saveBasic"
        >
          {{ basicBusy ? '保存中…' : '保存基础信息' }}
        </RButton>
      </div>
    </section>

    <!-- 2. Font Compilation Config -->
    <section class="settings-card">
      <div class="sc-head">
        <div>
          <h3 class="sc-title">字体编译与样式配置</h3>
          <p class="sc-desc">
            修改基础 Class 或图标前缀会影响已有字体引用，下次发布时将在失效引用确认步骤中提示。
          </p>
        </div>
      </div>

      <div v-if="fontError" class="form-error">{{ fontError }}</div>

      <div class="grid-2">
        <RInput v-model="fontForm.fontName" label="字体名称（font-family）" :disabled="!isActive" />
        <RInput v-model="fontForm.baseClass" label="基础样式类（Base Class）" :disabled="!isActive" />
        <RInput v-model="fontForm.prefix" label="图标类名前缀（Prefix）" :disabled="!isActive" />
        <RInput v-model="fontForm.fontDir" label="包内字体相对目录" placeholder="fonts/" :disabled="!isActive" />
        <RInput v-model="fontForm.fileName" label="输出文件名主体" :disabled="!isActive" />
        <div class="field">
          <span class="field-label">输出字体格式</span>
          <div class="fmt-checks">
            <div
              v-for="fmt in (['woff2', 'woff', 'ttf'] as FontFormat[])"
              :key="fmt"
              class="fmt-chip"
              :class="{ active: fontForm.formats.includes(fmt), disabled: !isActive }"
            >
              <RCheckbox
                :model-value="fontForm.formats.includes(fmt)"
                :disabled="!isActive"
                :aria-label="fmt.toUpperCase()"
                @update:model-value="toggleFormat(fmt)"
              >
                <span class="mono">{{ fmt.toUpperCase() }}</span>
              </RCheckbox>
            </div>
          </div>
        </div>
      </div>

      <div class="field">
        <span class="field-label">实时生成的 CSS 预览</span>
        <pre class="code">{{ cssPreview }}</pre>
      </div>

      <div class="sc-foot">
        <RButton
          variant="primary"
          :disabled="!isActive || fontBusy"
          @click="saveFontConfig"
        >
          {{ fontBusy ? '保存中…' : '保存字体配置' }}
        </RButton>
      </div>
    </section>

    <!-- 3. Backup & Archive -->
    <section class="settings-card">
      <div class="sc-head">
        <div>
          <h3 class="sc-title">备份与归档管理</h3>
          <p class="sc-desc">归档后的项目进入只读状态，已发布的历史版本仍可在首页正常浏览与下载。</p>
        </div>
      </div>

      <div class="action-rows">
        <div class="action-row">
          <div>
            <strong>导出单项目完整备份</strong>
            <p class="sc-desc">包含全部草稿图标、分组、编码映射与历史发布包。</p>
          </div>
          <RButton :disabled="exporting" @click="exportProjectBackup">
            {{ exporting ? '导出中…' : '导出备份 ZIP' }}
          </RButton>
        </div>

        <div class="action-row">
          <div>
            <strong>{{ project.status === 'archived' ? '解除项目归档' : '归档此项目' }}</strong>
            <p class="sc-desc">
              {{ canArchive ? '创建者与管理员可操作；发布进行中暂不可归档。' : '仅项目创建者或管理员可操作。' }}
            </p>
          </div>
          <RButton
            :disabled="!canArchive || project.isPublishing"
            @click="archiveOpen = true"
          >
            {{ project.status === 'archived' ? '解除归档' : '归档项目' }}
          </RButton>
        </div>
      </div>
    </section>

    <!-- 4. Danger Zone (Admin only) -->
    <section v-if="canDelete" class="settings-card danger-card">
      <div class="sc-head">
        <div>
          <h3 class="sc-title" style="color: var(--danger)">危险操作区</h3>
          <p class="sc-desc">仅已归档的项目可永久删除。删除后不可撤销，请提前导出备份。</p>
        </div>
      </div>

      <div class="action-row">
        <div>
          <strong>永久删除项目</strong>
          <p class="sc-desc">
            {{ project.status === 'archived' ? '须输入完整项目名称二次确认。' : '请先将项目归档后再执行永久删除。' }}
          </p>
        </div>
        <RButton
          variant="danger"
          :disabled="project.status !== 'archived'"
          @click="deleteConfirmName = ''; deleteError = ''; deleteOpen = true"
        >
          永久删除
        </RButton>
      </div>
    </section>

    <!-- Archive Modal -->
    <RModal
      :open="archiveOpen"
      :title="project.status === 'archived' ? '解除归档' : '归档项目'"
      size="sm"
      @close="archiveOpen = false"
    >
      <p style="color: var(--ink-2); line-height: 1.6">
        {{
          project.status === 'archived'
            ? `确定解除归档「${project.name}」？恢复后全员可继续维护草稿。`
            : `确定归档「${project.name}」？归档后该项目变为只读状态。`
        }}
      </p>
      <template #footer>
        <RButton @click="archiveOpen = false">取消</RButton>
        <RButton
          :variant="project.status === 'archived' ? 'primary' : 'danger'"
          :disabled="archiveBusy"
          @click="toggleArchive"
        >
          {{ archiveBusy ? '处理中…' : '确认' }}
        </RButton>
      </template>
    </RModal>

    <!-- Permanent Delete Modal -->
    <RModal
      :open="deleteOpen"
      title="永久删除项目"
      size="sm"
      @close="deleteOpen = false"
    >
      <div v-if="deleteError" class="form-error">{{ deleteError }}</div>
      <div style="display: flex; flex-direction: column; gap: 12px">
        <div class="banner-warn" style="padding: 10px 12px; border: 1px solid var(--line)">
          删除后将无法恢复该项目的所有图标、编码与历史版本包。
        </div>
        <RInput
          v-model="deleteConfirmName"
          :label="`请输入完整项目名称「${project.name}」确认`"
          :placeholder="project.name"
        />
      </div>
      <template #footer>
        <RButton @click="deleteOpen = false">取消</RButton>
        <RButton
          variant="danger"
          :disabled="!deleteMatched || deleteBusy"
          @click="confirmPermanentDelete"
        >
          {{ deleteBusy ? '删除中…' : '确认永久删除' }}
        </RButton>
      </template>
    </RModal>
  </div>
</template>

<style scoped>
.settings-wrap {
  max-width: 940px;
  margin: 0 auto;
  padding: 28px 24px 80px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.settings-card {
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.danger-card {
  background: var(--danger-soft);
  border-color: rgba(197, 48, 48, 0.32);
}

.sc-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 12px;
}

.sc-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.sc-desc {
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink-2);
}

.sc-foot {
  display: flex;
  justify-content: flex-end;
  padding-top: 6px;
}

.fmt-checks {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.fmt-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--line);
  background: var(--bg);
  cursor: pointer;
  font-size: 12px;
}

.fmt-chip.active {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.fmt-chip.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.action-rows {
  display: flex;
  flex-direction: column;
}

.action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
  flex-wrap: wrap;
}

.action-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}
</style>
