<script setup lang="ts">
import type { AdminUser, ProjectSummary } from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { ApiError, apiGet } from '../../api/client';
import {
  backupsApi,
  type BackupAnalysisResult,
  type BackupConflictProject,
  type BackupImportFields,
  type BackupImportResult,
  type BackupImportMode,
} from '../../api/backups';
import { projectsApi } from '../../api/projects';
import { useAuthStore } from '../../stores/auth';
import { mapBackupError, isStaleBackupError } from '../../utils/backup';
import { formatDateTime } from '../../utils/format';
import {
  validateNewProjectNameInput,
  validateOverwriteSelection,
} from '../../utils/project-admin';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import RTag from '../base/RTag.vue';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
  imported: [result: BackupImportResult];
}>();

const auth = useAuthStore();

const isAdmin = computed(() => auth.user?.role === 'admin');

const modeOptions = computed<SelectOption[]>(() => {
  const list: SelectOption[] = [
    { value: 'new', label: '导入为新项目（保留原草稿与历史版本）' },
  ];
  if (isAdmin.value) {
    list.push({
      value: 'overwrite',
      label: '覆盖已有项目（仅管理员：覆盖前自动备份目标项目）',
    });
  }
  return list;
});

const creatorOptions = computed<SelectOption[]>(() =>
  activeUsers.value.map((user) => ({
    value: user.id,
    label: `${user.displayName}（@${user.username}）${user.id === auth.user?.id ? ' · 当前账号' : ''}`,
  })),
);

const targetProjectOptions = computed<SelectOption[]>(() => [
  { value: '', label: '请选择要覆盖的目标项目' },
  ...targetProjects.value.map((project) => ({
    value: project.id,
    label: `${project.name}（${project.slug}）${project.status === 'archived' ? ' · 已归档' : ''}${project.isPublishing ? ' · 发布中' : ''}`,
  })),
]);

const fileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const analyzing = ref(false);
const analyzeError = ref('');
const analysis = ref<BackupAnalysisResult | null>(null);

const mode = ref<BackupImportMode>('new');
const newName = ref('');
const creatorId = ref('');
const adminUsers = ref<AdminUser[]>([]);
const usersLoading = ref(false);
const usersError = ref('');

const targetProjects = ref<ProjectSummary[]>([]);
const targetLoading = ref(false);
const targetError = ref('');
const targetProjectId = ref('');
const targetBaseline = ref<{ draftRevision: number; releaseCount: number } | null>(null);

const submitting = ref(false);
const submitError = ref('');
const staleConflict = ref(false);

let analyzeSeq = 0;
let targetSeq = 0;

const activeUsers = computed(() => adminUsers.value.filter((user) => user.isActive));

const newNameError = computed(() => validateNewProjectNameInput(newName.value));

const selectedTarget = computed(
  () => targetProjects.value.find((project) => project.id === targetProjectId.value) ?? null,
);

interface ConflictRow {
  project: BackupConflictProject;
  sameName: boolean;
  sameSlug: boolean;
}

const conflictRows = computed<ConflictRow[]>(() => {
  const current = analysis.value;
  if (!current) {
    return [];
  }
  const rows = new Map<string, ConflictRow>();
  for (const project of current.conflicts.sameName) {
    rows.set(project.id, { project, sameName: true, sameSlug: false });
  }
  for (const project of current.conflicts.sameSlug) {
    const existing = rows.get(project.id);
    if (existing) {
      existing.sameSlug = true;
    } else {
      rows.set(project.id, { project, sameName: false, sameSlug: true });
    }
  }
  return [...rows.values()];
});

const overwriteValidation = computed(() =>
  validateOverwriteSelection({
    projectId: targetProjectId.value,
    expectedDraftRevision: targetBaseline.value?.draftRevision ?? null,
    expectedReleaseCount: targetBaseline.value?.releaseCount ?? null,
  }),
);

const canSubmit = computed(() => {
  if (!props.open || !analysis.value || !selectedFile.value || analyzing.value || submitting.value) {
    return false;
  }
  if (mode.value === 'new') {
    return newNameError.value === '';
  }
  if (!isAdmin.value) {
    return false;
  }
  if (overwriteValidation.value) {
    return false;
  }
  return !selectedTarget.value?.isPublishing;
});

