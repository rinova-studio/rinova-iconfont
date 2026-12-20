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
import { projectsApi } from '../../api/projects';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { mapBackupError } from '../../utils/backup';
import { saveBlob } from '../../utils/download';
import { formatErrorMessage } from '../../utils/error-messages';
import { canManageProjectArchive, matchesDeleteConfirmName } from '../../utils/project-admin';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';

type SettingsSection = 'basic' | 'font' | 'backup' | 'danger';

const props = defineProps<{
  project: ProjectSummary;
}>();

const emit = defineEmits<{
  updated: [project: ProjectSummary];
  dirtyChange: [dirty: boolean];
}>();

const auth = useAuthStore();
const router = useRouter();
const toast = useToastStore();

const activeSection = ref<SettingsSection>('basic');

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

const basicDirty = computed(
  () =>
    basicForm.name !== props.project.name ||
    basicForm.description !== (props.project.description ?? ''),
);

const fontDirty = computed(
  () =>
    fontForm.fontName !== props.project.fontConfig.fontName ||
    fontForm.baseClass !== props.project.fontConfig.baseClass ||
    fontForm.prefix !== props.project.fontConfig.prefix ||
    fontForm.fontDir !== props.project.fontConfig.fontDir ||
    fontForm.fileName !== props.project.fontConfig.fileName ||
    fontForm.formats.join(',') !== props.project.fontConfig.formats.join(','),
);

const hasUnsaved = computed(() => basicDirty.value || fontDirty.value);

watch(hasUnsaved, (val) => {
  emit('dirtyChange', val);
});

const sections = computed<Array<{ id: SettingsSection; label: string; dirty?: boolean }>>(() => [
  { id: 'basic', label: '基础信息', dirty: basicDirty.value },
  { id: 'font', label: '字体编译与样式配置', dirty: fontDirty.value },
  { id: 'backup', label: '备份与归档管理' },
  { id: 'danger', label: '危险操作' },
]);

