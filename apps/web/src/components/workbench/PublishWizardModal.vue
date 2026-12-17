<script setup lang="ts">
import type {
  ProjectSummary,
  ReleaseDetail,
  ReleasePreviewResponse,
} from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { formatDateTime } from '../../utils/format';
import {
  getBreakingTypeLabel,
  getPublishBlockers,
  mapPublishError,
  validatePublishVersionInput,
  type PublishErrorFailure,
} from '../../utils/release';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import ReleaseChangesPanel from './ReleaseChangesPanel.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  project: ProjectSummary | null;
}>();

const emit = defineEmits<{
  close: [];
  published: [release: ReleaseDetail];
}>();

const auth = useAuthStore();
const toast = useToastStore();
const router = useRouter();

const step = ref<1 | 2 | 3>(1);
const preview = ref<ReleasePreviewResponse | null>(null);
const loadingPreview = ref(false);
const previewError = ref('');
const version = ref('');
const versionTouched = ref(false);
const notes = ref('');
const confirmedBreaking = ref(false);
const submitting = ref(false);
const downloadBusy = ref(false);
const submitError = ref('');
const versionError = ref('');
const compileFailures = ref<PublishErrorFailure[]>([]);
const draftNotice = ref('');
const publishedRelease = ref<ReleaseDetail | null>(null);

let previewSeq = 0;

const archived = computed(() => props.project?.status === 'archived');
const publishing = computed(() => props.project?.isPublishing ?? false);
const blockers = computed(() => (preview.value ? getPublishBlockers(preview.value) : []));
const versionCheck = computed(() =>
  validatePublishVersionInput(version.value, preview.value?.recommendedVersion ?? null),
);
const versionIssue = computed(() => {
  if (versionError.value) {
    return versionError.value;
  }
  if (!versionCheck.value.ok) {
    return versionCheck.value.message ?? '版本号不合法';
  }
  return '';
});
const notesError = computed(() =>
  notes.value.trim().length > 1000 ? '更新说明不能超过 1000 个字符' : '',
);
const showBreaking = computed(
  () =>
    Boolean(preview.value?.diff.hasBreakingChanges) &&
    (preview.value?.diff.breakingChanges.length ?? 0) > 0,
);
const canSubmitBase = computed(
  () =>
    !submitting.value &&
    !archived.value &&
    !publishing.value &&
    preview.value !== null &&
    blockers.value.length === 0 &&
    versionCheck.value.ok &&
    !notesError.value,
);

async function loadPreview(preserveNotice = false): Promise<void> {
  const seq = previewSeq + 1;
  previewSeq = seq;
  loadingPreview.value = true;
  previewError.value = '';
  if (!preserveNotice) {
    draftNotice.value = '';
  }
  confirmedBreaking.value = false;
  versionError.value = '';
  submitError.value = '';
  compileFailures.value = [];
  if (archived.value) {
    preview.value = null;
    previewError.value = '项目已归档（只读），解除归档后方可发布新版本';
    loadingPreview.value = false;
    return;
  }
  try {
    const response = await projectsApi.previewRelease(props.projectId);
    if (seq !== previewSeq) {
      return;
    }
    preview.value = response;
    version.value = response.recommendedVersion.version;
    versionTouched.value = false;
  } catch (caught) {
    if (seq !== previewSeq) {
      return;
    }
    preview.value = null;
    previewError.value =
      caught instanceof ApiError ? caught.message : '加载发布预览失败，请稍后重试';
  } finally {
    if (seq === previewSeq) {
      loadingPreview.value = false;
    }
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      previewSeq += 1;
      loadingPreview.value = false;
      return;
    }
    step.value = 1;
    preview.value = null;
    previewError.value = '';
    version.value = '';
    versionTouched.value = false;
    notes.value = '';
    confirmedBreaking.value = false;
    submitting.value = false;
    downloadBusy.value = false;
    submitError.value = '';
    versionError.value = '';
    compileFailures.value = [];
    draftNotice.value = '';
    publishedRelease.value = null;
    void loadPreview();
  },
  { immediate: true },
);

function onVersionEdited(): void {
  versionTouched.value = true;
  versionError.value = '';
}