function resetState(): void {
  analyzeSeq += 1;
  targetSeq += 1;
  selectedFile.value = null;
  analyzing.value = false;
  analyzeError.value = '';
  analysis.value = null;
  mode.value = 'new';
  newName.value = '';
  creatorId.value = '';
  adminUsers.value = [];
  usersLoading.value = false;
  usersError.value = '';
  targetProjects.value = [];
  targetLoading.value = false;
  targetError.value = '';
  targetProjectId.value = '';
  targetBaseline.value = null;
  submitting.value = false;
  submitError.value = '';
  staleConflict.value = false;
}

async function loadAdminUsers(): Promise<void> {
  if (!isAdmin.value) {
    return;
  }
  usersLoading.value = true;
  usersError.value = '';
  try {
    const response = await apiGet<{ users: AdminUser[] }>('/api/admin/users');
    if (!props.open) {
      return;
    }
    adminUsers.value = response.users;
    if (!creatorId.value) {
      creatorId.value = auth.user?.id ?? '';
    }
  } catch (caught) {
    usersError.value = mapBackupError(caught, '加载成员列表失败，请稍后重试');
  } finally {
    usersLoading.value = false;
  }
}

function onTargetChange(): void {
  const target = selectedTarget.value;
  targetBaseline.value = target
    ? { draftRevision: target.draftRevision, releaseCount: target.releaseCount }
    : null;
  submitError.value = '';
  staleConflict.value = false;
}

async function loadTargetProjects(preserveSelection: boolean): Promise<void> {
  if (!isAdmin.value) {
    return;
  }
  const seq = ++targetSeq;
  targetLoading.value = true;
  targetError.value = '';
  try {
    const response = await projectsApi.list('');
    if (seq !== targetSeq) {
      return;
    }
    targetProjects.value = response.projects;
    const currentExists = targetProjects.value.some(
      (project) => project.id === targetProjectId.value,
    );
    if (currentExists) {
      onTargetChange();
      return;
    }
    if (preserveSelection) {
      targetProjectId.value = '';
      onTargetChange();
      return;
    }
    const conflictId =
      conflictRows.value.find((row) => row.sameSlug)?.project.id ??
      conflictRows.value[0]?.project.id ??
      '';
    const conflictExists = targetProjects.value.some((project) => project.id === conflictId);
    targetProjectId.value = conflictExists ? conflictId : '';
    onTargetChange();
  } catch (caught) {
    if (seq !== targetSeq) {
      return;
    }
    targetError.value = mapBackupError(caught, '加载项目列表失败，请稍后重试');
  } finally {
    if (seq === targetSeq) {
      targetLoading.value = false;
    }
  }
}

function onModeChange(): void {
  submitError.value = '';
  staleConflict.value = false;
  if (mode.value !== 'overwrite' || !isAdmin.value) {
    return;
  }
  if (targetProjects.value.length === 0 && !targetLoading.value) {
    void loadTargetProjects(false);
  } else {
    onTargetChange();
  }
}

function pickFile(): void {
  if (analyzing.value || submitting.value) {
    return;
  }
  fileInput.value?.click();
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  input.value = '';
  if (file) {
    void analyzeFile(file, false);
  }
}

async function analyzeFile(file: File, keepMode: boolean): Promise<void> {
  const seq = ++analyzeSeq;
  const previousMode = mode.value;
  selectedFile.value = file;
  analyzing.value = true;
  analyzeError.value = '';
  analysis.value = null;
  submitting.value = false;
  submitError.value = '';
  staleConflict.value = false;
  try {
    const result = await backupsApi.analyzeProjectBackup(file);
    if (seq !== analyzeSeq) {
      return;
    }
    analysis.value = result;
    newName.value = result.project.name;
    if (isAdmin.value) {
      if (!creatorId.value) {
        creatorId.value = auth.user?.id ?? '';
      }
      if (keepMode && previousMode === 'overwrite') {
        mode.value = 'overwrite';
        await loadTargetProjects(true);
      } else {
        mode.value = 'new';
        void loadTargetProjects(false);
      }
    } else {
      mode.value = 'new';
    }
  } catch (caught) {
    if (seq !== analyzeSeq) {
      return;
    }
    analysis.value = null;
    analyzeError.value = mapBackupError(caught, '分析备份文件失败，请稍后重试');
  } finally {
    if (seq === analyzeSeq) {
      analyzing.value = false;
    }
  }
}

async function refreshAfterStale(): Promise<void> {
  if (!selectedFile.value || analyzing.value || submitting.value) {
    return;
  }
  await analyzeFile(selectedFile.value, true);
}

