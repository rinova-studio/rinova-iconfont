<script setup lang="ts">
import type {
  SiteAutoBackupEntry,
  SiteBackupAnalysisResponse,
  SiteBackupRestoreResponse,
} from '@rinova/shared';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { authLoss } from '../../api/client';
import { siteBackupApi } from '../../api/site-backup';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { formatFileSize } from '../../utils/release';
import {
  clearSiteRestoreNotice,
  defaultSiteBackupFilename,
  formatSiteBackupTime,
  mapSiteBackupError,
  shortSha256,
  siteBackupCountItems,
  siteBackupProjectStatusLabel,
  siteBackupReasonLabel,
  writeSiteRestoreNotice,
} from '../../utils/site-backup';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';

const SESSION_EXPIRED_RESTORE_NOTICE =
  '登录状态已失效；若整站恢复请求已提交，请使用备份中有效的管理员账号重新登录并核对站点内容。';

const auth = useAuthStore();
const router = useRouter();
const toast = useToastStore();

const fileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const draggingFile = ref(false);
const analyzing = ref(false);
const analyzeError = ref('');
const analysis = ref<SiteBackupAnalysisResponse | null>(null);

const exportBusy = ref(false);
const exportError = ref('');
const exportInfo = ref('');

const confirmRestoreChecked = ref(false);
const restoring = ref(false);
const restoreError = ref('');
const restoreResult = ref<SiteBackupRestoreResponse | null>(null);

const siteAutoBackups = ref<SiteAutoBackupEntry[]>([]);
const autoBackupsLoading = ref(false);
const autoBackupsError = ref('');
const restoreTarget = ref<SiteAutoBackupEntry | null>(null);
const autoRestoreBusy = ref(false);
const autoRestoreError = ref('');
let autoBackupsSeq = 0;

const analysisCountItems = computed(() =>
  analysis.value ? siteBackupCountItems(analysis.value.counts) : [],
);

const restoreResultCountItems = computed(() =>
  restoreResult.value ? siteBackupCountItems(restoreResult.value.counts) : [],
);

const canRestore = computed(
  () =>
    Boolean(selectedFile.value) &&
    Boolean(analysis.value) &&
    confirmRestoreChecked.value &&
    !restoring.value &&
    !analyzing.value,
);

function isSessionExpiredError(error: unknown): boolean {
  return Boolean(authLoss(error));
}

function resetSelection(): void {
  selectedFile.value = null;
  analysis.value = null;
  analyzeError.value = '';
  restoreError.value = '';
  confirmRestoreChecked.value = false;
  if (fileInput.value) {
    fileInput.value.value = '';
  }
}

function triggerFilePicker(): void {
  if (analyzing.value || restoring.value) {
    return;
  }
  fileInput.value?.click();
}

function applyPickedFile(file: File | null): void {
  selectedFile.value = file;
  analysis.value = null;
  analyzeError.value = '';
  restoreError.value = '';
  confirmRestoreChecked.value = false;
  restoreResult.value = null;
}

function onPickFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  applyPickedFile(input.files?.[0] ?? null);
}

function onDropFile(event: DragEvent): void {
  draggingFile.value = false;
  if (analyzing.value || restoring.value) {
    return;
  }
  const file = event.dataTransfer?.files?.[0] ?? null;
  if (file) {
    applyPickedFile(file);
  }
}

async function exportSiteBackup(): Promise<void> {
  if (exportBusy.value || restoring.value) {
    return;
  }
  exportBusy.value = true;
  exportError.value = '';
  exportInfo.value = '';
  try {
    const result = await siteBackupApi.exportSiteBackup();
    const filename =
      result.filename && result.filename.trim()
        ? result.filename
        : defaultSiteBackupFilename();
    saveBlob(result.blob, filename);
    const shaPart = result.sha256
      ? `，SHA-256 ${shortSha256(result.sha256, 16)}`
      : '';
    exportInfo.value = `已导出 ${filename}（${formatFileSize(result.blob.size)}${shaPart}）`;
    toast.show(`已导出整站备份：${filename}`);
  } catch (error) {
    const message = mapSiteBackupError(error, '导出整站备份失败，请稍后重试');
    exportError.value = message;
    toast.show(message, 'danger');
  } finally {
    exportBusy.value = false;
  }
}