function proceedFromStep1(): void {
  if (!canSubmitBase.value) {
    return;
  }
  versionTouched.value = true;
  if (showBreaking.value) {
    step.value = 2;
    return;
  }
  void submit();
}

async function reloadAfterFailure(): Promise<void> {
  step.value = 1;
  await loadPreview(false);
}

async function submit(): Promise<void> {
  if (!preview.value || submitting.value) {
    return;
  }
  versionTouched.value = true;
  if (!canSubmitBase.value) {
    return;
  }
  if (showBreaking.value && !confirmedBreaking.value) {
    return;
  }
  submitting.value = true;
  submitError.value = '';
  versionError.value = '';
  compileFailures.value = [];
  draftNotice.value = '';
  try {
    const trimmedNotes = notes.value.trim();
    const response = await projectsApi.publishRelease(props.projectId, {
      expectedDraftRevision: preview.value.draftRevision,
      version: versionCheck.value.version,
      notes: trimmedNotes ? trimmedNotes : undefined,
      confirmedBreaking: confirmedBreaking.value,
    });
    publishedRelease.value = response.release;
    step.value = 3;
    toast.show(`版本 ${response.release.version} 已发布`);
    emit('published', response.release);
  } catch (caught) {
    const info = mapPublishError(caught);
    if (info.kind === 'draft-changed') {
      confirmedBreaking.value = false;
      step.value = 1;
      await loadPreview(true);
      draftNotice.value = info.message;
      toast.show('草稿已变化，已重新生成变更明细，请重新核对后再发布', 'danger');
      return;
    }
    if (info.kind === 'breaking-confirmation') {
      confirmedBreaking.value = false;
      await loadPreview(true);
      if (preview.value && info.breakingChanges.length > 0) {
        preview.value = {
          ...preview.value,
          diff: {
            ...preview.value.diff,
            hasBreakingChanges: true,
            breakingChanges: info.breakingChanges,
          },
        };
      }
      step.value = 2;
      submitError.value = info.message;
      return;
    }
    if (info.kind === 'empty' || info.kind === 'no-changes') {
      step.value = 1;
      await loadPreview(true);
      submitError.value = info.message;
      return;
    }
    if (info.versionError) {
      versionError.value = info.versionError;
      step.value = 1;
      if (info.kind === 'version-conflict') {
        submitError.value = info.message;
      }
      return;
    }
    submitError.value = info.message;
    compileFailures.value = info.failures;
  } finally {
    submitting.value = false;
  }
}

async function downloadZip(): Promise<void> {
  const release = publishedRelease.value;
  if (!release || downloadBusy.value) {
    return;
  }
  downloadBusy.value = true;
  submitError.value = '';
  try {
    const { blob, filename } = await projectsApi.downloadReleaseZip(props.projectId, release.id);
    saveBlob(
      blob,
      filename ?? `${props.project?.slug ?? 'release'}-${release.version}.zip`,
    );
    toast.show(`已下载 ${release.version} 版本 ZIP`);
  } catch (caught) {
    submitError.value = caught instanceof ApiError ? caught.message : '下载失败，请稍后重试';
  } finally {
    downloadBusy.value = false;
  }
}

function goVersions(): void {
  emit('close');
  void router.push(`/projects/${props.projectId}/versions`);
}

function requestClose(): void {
  if (submitting.value || downloadBusy.value) {
    return;
  }
  emit('close');
}

function formatFormats(release: ReleaseDetail): string {
  if (release.fontIconCount <= 0) {
    return '仅 SVG（不生成字体）';
  }
  return release.fontFormats.map((format) => format.toUpperCase()).join(' / ') || '—';
}
</script>