async function submit(): Promise<void> {
  if (!canSubmit.value || !selectedFile.value || !analysis.value) {
    return;
  }
  submitting.value = true;
  submitError.value = '';
  staleConflict.value = false;
  try {
    let fields: BackupImportFields;
    if (mode.value === 'new') {
      const trimmedName = newName.value.trim();
      const newFields: { mode: 'new'; name?: string; creatorId?: string } = { mode: 'new' };
      if (trimmedName) {
        newFields.name = trimmedName;
      }
      if (isAdmin.value && creatorId.value) {
        newFields.creatorId = creatorId.value;
      }
      fields = newFields;
    } else {
      const baseline = targetBaseline.value;
      if (!baseline) {
        submitError.value = '请重新选择目标项目以核对覆盖前状态';
        return;
      }
      fields = {
        mode: 'overwrite',
        projectId: targetProjectId.value,
        expectedDraftRevision: baseline.draftRevision,
        expectedReleaseCount: baseline.releaseCount,
      };
    }
    const result = await backupsApi.importProjectBackup(selectedFile.value, fields);
    emit('imported', result);
  } catch (caught) {
    submitError.value = mapBackupError(caught, '导入项目备份失败，请稍后重试');
    if (isStaleBackupError(caught)) {
      staleConflict.value = true;
    } else if (caught instanceof ApiError && caught.status === 403) {
      staleConflict.value = false;
    }
  } finally {
    submitting.value = false;
  }
}

function requestClose(): void {
  if (submitting.value) {
    return;
  }
  emit('close');
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      analyzeSeq += 1;
      targetSeq += 1;
      analyzing.value = false;
      submitting.value = false;
      return;
    }
    resetState();
    if (isAdmin.value) {
      void loadAdminUsers();
    }
  },
  { immediate: true },
);
</script>