async function analyzeSelected(): Promise<void> {
  if (analyzing.value || restoring.value) {
    return;
  }
  analyzeError.value = '';
  restoreError.value = '';
  if (!selectedFile.value) {
    analyzeError.value = '请选择要分析的整站备份文件（.tar.gz / .tgz）';
    return;
  }
  analyzing.value = true;
  try {
    const result = await siteBackupApi.analyzeSiteBackup(selectedFile.value);
    analysis.value = result;
    confirmRestoreChecked.value = false;
    restoreResult.value = null;
    toast.show('整站备份分析完成，请核对备份内容与影响范围');
  } catch (error) {
    analysis.value = null;
    analyzeError.value = mapSiteBackupError(error, '分析整站备份失败，请稍后重试');
    toast.show(analyzeError.value, 'danger');
  } finally {
    analyzing.value = false;
  }
}

async function submitRestore(): Promise<void> {
  if (!canRestore.value || !selectedFile.value) {
    return;
  }
  const file = selectedFile.value;
  restoring.value = true;
  restoreError.value = '';
  restoreResult.value = null;
  try {
    const result = await siteBackupApi.restoreSiteBackup(file);
    restoreResult.value = result;
    clearSiteRestoreNotice();
    writeSiteRestoreNotice();
    resetSelection();
    toast.show(`整站恢复成功：共 ${result.projectCount} 个项目，请重新登录`);
  } catch (error) {
    if (isSessionExpiredError(error)) {
      const message = mapSiteBackupError(
        error,
        '登录状态已失效，请使用备份中有效的管理员账号重新登录',
      );
      restoreError.value = message;
      writeSiteRestoreNotice(SESSION_EXPIRED_RESTORE_NOTICE);
    } else {
      restoreError.value = mapSiteBackupError(error, '整站恢复失败，请稍后重试');
    }
    toast.show(restoreError.value, 'danger');
  } finally {
    restoring.value = false;
  }
}

function handleRelogin(): void {
  writeSiteRestoreNotice();
  auth.clear('site_restore');
  auth.logRedirect();
  void router.push({ name: 'login', query: { redirect: '/admin' } });
}