<template>
  <RModal :open="open" :title="`发布新版本（步骤 ${step}/3）`" @close="requestClose">
    <div class="mono publish-kicker">
      MANUAL RELEASE · R08 / R11 / R12
      <span v-if="project">· {{ project.name }}</span>
    </div>

    <div v-if="archived" class="card-box status-note">
      项目已归档（只读），所有成员可查看历史版本但不能发布新版本。
    </div>
    <div v-else-if="publishing" class="card-box status-note">
      项目正在发布中，请等待当前发布结束后再发起新发布。
    </div>

    <div v-if="loadingPreview" class="mono loading-line">LOADING RELEASE PREVIEW...</div>

    <template v-else-if="previewError">
      <div class="form-error" role="alert">{{ previewError }}</div>
      <div class="error-actions">
        <RButton size="sm" :disabled="archived" @click="loadPreview(false)">重试加载预览</RButton>
      </div>
    </template>

    <template v-else-if="preview">
      <template v-if="step === 1">
        <div v-if="draftNotice" class="draft-notice" role="alert">{{ draftNotice }}</div>

        <div class="summary-grid">
          <div class="summary-cell">
            <span class="mono field-label">DRAFT REVISION</span>
            <strong class="mono summary-value">{{ preview.draftRevision }}</strong>
          </div>
          <div class="summary-cell">
            <span class="mono field-label">最新版本</span>
            <strong class="mono summary-value">
              {{ preview.latestRelease ? preview.latestRelease.version : '尚未发布' }}
            </strong>
            <span v-if="preview.latestRelease" class="mono summary-sub">
              {{ preview.latestRelease.publisherName }} ·
              {{ formatDateTime(preview.latestRelease.publishedAt) }}
            </span>
          </div>
          <div class="summary-cell">
            <span class="mono field-label">本次图标</span>
            <strong class="mono summary-value">{{ preview.diff.iconStats.draftIconCount }} 枚</strong>
            <span class="mono summary-sub">
              字体 {{ preview.diff.iconStats.draftFontCount }} · 仅 SVG
              {{ preview.diff.iconStats.draftSvgOnlyCount }}
            </span>
          </div>
        </div>

        <div class="grid-2">
          <RInput
            v-model="version"
            label="版本号（自动递增，可手动修改）"
            mono
            autocomplete="off"
            :error="versionIssue"
            @update:model-value="onVersionEdited"
          />
          <RInput :model-value="auth.user?.displayName ?? ''" label="本次发布人" disabled />
        </div>

        <div class="field">
          <label class="field-label" for="publish-notes">更新说明（选填，留空也可发布）</label>
          <textarea
            id="publish-notes"
            v-model="notes"
            class="textarea"
            :class="{ 'has-error': Boolean(notesError) }"
            placeholder="例：补充业务图标并微调箭头方向"
            :disabled="submitting"
          ></textarea>
          <span v-if="notesError" class="field-error" role="alert">{{ notesError }}</span>
          <span v-else class="field-hint">
            {{ notes.length }} / 1000 · 更新说明与系统生成的变更明细分开保存和展示
          </span>
        </div>

        <div v-if="blockers.length > 0" class="form-error" role="alert">
          <div v-for="reason in blockers" :key="reason">{{ reason }}</div>
        </div>

        <div class="section-label mono">共享草稿变更明细（保留每项最后修改人）</div>
        <ReleaseChangesPanel
          :changes="preview.diff.changes"
          :config-changes="preview.diff.configChanges"
        />

        <div v-if="showBreaking" class="breaking-warning">
          <div class="mono breaking-title">
            BREAKING CHECK · 存在 {{ preview.diff.breakingChanges.length }} 项将失效的引用
          </div>
          <ul class="breaking-list mono">
            <li
              v-for="(item, index) in preview.diff.breakingChanges"
              :key="`${item.type}-${index}`"
            >
              {{ getBreakingTypeLabel(item.type) }} ·
              {{ item.displayName || item.slug || '全项目字体引用' }}
              <span v-if="item.oldClassRule || item.oldClassName">
                · {{ item.oldClassRule ?? item.oldClassName }}
              </span>
              <span v-if="item.oldUnicodeLabel"> · {{ item.oldUnicodeLabel }}</span>
            </li>
          </ul>
          <p class="field-hint">
            下一步将列出原 Class / Unicode、原因与可用新引用，必须勾选「我已核对失效引用清单」后才能发布。
          </p>
        </div>

        <p class="field-hint">
          本次发布包含全体成员已保存到共享草稿的改动；发布后历史包不可篡改，原版本仍可下载。
        </p>

        <div v-if="submitError || compileFailures.length > 0" class="form-error publish-error" role="alert">
          <div v-if="submitError">{{ submitError }}</div>
          <ul v-if="compileFailures.length > 0" class="failure-list">
            <li v-for="failure in compileFailures" :key="`${failure.iconId}-${failure.slug}`" class="mono">
              slug={{ failure.slug || '—' }} · iconId={{ failure.iconId || '—' }}：{{ failure.reason }}
            </li>
          </ul>
          <div v-if="compileFailures.length > 0" class="failure-actions">
            <span class="field-hint">请修正失败图标后重新加载草稿预览再发布。</span>
            <RButton size="sm" :disabled="submitting" @click="reloadAfterFailure">
              重新检查草稿
            </RButton>
          </div>
        </div>
      </template>

      <template v-else-if="step === 2">
        <div class="breaking-warning">
          <div class="mono breaking-title">
            BREAKING REFERENCE CHECK · 失效引用二次确认
          </div>
          <p class="confirm-text">
            检测到以下原有字体引用将失效，请核对影响范围并勾选确认后才可继续发布
            {{ versionCheck.version || version }}。
          </p>
        </div>

        <ReleaseChangesPanel
          :changes="[]"
          :config-changes="[]"
          :breaking-changes="preview.diff.breakingChanges"
          show-breaking
        />

        <label class="confirm-check">
          <input v-model="confirmedBreaking" type="checkbox" :disabled="submitting" />
          <span>我已核对失效引用清单，确认继续发布 {{ versionCheck.version || version }}</span>
        </label>

        <p class="field-hint">
          取消或返回上一步不会写入任何版本，草稿保持原样，已有历史版本仍可下载。
        </p>

        <div v-if="submitError || compileFailures.length > 0" class="form-error publish-error" role="alert">
          <div v-if="submitError">{{ submitError }}</div>
          <ul v-if="compileFailures.length > 0" class="failure-list">
            <li v-for="failure in compileFailures" :key="`${failure.iconId}-${failure.slug}`" class="mono">
              slug={{ failure.slug || '—' }} · iconId={{ failure.iconId || '—' }}：{{ failure.reason }}
            </li>
          </ul>
          <div v-if="compileFailures.length > 0" class="failure-actions">
            <span class="field-hint">请修正失败图标后重新加载草稿预览再发布。</span>
            <RButton size="sm" :disabled="submitting" @click="reloadAfterFailure">
              重新检查草稿
            </RButton>
          </div>
        </div>
      </template>

      <template v-else-if="step === 3 && publishedRelease">
        <div class="success-box">
          <div class="mono success-kicker">PUBLISHED SUCCESSFULLY</div>
          <h3 class="success-title">
            {{ project?.name ?? '' }} · {{ publishedRelease.version }} 已发布
          </h3>
          <dl class="success-grid">
            <div>
              <dt class="mono field-label">版本号</dt>
              <dd class="mono">{{ publishedRelease.version }}</dd>
            </div>
            <div>
              <dt class="mono field-label">发布人</dt>
              <dd>{{ publishedRelease.publisherName }}</dd>
            </div>
            <div>
              <dt class="mono field-label">发布时间</dt>
              <dd class="mono">{{ formatDateTime(publishedRelease.publishedAt) }}</dd>
            </div>
            <div>
              <dt class="mono field-label">图标统计</dt>
              <dd>
                {{ publishedRelease.iconCount }} 枚（字体 {{ publishedRelease.fontIconCount }} · 仅 SVG
                {{ publishedRelease.svgOnlyCount }}）
              </dd>
            </div>
            <div>
              <dt class="mono field-label">字体格式</dt>
              <dd class="mono">{{ formatFormats(publishedRelease) }}</dd>
            </div>
            <div>
              <dt class="mono field-label">ZIP 文件</dt>
              <dd class="mono">{{ publishedRelease.zipFileName }}</dd>
            </div>
          </dl>
          <div v-if="publishedRelease.notes" class="success-notes">
            <span class="mono field-label">更新说明</span>
            <p class="notes-text">{{ publishedRelease.notes }}</p>
          </div>
          <div class="success-actions">
            <RButton variant="primary" :disabled="downloadBusy" @click="downloadZip">
              {{ downloadBusy ? 'DOWNLOADING...' : '下载版本 ZIP' }}
            </RButton>
            <span class="field-hint">
              开发者可直接下载完整 ZIP 离线部署，或在版本历史页复制引用代码与按需导出 SVG。
            </span>
          </div>
          <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>
        </div>
      </template>
    </template>

    <template #footer>
      <span class="mono foot-note">发布后历史包不可篡改</span>
      <template v-if="step === 1 || !preview">
        <RButton :disabled="submitting" @click="requestClose">取消</RButton>
        <RButton
          v-if="preview && !previewError"
          variant="primary"
          :disabled="!canSubmitBase"
          @click="proceedFromStep1"
        >
          {{
            submitting
              ? 'PUBLISHING...'
              : showBreaking
                ? '下一步：核对失效引用 →'
                : `确认发布 ${versionCheck.version || version}`
          }}
        </RButton>
      </template>
      <template v-else-if="step === 2">
        <RButton :disabled="submitting" @click="step = 1">上一步</RButton>
        <RButton
          variant="danger"
          :disabled="!canSubmitBase || !confirmedBreaking"
          @click="submit"
        >
          {{ submitting ? 'PUBLISHING...' : `确认发布 ${versionCheck.version || version}` }}
        </RButton>
      </template>
      <template v-else>
        <RButton :disabled="downloadBusy" @click="requestClose">关闭</RButton>
        <RButton variant="primary" @click="goVersions">前往版本交付页 →</RButton>
      </template>
    </template>
  </RModal>