<template>
  <RModal :open="open" title="导入单项目备份" @close="requestClose">
    <div class="backup-pick">
      <input
        ref="fileInput"
        class="visually-hidden"
        type="file"
        accept=".zip"
        aria-label="选择备份文件"
        :disabled="analyzing || submitting"
        @change="onFileChange"
      />
      <RButton :disabled="analyzing || submitting" @click="pickFile">
        {{ selectedFile ? '更换备份文件' : '选择备份文件' }}
      </RButton>
      <span class="mono backup-filename">
        {{ selectedFile ? selectedFile.name : '未选择 .rinova-project.zip 备份文件' }}
      </span>
    </div>
    <p class="field-hint">
      仅支持平台导出的单项目备份包（<span class="mono">.rinova-project.zip</span>）；业务发布 ZIP
      不能作为项目备份导入。
    </p>

    <div v-if="analyzing" class="mono analyzing-line">分析备份包中…</div>
    <div v-if="analyzeError" class="form-error" role="alert">{{ analyzeError }}</div>

    <template v-if="analysis">
      <section class="card-box analysis-card">
        <div class="analysis-head">
          <div>
            <div class="mono muted-kicker">BACKUP INFO · 备份信息</div>
            <div class="analysis-title">
              {{ analysis.project.name }}
              <span class="mono analysis-slug">{{ analysis.project.slug }}</span>
            </div>
          </div>
          <RTag :variant="analysis.project.status === 'archived' ? 'warn' : 'default'">
            {{ analysis.project.status === 'archived' ? 'ARCHIVED · 只读' : '未归档' }}
          </RTag>
        </div>
        <dl class="meta-grid">
          <div>
            <dt class="mono">备份时间</dt>
            <dd>{{ formatDateTime(analysis.backupMeta.exportedAt) }}</dd>
          </div>
          <div>
            <dt class="mono">来源版本</dt>
            <dd>v{{ analysis.backupMeta.sourceAppVersion }} · 格式版本 {{ analysis.backupMeta.schemaVersion }}</dd>
          </div>
          <div>
            <dt class="mono">原创建者</dt>
            <dd>{{ analysis.project.creatorName || '—' }}</dd>
          </div>
          <div>
            <dt class="mono">图标 / 版本</dt>
            <dd>{{ analysis.counts.icons }} 枚图标 · {{ analysis.counts.releases }} 个历史版本</dd>
          </div>
          <div>
            <dt class="mono">分组 / 编码占用</dt>
            <dd>{{ analysis.counts.groups }} 个分组 · {{ analysis.counts.unicodes }} 个编码</dd>
          </div>
          <div>
            <dt class="mono">历史标识 / 待发删除</dt>
            <dd>{{ analysis.counts.slugHistory }} 条历史标识 · {{ analysis.counts.draftDeletions }} 条待发删除</dd>
          </div>
        </dl>
      </section>

      <section v-if="conflictRows.length > 0" class="conflict-box">
        <div class="mono conflict-head">与已有项目冲突</div>
        <p class="field-hint">
          导入为新项目不会覆盖或合并已有同名或同标识项目，你可以修改新项目名称后继续。
        </p>
        <ul class="conflict-list">
          <li v-for="row in conflictRows" :key="row.project.id" class="conflict-row">
            <span class="row-name">{{ row.project.name }}</span>
            <span class="mono conflict-slug">{{ row.project.slug }}</span>
            <RTag v-if="row.sameName" variant="warn">同名</RTag>
            <RTag v-if="row.sameSlug" variant="warn">同标识</RTag>
            <RTag :variant="row.project.status === 'archived' ? 'warn' : 'default'">
              {{ row.project.status === 'archived' ? '已归档' : '未归档' }}
            </RTag>
            <span class="mono conflict-meta">
              草稿修订 {{ row.project.draftRevision }} · {{ row.project.releaseCount }} 个版本
            </span>
          </li>
        </ul>
      </section>

      <div class="field">
        <label class="field-label" for="backup-import-mode">导入方式</label>
        <RSelect
          id="backup-import-mode"
          :model-value="mode"
          :options="modeOptions"
          :disabled="submitting"
          aria-label="导入方式"
          @update:model-value="mode = $event as BackupImportMode; onModeChange()"
        />
      </div>

      <template v-if="mode === 'new'">
        <RInput
          v-model="newName"
          label="新项目名称"
          placeholder="留空将使用备份中的项目名称"
          autocomplete="off"
          :disabled="submitting"
          :error="newNameError"
          :hint="`留空将使用备份中的项目名称「${analysis.project.name}」；最多 60 个字符。`"
        />
        <p class="field-hint">
          导入为新项目不会覆盖或合并已有项目；新项目沿用备份中的归档状态、草稿与历史版本，历史版本保留原发布人与修改时间。
        </p>
        <p v-if="!isAdmin" class="field-hint">导入后你将作为新项目的创建者。</p>
        <div v-if="isAdmin" class="field">
          <label class="field-label" for="backup-creator">指定创建者（管理员）</label>
          <RSelect
            id="backup-creator"
            v-model="creatorId"
            :options="creatorOptions"
            :disabled="submitting || usersLoading"
            aria-label="指定创建者"
          />
          <div v-if="usersError" class="form-error users-error" role="alert">
            {{ usersError }}
            <RButton size="sm" :disabled="usersLoading" @click="loadAdminUsers">重试</RButton>
          </div>
          <span v-else class="field-hint">
            仅可选择目标平台中已启用的成员；留空或由当前管理员导入时，默认由导入者担任创建者。
          </span>
        </div>
      </template>

      <template v-else>
        <div class="field">
          <label class="field-label" for="backup-target-project">目标项目</label>
          <RSelect
            id="backup-target-project"
            v-model="targetProjectId"
            :options="targetProjectOptions"
            :disabled="submitting || targetLoading"
            aria-label="目标项目"
            @change="onTargetChange"
          />
          <span v-if="targetLoading" class="field-hint">正在加载项目列表...</span>
        </div>
        <div v-if="targetError" class="form-error users-error" role="alert">
          {{ targetError }}
          <RButton
            size="sm"
            :disabled="targetLoading"
            @click="loadTargetProjects(Boolean(targetProjectId))"
          >
            重试
          </RButton>
        </div>

        <div v-if="selectedTarget" class="card-box compare-box">
          <div class="mono muted-kicker">OVERRIDE PREVIEW · 将被替换的内容</div>
          <div class="compare-line">
            <span class="compare-label mono">目标项目当前</span>
            <span>
              {{ selectedTarget.name }}（{{ selectedTarget.slug }}）·
              {{ selectedTarget.status === 'archived' ? '已归档（还原后保持归档只读）' : '未归档' }} ·
              草稿修订 {{ selectedTarget.draftRevision }} · 图标 {{ selectedTarget.iconCount }} · 历史版本
              {{ selectedTarget.releaseCount }} 版
            </span>
          </div>
          <div class="compare-line">
            <span class="compare-label mono">导入包内容</span>
            <span>
              {{ analysis.project.name }}（{{ analysis.project.slug }}）·
              {{ analysis.project.status === 'archived' ? '已归档（导入后保持归档只读）' : '未归档' }} ·
              图标 {{ analysis.counts.icons }} · 历史版本 {{ analysis.counts.releases }} 版
            </span>
          </div>
          <ul class="replace-list">
            <li>目标项目的图标、分组、字体配置与共享草稿将按导入包整体替换。</li>
            <li>
              目标项目当前的 {{ selectedTarget.releaseCount }} 个历史版本及资源包将被移除，替换为导入包中的
              {{ analysis.counts.releases }} 个版本（发布历史不合并）。
            </li>
            <li>编码占用记录取目标项目与导入包的并集，已使用的 Unicode 不会重新分配。</li>
            <li>
              系统会先自动备份目标项目当前内容；自动备份失败将中止覆盖，原项目保持不变。自动备份可在「平台管理 →
              整站备份与恢复」中按项目和覆盖时间找回。
            </li>
            <li
              v-if="
                selectedTarget.name !== analysis.project.name ||
                selectedTarget.slug !== analysis.project.slug
              "
            >
              覆盖后项目名称与标识将变为导入包中的「{{ analysis.project.name }}」（{{
                analysis.project.slug
              }}）。
            </li>
          </ul>
        </div>

        <div v-if="selectedTarget?.isPublishing" class="form-error" role="alert">
          目标项目正在发布中，暂不能覆盖恢复；请等待发布完成或重新选择目标项目。
        </div>
        <div v-if="overwriteValidation && selectedTarget" class="field-error">
          {{ overwriteValidation }}
        </div>
      </template>

      <div v-if="staleConflict && submitError" class="form-error stale-error" role="alert">
        <span>{{ submitError }}</span>
        <RButton size="sm" :disabled="analyzing || submitting" @click="refreshAfterStale">
          {{ analyzing ? '分析中…' : '重新分析并刷新' }}
        </RButton>
      </div>
      <div v-else-if="submitError" class="form-error" role="alert">{{ submitError }}</div>
    </template>

    <template #footer>
      <span v-if="mode === 'overwrite' && analysis" class="mono foot-note">
        自动备份失败将中止覆盖
      </span>
      <RButton :disabled="submitting" @click="requestClose">取消</RButton>
      <RButton
        :variant="mode === 'overwrite' ? 'danger' : 'primary'"
        :disabled="!canSubmit"
        @click="submit"
      >
        {{
          submitting
            ? mode === 'overwrite'
              ? '覆盖中…'
              : '导入中…'
            : mode === 'overwrite'
              ? '确认覆盖'
              : '确认导入'
        }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.backup-pick {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.backup-filename {
  font-size: 11.5px;
  color: var(--ink-2);
  word-break: break-all;
}

.analyzing-line {
  font-size: 12px;
  color: var(--ink-3);
}

.analysis-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-left: 4px solid var(--klein);
}

.analysis-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.muted-kicker {
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.analysis-title {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-top: 2px;
}

.analysis-slug {
  font-size: 11.5px;
  color: var(--ink-3);
  font-weight: 400;
  margin-left: 6px;
}

.meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
}

.meta-grid dt {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.meta-grid dd {
  font-size: 12.5px;
  color: var(--ink-2);
  margin-top: 2px;
}

.conflict-box {
  border: 1px solid var(--warn);
  border-left-width: 4px;
  background: var(--bg-2);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.conflict-head {
  font-size: 11px;
  color: var(--warn);
  letter-spacing: 0.04em;
}

.conflict-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.conflict-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.row-name {
  font-weight: 600;
}

.conflict-slug {
  font-size: 11px;
  color: var(--ink-3);
}

.conflict-meta {
  font-size: 11px;
  color: var(--ink-3);
}

.compare-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-left: 4px solid var(--danger);
}

.compare-line {
  display: grid;
  grid-template-columns: 92px 1fr;
  gap: 10px;
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.5;
}

.compare-label {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
  padding-top: 2px;
}

.replace-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-left: 16px;
  list-style: disc;
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.55;
}

.users-error,
.stale-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.foot-note {
  margin-right: auto;
  font-size: 10.5px;
  color: var(--ink-3);
}

@media (max-width: 640px) {
  .meta-grid {
    grid-template-columns: 1fr;
  }

  .compare-line {
    grid-template-columns: 1fr;
    gap: 2px;
  }
}
</style>