function reloadPage(): void {
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

async function loadSiteAutoBackups(): Promise<void> {
  const seq = ++autoBackupsSeq;
  autoBackupsLoading.value = true;
  autoBackupsError.value = '';
  try {
    const response = await siteBackupApi.listSiteAutoBackups();
    if (seq !== autoBackupsSeq) {
      return;
    }
    siteAutoBackups.value = response.autoBackups.filter((entry) => entry.kind === 'site');
  } catch (error) {
    if (seq !== autoBackupsSeq) {
      return;
    }
    autoBackupsError.value = mapSiteBackupError(error, '加载整站自动备份失败，请稍后重试');
  } finally {
    if (seq === autoBackupsSeq) {
      autoBackupsLoading.value = false;
    }
  }
}

function openAutoRestore(entry: SiteAutoBackupEntry): void {
  if (autoRestoreBusy.value || restoring.value) {
    return;
  }
  restoreTarget.value = entry;
  autoRestoreError.value = '';
}

function closeAutoRestore(): void {
  if (autoRestoreBusy.value) {
    return;
  }
  restoreTarget.value = null;
  autoRestoreError.value = '';
}

async function confirmAutoRestore(): Promise<void> {
  const entry = restoreTarget.value;
  if (!entry || autoRestoreBusy.value || restoring.value) {
    return;
  }
  autoRestoreBusy.value = true;
  autoRestoreError.value = '';
  try {
    const result = await siteBackupApi.restoreSiteAutoBackup(entry.id);
    restoreTarget.value = null;
    restoreResult.value = result;
    clearSiteRestoreNotice();
    writeSiteRestoreNotice();
    toast.show(`已从整站自动备份还原：共 ${result.projectCount} 个项目，请重新登录`);
  } catch (error) {
    if (isSessionExpiredError(error)) {
      autoRestoreError.value = mapSiteBackupError(
        error,
        '登录状态已失效，请使用备份中有效的管理员账号重新登录',
      );
      restoreTarget.value = null;
      writeSiteRestoreNotice(SESSION_EXPIRED_RESTORE_NOTICE);
    } else {
      autoRestoreError.value = mapSiteBackupError(error, '从整站自动备份还原失败，请稍后重试');
    }
    toast.show(autoRestoreError.value, 'danger');
  } finally {
    autoRestoreBusy.value = false;
  }
}

onMounted(() => {
  void loadSiteAutoBackups();
});
</script>

<template>
  <section class="backup-section site-backup-section">
    <div class="backup-bar">
      <div class="backup-title-row">
        <h3 class="backup-heading">整站备份与恢复</h3>
        <RTag variant="blue">整站级</RTag>
      </div>
      <div class="backup-controls">
        <RButton
          class="site-backup-export-btn"
          size="sm"
          variant="primary"
          :disabled="exportBusy || restoring"
          @click="exportSiteBackup"
        >
          {{ exportBusy ? '导出中...' : '导出整站备份（.tar.gz）' }}
        </RButton>
      </div>
    </div>
    <p class="field-hint backup-hint">
      整站备份包含全部账号、项目（含归档）、版本、图标源、本地图库、已同步 Iconify 副本及其更新计划；恢复将整体替换当前站点的账号、项目、图标库与平台设置，不选择性合并。
    </p>
    <div v-if="exportError" class="form-error" role="alert">{{ exportError }}</div>
    <div v-if="exportInfo" class="site-backup-export-info mono mast-index" role="status">
      {{ exportInfo }}
    </div>

    <div class="card-box site-backup-restore-box">
      <div class="mono mast-index">RESTORE FROM FILE · 上传整站备份</div>
      <h4 class="site-subheading">分析并恢复整站备份</h4>
      <div class="field">
        <label class="field-label" for="site-backup-file">整站备份文件（.tar.gz / .tgz）</label>
        <input
          id="site-backup-file"
          ref="fileInput"
          class="visually-hidden site-backup-file-input"
          type="file"
          accept=".tar.gz,.tgz,application/gzip"
          :disabled="analyzing || restoring"
          @change="onPickFile"
        />
        <div
          class="site-file-dropzone"
          :class="{ dragging: draggingFile, 'has-file': Boolean(selectedFile) }"
          @dragover.prevent="draggingFile = true"
          @dragleave.prevent="draggingFile = false"
          @drop.prevent="onDropFile"
        >
          <div class="site-file-dropzone-copy">
            <AppIcon name="upload" :size="16" />
            <span v-if="selectedFile" class="file-name mono">
              {{ selectedFile.name }}（{{ formatFileSize(selectedFile.size) }}）
            </span>
            <span v-else class="site-file-placeholder">
              拖拽整站备份包到此，或点击右侧按钮选择 .tar.gz / .tgz 文件
            </span>
          </div>
          <div class="site-file-dropzone-actions">
            <RButton
              size="sm"
              :disabled="analyzing || restoring"
              @click="triggerFilePicker"
            >
              {{ selectedFile ? '更换文件' : '选择备份文件' }}
            </RButton>
            <RButton
              v-if="selectedFile"
              size="sm"
              :disabled="analyzing || restoring"
              @click="resetSelection"
            >
              清除
            </RButton>
          </div>
        </div>
        <span class="field-hint">
          支持平台导出的 rinova-site-backup-*.tar.gz 整站备份包；上传分析不会修改当前站点。
        </span>
      </div>
      <div class="site-restore-actions">
        <RButton
          class="site-backup-analyze-btn"
          size="sm"
          :disabled="!selectedFile || analyzing || restoring"
          @click="analyzeSelected"
        >
          {{ analyzing ? '分析中...' : '上传并分析备份' }}
        </RButton>
      </div>

      <div v-if="analyzeError" class="form-error" role="alert">{{ analyzeError }}</div>

      <div v-if="analysis" class="site-analysis">
        <div class="site-analysis-head">
          <span class="mono mast-index">BACKUP CONTENTS · 备份内容</span>
          <RTag variant="blue">schema v{{ analysis.backupMeta.schemaVersion }}</RTag>
          <RTag variant="default">{{ analysis.backupMeta.format }}</RTag>
        </div>
        <div class="site-summary-line mono mast-index">
          备份生成时间 {{ formatSiteBackupTime(analysis.backupMeta.exportedAt) }}
          · 来源平台版本 v{{ analysis.backupMeta.sourceAppVersion }}
          · schemaVersion {{ analysis.backupMeta.schemaVersion }}
        </div>
        <div class="site-count-grid">
          <div v-for="item in analysisCountItems" :key="item.key" class="site-count-item">
            <span class="site-count-value mono">{{ item.value }}</span>
            <span class="mono mast-index">{{ item.label }}</span>
          </div>
        </div>

        <h4 class="site-subheading site-subheading-sm">
          备份包含的项目（{{ analysis.projects.length }}）
        </h4>
        <ul v-if="analysis.projects.length > 0" class="site-project-list">
          <li
            v-for="project in analysis.projects"
            :key="project.id"
            class="site-project-row"
          >
            <span class="row-title site-project-name">{{ project.name }}</span>
            <span class="mono mast-index">{{ project.slug }}</span>
            <RTag :variant="project.status === 'archived' ? 'warn' : 'default'">
              {{ siteBackupProjectStatusLabel(project.status) }}
            </RTag>
            <span class="mono mast-index">
              {{ project.iconCount }} 个图标 · {{ project.releaseCount }} 个版本
            </span>
          </li>
        </ul>
        <div v-else class="mono mast-index site-empty-line">备份中不包含项目。</div>

        <h4 class="site-subheading site-subheading-sm">当前站点影响范围</h4>
        <div class="site-current-summary">
          <p class="site-warning-line">
            <template v-if="analysis.currentSummary.initialized || analysis.currentInitialized">
              恢复后将整体替换当前站点：涉及 {{ analysis.currentSummary.counts.users }} 个账号、{{
                analysis.currentSummary.counts.projects
              }} 个项目、{{ analysis.currentSummary.counts.releases }} 个版本、{{
                analysis.currentSummary.counts.sources
              }} 个图标源及平台设置。
            </template>
            <template v-else>
              当前站点尚未初始化或没有数据，恢复后站点内容将来自该备份。
            </template>
            恢复前系统会自动为当前站点创建整站自动备份；自动备份失败将中止恢复，恢复失败会自动回滚。
            恢复成功后需使用备份中有效的管理员账号重新登录，当前会话可能失效。
          </p>
          <ul v-if="analysis.currentSummary.projects.length > 0" class="site-project-list">
            <li
              v-for="project in analysis.currentSummary.projects"
              :key="project.id"
              class="site-project-row"
            >
              <span class="site-project-name">{{ project.name }}</span>
              <span class="mono mast-index">{{ project.slug }}</span>
              <RTag :variant="project.status === 'archived' ? 'warn' : 'default'">
                {{ siteBackupProjectStatusLabel(project.status) }}
              </RTag>
              <span class="mono mast-index">将被替换</span>
            </li>
          </ul>
        </div>

        <div class="site-restore-confirm">
          <div class="site-confirm-check">
            <RCheckbox
              v-model="confirmRestoreChecked"
              :disabled="restoring || analyzing"
              aria-label="确认整站恢复"
            >
              我已核对备份内容与影响范围，确认将整体替换当前站点内容（账号、项目、图标库与平台设置），并了解恢复后需使用备份中有效的管理员账号重新登录。
            </RCheckbox>
          </div>
          <RButton
            class="site-restore-submit-btn"
            variant="danger"
            :disabled="!canRestore"
            @click="submitRestore"
          >
            {{ restoring ? '恢复中…' : '确认恢复整站（整体替换）' }}
          </RButton>
        </div>
      </div>

      <div v-if="restoring" class="site-restore-maintenance" role="status">
        站点正在恢复，暂停业务请求，请勿关闭页面；恢复失败将自动回滚到恢复前状态。
      </div>
      <div v-if="restoreError" class="form-error" role="alert">{{ restoreError }}</div>
    </div>

    <div v-if="restoreResult" class="card-box site-restore-result" role="status">
      <div class="mono mast-index">RESTORE COMPLETE · 恢复结果</div>
      <h4 class="site-subheading">整站恢复成功</h4>
      <div class="site-summary-line mono mast-index">
        恢复时间 {{ formatSiteBackupTime(restoreResult.restoredAt) }}
        · 项目数 {{ restoreResult.projectCount }}
        · 恢复前自动备份 ID {{ restoreResult.autoBackupId ?? '未创建（原站点为空）' }}
        <template v-if="restoreResult.restoredFromAutoBackupId">
          · 来源自动备份 ID {{ restoreResult.restoredFromAutoBackupId }}
        </template>
      </div>
      <div class="site-summary-line mono mast-index">
        备份生成时间 {{ formatSiteBackupTime(restoreResult.backupMeta.exportedAt) }}
        · 来源平台版本 v{{ restoreResult.backupMeta.sourceAppVersion }}
        · schemaVersion {{ restoreResult.backupMeta.schemaVersion }}
      </div>
      <div class="site-count-grid">
        <div v-for="item in restoreResultCountItems" :key="item.key" class="site-count-item">
          <span class="site-count-value mono">{{ item.value }}</span>
          <span class="mono mast-index">{{ item.label }}</span>
        </div>
      </div>
      <p class="site-warning-line">
        恢复后的账号与会话以备份库为准，请使用备份中有效的管理员账号重新登录；当前会话可能已失效。若需要撤销本次恢复，可在下方整站自动备份中使用「{{
          restoreResult.autoBackupId ? '恢复前自动备份' : '新生成的自动备份'
        }}」还原。
      </p>
      <div class="site-restore-result-actions">
        <RButton class="site-restore-relogin-btn" variant="primary" size="sm" @click="handleRelogin">
          前往登录
        </RButton>
        <RButton class="site-restore-reload-btn" size="sm" @click="reloadPage">刷新页面</RButton>
      </div>
    </div>
  </section>

  <section class="backup-section site-auto-backup-section">
    <div class="backup-bar">
      <div class="backup-title-row">
        <h3 class="backup-heading">整站自动备份</h3>
        <RTag variant="blue">整站级</RTag>
      </div>
      <div class="backup-controls">
        <RButton
          class="site-auto-backup-refresh-btn"
          size="sm"
          :disabled="autoBackupsLoading"
          @click="loadSiteAutoBackups"
        >
          {{ autoBackupsLoading ? '加载中…' : '刷新' }}
        </RButton>
      </div>
    </div>
    <p class="field-hint backup-hint">
      每次整站恢复（上传备份或从自动备份还原）前，系统都会先为当前站点创建独立整站自动备份；可从下方任意备份再次还原。还原前同样会先自动备份当前站点，自动备份失败将中止操作，还原失败自动回滚。
    </p>

    <div v-if="autoBackupsError" class="form-error members-error" role="alert">
      {{ autoBackupsError }}
      <RButton size="sm" :disabled="autoBackupsLoading" @click="loadSiteAutoBackups">重试</RButton>
    </div>
    <div
      v-else-if="autoBackupsLoading && siteAutoBackups.length === 0"
      class="empty-box mono"
    >
      加载整站自动备份中…
    </div>
    <div v-else-if="siteAutoBackups.length === 0" class="empty-box">
      暂无整站自动备份。执行整站恢复前，系统会自动将当前站点完整备份保存在这里。
    </div>
    <ul v-else class="site-auto-backup-list">
      <li
        v-for="entry in siteAutoBackups"
        :key="entry.id"
        class="row-line site-auto-backup-row"
        :data-auto-backup-id="entry.id"
      >
        <div class="auto-backup-main">
          <div class="auto-backup-title-line">
            <span class="row-title auto-backup-title">
              {{ siteBackupReasonLabel(entry.reason) }}
            </span>
            <RTag variant="blue">整站</RTag>
            <RTag v-if="entry.restoreCount > 0" variant="mint">
              已还原 {{ entry.restoreCount }} 次
            </RTag>
          </div>
          <div class="mono mast-index auto-backup-meta">
            备份时间 {{ formatSiteBackupTime(entry.createdAt) }}
            · 大小 {{ formatFileSize(entry.size) }}
            · 来源 {{ entry.triggeredByName ?? '系统' }}
            <template v-if="entry.backupExportedAt">
              · 备份时点 {{ formatSiteBackupTime(entry.backupExportedAt) }}
            </template>
            <template v-if="entry.sourceAppVersion">
              · 来源平台 v{{ entry.sourceAppVersion }}
            </template>
            <template v-if="entry.lastRestoredAt">
              · 最近还原 {{ formatSiteBackupTime(entry.lastRestoredAt) }}
            </template>
          </div>
          <div class="mono mast-index auto-backup-meta">
            SHA-256 <span :title="entry.sha256">{{ shortSha256(entry.sha256, 16) }}</span>
            <template v-if="entry.dbSha256">
              · DB SHA-256
              <span :title="entry.dbSha256">{{ shortSha256(entry.dbSha256, 16) }}</span>
            </template>
            <template v-if="entry.schemaVersion"> · schema v{{ entry.schemaVersion }}</template>
          </div>
        </div>
        <div class="member-actions">
          <RButton
            class="site-auto-backup-restore-btn"
            size="sm"
            :disabled="restoring || autoRestoreBusy"
            @click="openAutoRestore(entry)"
          >
            从此自动备份还原
          </RButton>
        </div>
      </li>
    </ul>
  </section>

  <RModal
    :open="Boolean(restoreTarget)"
    title="从整站自动备份还原"
    size="sm"
    @close="closeAutoRestore"
  >
    <template v-if="restoreTarget">
      <p class="confirm-text">
        将使用 {{ formatSiteBackupTime(restoreTarget.createdAt) }} 的整站自动备份（{{
          siteBackupReasonLabel(restoreTarget.reason)
        }}，{{ formatFileSize(restoreTarget.size) }}）整体替换当前站点的账号、项目、图标库与平台设置。
      </p>
      <p class="confirm-text">
        还原前系统会先为当前站点创建新的整站自动备份；若自动备份失败将中止还原，原站保持不变。还原失败会自动回滚。
        还原成功后账号与会话以该备份为准，需使用备份中有效的管理员账号重新登录。
      </p>
      <div v-if="autoRestoreBusy" class="site-restore-maintenance" role="status">
        站点正在恢复，暂停业务请求，请勿关闭页面。
      </div>
      <div v-if="autoRestoreError" class="form-error" role="alert">{{ autoRestoreError }}</div>
    </template>
    <template #footer>
      <RButton :disabled="autoRestoreBusy" @click="closeAutoRestore">取消</RButton>
      <RButton
        class="site-auto-restore-confirm-btn"
        variant="danger"
        :disabled="autoRestoreBusy"
        @click="confirmAutoRestore"
      >
        {{ autoRestoreBusy ? '还原中…' : '确认还原整站' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.backup-section {
  margin-bottom: 24px;
}

.backup-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.backup-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.backup-heading {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.backup-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.backup-hint {
  margin-bottom: 12px;
  line-height: 1.6;
}

.site-backup-export-info {
  margin-bottom: 12px;
  padding: 8px 10px;
  border-left: 3px solid var(--mint);
  background: var(--bg-2);
  border-top: 1px solid var(--line);
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  line-height: 1.5;
  word-break: break-word;
}

.site-backup-restore-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.site-subheading {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.site-subheading-sm {
  font-size: 13px;
  margin-top: 4px;
}

.site-file-dropzone {
  border: 1px dashed var(--line-strong);
  background: var(--bg-subtle);
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  transition: border-color 0.14s var(--ease), background 0.14s var(--ease);
}

.site-file-dropzone.dragging,
.site-file-dropzone:hover {
  border-color: var(--accent);
}

.site-file-dropzone.dragging {
  background: var(--soft);
}

.site-file-dropzone-copy {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  color: var(--ink-2);
}

.site-file-placeholder {
  font-size: 12.5px;
  color: var(--ink-2);
}

.site-file-dropzone-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.file-name {
  font-size: 12px;
  color: var(--ink);
  word-break: break-all;
}

.site-restore-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.site-analysis {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-top: 1px solid var(--line);
  padding-top: 10px;
}

.site-analysis-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.site-summary-line {
  line-height: 1.6;
  word-break: break-word;
}

.site-count-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
}

.site-count-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  background: var(--bg-2);
}

.site-count-value {
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.site-project-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
}

.site-project-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}

.site-project-name {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.site-empty-line {
  line-height: 1.5;
}

.site-current-summary {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.site-warning-line {
  border-left: 3px solid var(--warn);
  background: var(--bg-3);
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-2);
}

.site-restore-confirm {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-top: 1px solid var(--line);
  padding-top: 10px;
}

.site-confirm-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
  cursor: pointer;
}

.site-confirm-check input {
  margin-top: 3px;
}

.site-restore-maintenance {
  border: 1px solid var(--danger);
  border-left-width: 4px;
  background: var(--bg-3);
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
}

.site-restore-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.site-restore-result-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.empty-box {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 32px 16px;
  text-align: center;
  color: var(--ink-2);
}

.members-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.member-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.auto-backup-row {
  align-items: center;
}

.auto-backup-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.auto-backup-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.auto-backup-title {
  font-size: 16px;
}

.auto-backup-meta {
  line-height: 1.5;
  word-break: break-word;
}

.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
  margin-bottom: 8px;
}
</style>