</template>

<style scoped>
.publish-kicker {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.loading-line {
  font-size: 12px;
  color: var(--ink-3);
}

.status-note {
  font-size: 12px;
  color: var(--ink-2);
  border-left: 4px solid var(--warn);
}

.draft-notice {
  border: 1px solid var(--danger);
  border-left-width: 4px;
  background: var(--bg-2);
  color: var(--danger);
  padding: 8px 10px;
  font-size: 12px;
}

.error-actions {
  display: flex;
  gap: 8px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border: 1px solid var(--line);
  background: var(--bg-2);
}

.summary-cell {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-right: 1px solid var(--line);
  min-width: 0;
}

.summary-cell:last-child {
  border-right: none;
}

.summary-value {
  font-size: 16px;
  font-weight: 700;
}

.summary-sub {
  font-size: 10.5px;
  color: var(--ink-3);
}

.section-label {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.breaking-warning {
  border: 1px solid var(--danger);
  border-left-width: 4px;
  background: var(--bg-2);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.breaking-title {
  font-size: 11px;
  color: var(--danger);
  letter-spacing: 0.04em;
}

.breaking-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: var(--ink-2);
}

.breaking-list li::before {
  content: '• ';
  color: var(--danger);
}

.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

.confirm-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 10px 12px;
  cursor: pointer;
}

.confirm-check input {
  accent-color: var(--danger);
}

.publish-error {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.failure-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
}

.failure-list li::before {
  content: '• ';
}

.failure-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.success-box {
  border: 1px solid var(--mint);
  border-left-width: 4px;
  background: var(--bg-2);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.success-kicker {
  font-size: 11px;
  color: var(--mint);
  letter-spacing: 0.04em;
}

.success-title {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.success-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 12px 0;
}

.success-grid > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.success-grid dd {
  font-size: 12.5px;
  color: var(--ink);
  word-break: break-all;
}

.success-notes {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.notes-text {
  font-size: 12.5px;
  color: var(--ink-2);
  white-space: pre-wrap;
  word-break: break-word;
}

.success-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.foot-note {
  margin-right: auto;
  font-size: 10.5px;
  color: var(--ink-3);
}

@media (max-width: 640px) {
  .summary-grid {
    grid-template-columns: 1fr;
  }

  .summary-cell {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }

  .summary-cell:last-child {
    border-bottom: none;
  }

  .success-grid {
    grid-template-columns: 1fr;
  }
}
</style>