const cssPreview = computed(() => {
  const dir = fontForm.fontDir.trim() ? `${fontForm.fontDir.trim().replace(/\/+$/, '')}/` : '';
  const name = fontForm.fileName.trim() || 'iconfont';
  const family = fontForm.fontName.trim() || 'iconfont';
  const srcParts = fontForm.formats.map(
    (fmt) => `url('./${dir}${name}.${fmt}') format('${fmt === 'ttf' ? 'truetype' : fmt}')`,
  );
  return `@font-face {
  font-family: "${family}";
  src: ${srcParts.length > 0 ? srcParts.join(',\n       ') : '/* 请至少选择一种字体格式 */'};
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

async function saveBasic(): Promise<boolean> {
  basicError.value = '';
  const parsed = updateProjectSchema.safeParse({
    name: basicForm.name.trim(),
    description: basicForm.description.trim(),
  });
  if (!parsed.success) {
    basicError.value = parsed.error.issues[0]?.message ?? '请检查输入';
    return false;
  }
  basicBusy.value = true;
  try {
    const res = await projectsApi.rename(props.project.id, parsed.data);
    emit('updated', res.project);
    toast.show('已保存项目基础信息');
    return true;
  } catch (error) {
    basicError.value = formatErrorMessage(error, '保存基础信息失败');
    return false;
  } finally {
    basicBusy.value = false;
  }
}

async function saveFontConfig(): Promise<boolean> {
  fontError.value = '';
  const parsed = fontConfigSchema.safeParse({
    fontName: fontForm.fontName.trim(),
    baseClass: fontForm.baseClass.trim(),
    prefix: fontForm.prefix.trim(),
    fontDir: fontForm.fontDir.trim(),
    fileName: fontForm.fileName.trim(),
    formats: fontForm.formats,
  });
  if (!parsed.success) {
    fontError.value = parsed.error.issues[0]?.message ?? '请检查字体配置';
    return false;
  }
  fontBusy.value = true;
  try {
    const res = await projectsApi.updateFontConfig(props.project.id, parsed.data);
    emit('updated', res.project);
    toast.show('已保存字体编译与样式配置');
    return true;
  } catch (error) {
    fontError.value = formatErrorMessage(error, '保存字体配置失败');
    return false;
  } finally {
    fontBusy.value = false;
  }
}

async function saveAllPending(): Promise<boolean> {
  if (basicDirty.value) {
    const ok = await saveBasic();
    if (!ok) {
      return false;
    }
  }
  if (fontDirty.value) {
    const ok = await saveFontConfig();
    if (!ok) {
      return false;
    }
  }
  return true;
}

function discardAllPending(): void {
  syncFromProject(props.project);
  basicError.value = '';
  fontError.value = '';
}

async function exportProjectBackup(): Promise<void> {
  exporting.value = true;
  try {
    const res = await backupsApi.exportProjectBackup(props.project.id);
    saveBlob(res.blob, res.filename ?? `${props.project.slug}-backup.zip`);
    toast.show('已导出当前项目完整备份');
  } catch (error) {
    toast.show(mapBackupError(error, '导出项目备份失败'), 'danger');
  } finally {
    exporting.value = false;
  }
}

async function toggleArchive(): Promise<void> {
  archiveBusy.value = true;
  try {
    const res = isActive.value
      ? await projectsApi.archiveProject(props.project.id)
      : await projectsApi.unarchiveProject(props.project.id);
    archiveOpen.value = false;
    emit('updated', res.project);
    toast.show(isActive.value ? '项目已归档' : '项目已解除归档');
  } catch (error) {
    toast.show(formatErrorMessage(error, '操作失败'), 'danger');
  } finally {
    archiveBusy.value = false;
  }
}

async function confirmDelete(): Promise<void> {
  if (!deleteMatched.value) {
    return;
  }
  deleteBusy.value = true;
  deleteError.value = '';
  try {
    await projectsApi.deleteProject(props.project.id, {
      confirmName: deleteConfirmName.value.trim(),
    });
    deleteOpen.value = false;
    toast.show(`已永久删除项目「${props.project.name}」`);
    await router.push('/projects');
  } catch (error) {
    deleteError.value = formatErrorMessage(error, '删除项目失败');
  } finally {
    deleteBusy.value = false;
  }
}

defineExpose({
  hasUnsaved,
  saveAllPending,
  discardAllPending,
});
</script>

<template>
  <div class="settings-layout">
    <!-- Continuous 4-category left rail preserving unsaved edits across switches -->
    <aside class="settings-rail" aria-label="项目设置分类">
      <div class="rail-head">项目设置</div>
      <nav class="rail-menu">
        <button
          v-for="item in sections"
          :key="item.id"
          type="button"
          class="rail-item"
          :class="{ active: activeSection === item.id }"
          @click="activeSection = item.id"
        >
          <span>{{ item.label }}</span>
          <span v-if="item.dirty" class="unsaved-dot" title="有未保存修改" />
        </button>
      </nav>
    </aside>

    <div class="settings-main">
      <!-- 1. Basic Info -->
      <section v-show="activeSection === 'basic'" class="settings-panel">
        <header class="panel-head">
          <div>
            <h2>基础信息</h2>
            <p class="field-hint">修改项目名称与简介；英文标识 slug 在创建时固定以确保导出路径与 MCP 引用稳定。</p>
          </div>
          <span v-if="basicDirty" class="tag tag-warn">有未保存修改</span>
        </header>

        <div v-if="basicError" class="form-error" role="alert">{{ basicError }}</div>

        <div class="settings-form">
          <div class="field">
            <label class="field-label">项目英文标识 (slug)</label>
            <input :value="project.slug" type="text" class="input mono" disabled />
          </div>
          <div class="field">
            <label class="field-label">项目名称</label>
            <input v-model="basicForm.name" type="text" class="input" :disabled="!isActive" />
          </div>
          <div class="field">
            <label class="field-label">项目说明</label>
            <textarea
              v-model="basicForm.description"
              class="textarea"
              rows="3"
              :disabled="!isActive"
            />
          </div>
          <div class="panel-foot">
            <button
              type="button"
              class="btn"
              :disabled="!basicDirty"
              @click="
                basicForm.name = project.name;
                basicForm.description = project.description ?? '';
              "
            >
              还原
            </button>
            <button
              type="button"
              class="btn btn-blue"
              :disabled="!isActive || !basicDirty || basicBusy"
              @click="saveBasic"
            >
              {{ basicBusy ? '保存中...' : '保存基础信息' }}
            </button>
          </div>
        </div>
      </section>

      <!-- 2. Font & Style Config -->
      <section v-show="activeSection === 'font'" class="settings-panel">
        <header class="panel-head">
          <div>
            <h2>字体编译与样式配置</h2>
            <p class="field-hint">配置发布 ZIP 中的字体族名称、CSS 类名前缀与产物格式，下次发布时生效。</p>
          </div>
          <span v-if="fontDirty" class="tag tag-warn">有未保存修改</span>
        </header>

        <div v-if="fontError" class="form-error" role="alert">{{ fontError }}</div>

        <div class="settings-form">
          <div class="grid-2">
            <div class="field">
              <label class="field-label">Font Family 名称</label>
              <input v-model="fontForm.fontName" type="text" class="input mono" :disabled="!isActive" />
            </div>
            <div class="field">
              <label class="field-label">基础类名 (baseClass)</label>
              <input v-model="fontForm.baseClass" type="text" class="input mono" :disabled="!isActive" />
            </div>
            <div class="field">
              <label class="field-label">图标类名前缀 (prefix)</label>
              <input v-model="fontForm.prefix" type="text" class="input mono" :disabled="!isActive" />
            </div>
            <div class="field">
              <label class="field-label">产物文件名 (fileName)</label>
              <input v-model="fontForm.fileName" type="text" class="input mono" :disabled="!isActive" />
            </div>
          </div>

          <div class="field">
            <label class="field-label">字体子目录 (fontDir，可选)</label>
            <input
              v-model="fontForm.fontDir"
              type="text"
              class="input mono"
              placeholder="如 fonts/，留空则与 CSS 同级"
              :disabled="!isActive"
            />
          </div>

          <div class="field">
            <label class="field-label">编译字体格式</label>
            <div class="format-checks">
              <RCheckbox
                v-for="fmt in (['woff2', 'woff', 'ttf'] as FontFormat[])"
                :key="fmt"
                :model-value="fontForm.formats.includes(fmt)"
                :disabled="!isActive"
                class="fmt-opt"
                @change="toggleFormat(fmt)"
              >
                <span class="mono">{{ fmt.toUpperCase() }}</span>
              </RCheckbox>
            </div>
          </div>

          <div class="field">
            <label class="field-label">生成 CSS 预览</label>
            <pre class="code">{{ cssPreview }}</pre>
          </div>

          <div class="panel-foot">
            <button type="button" class="btn" :disabled="!fontDirty" @click="syncFromProject(project)">
              还原
            </button>
            <button
              type="button"
              class="btn btn-blue"
              :disabled="!isActive || !fontDirty || fontBusy"
              @click="saveFontConfig"
            >
              {{ fontBusy ? '保存中...' : '保存字体配置' }}
            </button>
          </div>
        </div>
      </section>

      <!-- 3. Backup & Archive Management -->
      <section v-show="activeSection === 'backup'" class="settings-panel">
        <header class="panel-head">
          <div>
            <h2>备份与归档管理</h2>
            <p class="field-hint">
              导出单项目独立备份包或调整项目归档状态；已归档项目保持只读，首页与 MCP 仍可继续读取历史发布版本。
            </p>
          </div>
        </header>

        <div class="card-box danger-stack">
          <div class="danger-row">
            <div>
              <strong>导出「{{ project.name }}」完整项目备份 ZIP</strong>
              <p class="field-hint">包含全部草稿图标、分组、光学参数、字体配置与历史发布记录，适合单项目迁移与长期归档。</p>
            </div>
            <button
              type="button"
              class="btn btn-blue"
              :disabled="exporting"
              @click="exportProjectBackup"
            >
              <AppIcon name="download" :size="14" />
              <span>{{ exporting ? '打包中...' : '导出项目备份' }}</span>
            </button>
          </div>

          <div class="danger-row danger-row-sep">
            <div>
              <strong>{{ isActive ? '归档项目' : '解除项目归档' }}</strong>
              <p class="field-hint">
                {{
                  isActive
                    ? hasUnsaved
                      ? '检测到当前项目设置存在未保存修改，请先保存或还原后再执行归档。'
                      : '归档后项目停止编辑与新版本发布，已发布的图标库仍可被首页与 MCP 正常读取。'
                    : '解除归档后可重新向草稿添加图标并发布新版本。'
                }}
              </p>
            </div>
            <button
              type="button"
              class="btn"
              :disabled="!canArchive || (isActive && hasUnsaved)"
              @click="archiveOpen = true"
            >
              {{ isActive ? '归档项目' : '解除归档' }}
            </button>
          </div>
        </div>
      </section>

      <!-- 4. Danger Zone (Permanent Delete Only) -->
      <section v-show="activeSection === 'danger'" class="settings-panel">
        <header class="panel-head">
          <div>
            <h2>危险操作</h2>
            <p class="field-hint">永久删除仅面向已归档项目且需管理员二次核对项目名称，删除后不可恢复。</p>
          </div>
        </header>

        <div class="card-box">
          <div class="danger-row">
            <div>
              <strong style="color: var(--danger)">永久删除项目</strong>
              <p class="field-hint">
                {{
                  isActive
                    ? '请先在「备份与归档管理」中归档该项目，再由管理员执行永久删除。'
                    : '永久移除项目草稿、所有历史版本记录与磁盘产物，操作不可撤销。'
                }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-danger"
              :disabled="isActive || !canDelete"
              @click="
                deleteConfirmName = '';
                deleteError = '';
                deleteOpen = true;
              "
            >
              永久删除
            </button>
          </div>
        </div>
      </section>
    </div>

    <RModal
      :open="archiveOpen"
      :title="isActive ? '确认归档项目' : '确认解除归档'"
      size="sm"
      @close="archiveOpen = false"
    >
      <p class="field-hint">
        {{
          isActive
            ? `确认将项目「${project.name}」归档为只读状态？`
            : `确认将项目「${project.name}」恢复为可编辑状态？`
        }}
      </p>
      <template #footer>
        <RButton @click="archiveOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="archiveBusy" @click="toggleArchive">
          {{ archiveBusy ? '处理中...' : '确认' }}
        </RButton>
      </template>
    </RModal>

    <RModal :open="deleteOpen" title="永久删除项目" size="sm" @close="deleteOpen = false">
      <div class="settings-form">
        <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
        <p class="field-hint">
          请输入项目名称 <strong>{{ project.name }}</strong> 以确认永久删除。
        </p>
        <RInput v-model="deleteConfirmName" :placeholder="project.name" />
      </div>
      <template #footer>
        <RButton @click="deleteOpen = false">取消</RButton>
        <RButton
          variant="danger"
          :disabled="!deleteMatched || deleteBusy"
          @click="confirmDelete"
        >
          {{ deleteBusy ? '删除中...' : '永久删除' }}
        </RButton>
      </template>
    </RModal>
  </div>
</template>

<style scoped>
.settings-layout {
  height: 100%;
  min-height: 0;
  display: flex;
}

.settings-rail {
  width: clamp(220px, 22vw, 320px);
  flex-shrink: 0;
  border-right: 1px solid var(--line);
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
}

.rail-head {
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-2);
}

.rail-menu {
  display: flex;
  flex-direction: column;
}

.rail-item {
  width: 100%;
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  color: var(--ink-2);
  text-align: left;
  transition: background 0.12s, color 0.12s;
}

.rail-item:hover {
  background: var(--bg);
  color: var(--ink);
}

.rail-item.active {
  background: var(--bg);
  color: var(--ink);
  font-weight: 600;
  box-shadow: inset 3px 0 0 var(--accent);
}

.unsaved-dot {
  width: 7px;
  height: 7px;
  background: var(--warn);
}

.settings-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 24px var(--pad) 64px;
}

.settings-panel {
  max-width: 740px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--line);
}

.panel-head h2 {
  font-size: 18px;
  font-weight: 700;
  margin-bottom: 4px;
}

.settings-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.format-checks {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
}

.fmt-opt {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  cursor: pointer;
}

.panel-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
}

.danger-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.danger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.danger-row-sep {
  padding-top: 16px;
  border-top: 1px solid var(--line);
}

@media (max-width: 820px) {
  .settings-layout {
    flex-direction: column;
  }

  .settings-rail {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}
</style>
