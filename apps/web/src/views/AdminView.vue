<script setup lang="ts">
import {
  adminCreateUserSchema,
  type AdminUser,
  type UserRole,
} from '@rinova/shared';
import { computed, onMounted, reactive, ref } from 'vue';
import { backupsApi, type AutoBackupEntry } from '../api/backups';
import { ApiError, apiGet, apiPatch, apiPost } from '../api/client';
import { sourcesApi } from '../api/sources';
import AdminSiteBackupPanel from '../components/admin/AdminSiteBackupPanel.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import RSwitch from '../components/base/RSwitch.vue';
import RTag from '../components/base/RTag.vue';
import { useAuthStore } from '../stores/auth';
import { useRuntimeStore } from '../stores/runtime';
import { useToastStore } from '../stores/toast';
import {
  autoBackupReasonLabel,
  collectAutoBackupProjects,
  mapBackupError,
  type AutoBackupProjectOption,
} from '../utils/backup';
import { formatFileSize } from '../utils/release';

type AdminTab = 'members' | 'backup' | 'offline-sync';
type ConfirmType = 'reset' | 'disable' | 'enable';

interface ConfirmState {
  type: ConfirmType;
  user: AdminUser;
}

interface PasswordResult {
  title: string;
  displayName: string;
  username: string;
  password: string;
}

const auth = useAuthStore();
const runtime = useRuntimeStore();
const toast = useToastStore();

const activeTab = ref<AdminTab>('members');
const offlineSyncEnabled = ref(true);
const offlineSyncLoading = ref(false);
const offlineSyncBusy = ref(false);
const offlineSyncError = ref('');

async function loadOfflineSyncSetting(): Promise<void> {
  offlineSyncLoading.value = true;
  offlineSyncError.value = '';
  try {
    const res = await sourcesApi.adminGetOfflineSync();
    offlineSyncEnabled.value = res.enabled;
    runtime.setOffline(res.offlineMode);
  } catch (error) {
    offlineSyncError.value = error instanceof ApiError ? error.message : '加载离线同步设置失败';
  } finally {
    offlineSyncLoading.value = false;
  }
}

function openOfflineSyncTab(): void {
  activeTab.value = 'offline-sync';
  void loadOfflineSyncSetting();
}

async function toggleOfflineSync(): Promise<void> {
  const next = !offlineSyncEnabled.value;
  offlineSyncBusy.value = true;
  offlineSyncError.value = '';
  try {
    const res = await sourcesApi.adminSetOfflineSync({ enabled: next });
    offlineSyncEnabled.value = res.enabled;
    runtime.setOffline(res.offlineMode);
    toast.show(res.enabled ? '已开启平台离线同步能力' : '已关闭平台离线同步能力');
  } catch (error) {
    offlineSyncError.value = error instanceof ApiError ? error.message : '更新离线同步设置失败';
  } finally {
    offlineSyncBusy.value = false;
  }
}
const users = ref<AdminUser[]>([]);
const loading = ref(false);
const loadError = ref('');

const createOpen = ref(false);
const createBusy = ref(false);
const createSubmitError = ref('');
const createForm = reactive({
  username: '',
  displayName: '',
  role: 'member' as UserRole,
});
const createErrors = reactive({ username: '', displayName: '' });

const confirmAction = ref<ConfirmState | null>(null);
const confirmBusy = ref(false);
const resultPassword = ref<PasswordResult | null>(null);

const roleOptions: SelectOption[] = [
  { value: 'member', label: '普通成员' },
  { value: 'admin', label: '管理员' },
];

const autoBackupProjectFilterOptions = computed<SelectOption[]>(() => [
  { value: '', label: '全部项目' },
  ...autoBackupProjectOptions.value.map((project) => ({
    value: project.id,
    label: `${project.name}${project.slug ? `（${project.slug}）` : ''}`,
  })),
]);

const confirmCopy = computed(() => {
  const action = confirmAction.value;
  if (!action) {
    return null;
  }
  const name = action.user.displayName || action.user.username;
  if (action.type === 'reset') {
    return {
      title: '重置登录密码',
      body: `确定重置「${name}」的登录密码？该成员的所有现有会话将立即失效。`,
      button: '确认重置',
      variant: 'primary' as const,
    };
  }
  if (action.type === 'disable') {
    return {
      title: '停用成员账号',
      body: `确定停用「${name}」？停用后该账号的现有会话立即失效，且无法登录、查看项目或下载历史包。`,
      button: '确认停用',
      variant: 'danger' as const,
    };
  }
  return {
    title: '恢复启用账号',
    body: `确定恢复启用「${name}」？恢复后可重新登录并访问共享项目。`,
    button: '确认启用',
    variant: 'primary' as const,
  };
});

function roleLabel(role: UserRole): string {
  return role === 'admin' ? '管理员' : '普通成员';
}

function initial(name: string): string {
  return name.slice(0, 1).toUpperCase();
}

function formatDateTime(value: number): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function loadUsers(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await apiGet<{ users: AdminUser[] }>('/api/admin/users');
    users.value = response.users;
  } catch (error) {
    loadError.value = error instanceof ApiError ? error.message : '加载成员列表失败';
  } finally {
    loading.value = false;
  }
}

function openCreate(): void {
  createForm.username = '';
  createForm.displayName = '';
  createForm.role = 'member';
  createErrors.username = '';
  createErrors.displayName = '';
  createSubmitError.value = '';
  createOpen.value = true;
}

async function submitCreate(): Promise<void> {
  createErrors.username = '';
  createErrors.displayName = '';
  createSubmitError.value = '';
  const parsed = adminCreateUserSchema.safeParse({
    username: createForm.username,
    displayName: createForm.displayName,
    role: createForm.role,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path[0] === 'username') {
        createErrors.username = issue.message;
      } else if (issue.path[0] === 'displayName') {
        createErrors.displayName = issue.message;
      }
    }
    return;
  }

  createBusy.value = true;
  try {
    const response = await apiPost<{ user: AdminUser; temporaryPassword: string }>(
      '/api/admin/users',
      parsed.data,
    );
    createOpen.value = false;
    resultPassword.value = {
      title: '成员账号已创建',
      displayName: response.user.displayName,
      username: response.user.username,
      password: response.temporaryPassword,
    };
    await loadUsers();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'USERNAME_TAKEN') {
      createErrors.username = error.message;
    } else {
      createSubmitError.value = error instanceof ApiError ? error.message : '创建失败，请稍后重试';
    }
  } finally {
    createBusy.value = false;
  }
}

function askReset(user: AdminUser): void {
  confirmAction.value = { type: 'reset', user };
}

function askToggle(user: AdminUser): void {
  confirmAction.value = { type: user.isActive ? 'disable' : 'enable', user };
}

async function runConfirm(): Promise<void> {
  const action = confirmAction.value;
  if (!action) {
    return;
  }
  confirmBusy.value = true;
  try {
    if (action.type === 'reset') {
      const response = await apiPost<{ user: AdminUser; temporaryPassword: string }>(
        `/api/admin/users/${action.user.id}/reset-password`,
      );
      confirmAction.value = null;
      resultPassword.value = {
        title: '登录密码已重置',
        displayName: response.user.displayName,
        username: response.user.username,
        password: response.temporaryPassword,
      };
      await loadUsers();
    } else {
      const isActive = action.type === 'enable';
      await apiPatch<{ user: AdminUser }>(`/api/admin/users/${action.user.id}/status`, {
        isActive,
      });
      confirmAction.value = null;
      toast.show(isActive ? '账号已恢复启用' : '账号已停用，旧会话已失效');
      await loadUsers();
    }
  } catch (error) {
    toast.show(error instanceof ApiError ? error.message : '操作失败，请稍后重试', 'danger');
    confirmAction.value = null;
  } finally {
    confirmBusy.value = false;
  }
}

async function copyPassword(): Promise<void> {
  if (!resultPassword.value) {
    return;
  }
  try {
    await navigator.clipboard.writeText(resultPassword.value.password);
    toast.show('临时密码已复制');
  } catch {
    toast.show('复制失败，请手动记录', 'danger');
  }
}

onMounted(() => {
  void loadUsers();
});

const autoBackups = ref<AutoBackupEntry[]>([]);
const autoBackupLoading = ref(false);
const autoBackupError = ref('');
const autoBackupProjectFilter = ref('');
const autoBackupProjectOptions = ref<AutoBackupProjectOption[]>([]);
const restoreTarget = ref<AutoBackupEntry | null>(null);
const restoreBusy = ref(false);
const restoreError = ref('');

let autoBackupSeq = 0;

async function loadAutoBackups(): Promise<void> {
  const seq = ++autoBackupSeq;
  autoBackupLoading.value = true;
  autoBackupError.value = '';
  try {
    const response = await backupsApi.listAutoBackups({
      kind: 'project',
      projectId: autoBackupProjectFilter.value || undefined,
    });
    if (seq !== autoBackupSeq) {
      return;
    }
    autoBackups.value = response.autoBackups;
    if (!autoBackupProjectFilter.value) {
      autoBackupProjectOptions.value = collectAutoBackupProjects(response.autoBackups);
    }
  } catch (error) {
    if (seq !== autoBackupSeq) {
      return;
    }
    autoBackupError.value = mapBackupError(error, '加载自动备份列表失败，请稍后重试');
  } finally {
    if (seq === autoBackupSeq) {
      autoBackupLoading.value = false;
    }
  }
}

function openBackupTab(): void {
  activeTab.value = 'backup';
  void loadAutoBackups();
}

function askRestore(entry: AutoBackupEntry): void {
  restoreTarget.value = entry;
  restoreError.value = '';
}

function closeRestore(): void {
  if (restoreBusy.value) {
    return;
  }
  restoreTarget.value = null;
  restoreError.value = '';
}

async function confirmRestore(): Promise<void> {
  const entry = restoreTarget.value;
  if (!entry || restoreBusy.value) {
    return;
  }
  restoreBusy.value = true;
  restoreError.value = '';
  try {
    const result = await backupsApi.restoreAutoBackup(entry.id);
    restoreTarget.value = null;
    toast.show(`已从自动备份还原项目「${result.project.name}」，还原前自动备份已留存`);
    await loadAutoBackups();
  } catch (error) {
    restoreError.value = mapBackupError(error, '从自动备份还原失败，请稍后重试');
  } finally {
    restoreBusy.value = false;
  }
}
</script>

<template>
  <div class="page-pad">
    <div class="page-head">
      <div>
        <div class="page-kicker">平台运维中心</div>
        <h2 class="page-title">平台管理</h2>
        <p class="page-desc">管理团队成员账号、整站备份恢复及平台级离线同步开关。</p>
      </div>
    </div>

    <div class="subtabs" role="tablist">
      <button
        class="subtab"
        :class="{ active: activeTab === 'members' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'members'"
        @click="activeTab = 'members'"
      >
        成员账号管理
      </button>
      <button
        class="subtab"
        :class="{ active: activeTab === 'backup' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'backup'"
        @click="openBackupTab"
      >
        备份与恢复
      </button>
      <button
        class="subtab"
        :class="{ active: activeTab === 'offline-sync' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'offline-sync'"
        @click="openOfflineSyncTab"
      >
        离线同步设置
      </button>
    </div>

    <template v-if="activeTab === 'members'">
      <div class="members-bar">
        <span class="mono mast-index">全体成员共享项目 · 登录名创建后固定不可修改</span>
        <RButton variant="primary" @click="openCreate">+ 创建成员账号</RButton>
      </div>

      <div v-if="loadError" class="form-error members-error" role="alert">
        {{ loadError }}
        <RButton size="sm" @click="loadUsers">重试</RButton>
      </div>
      <div v-else-if="loading && users.length === 0" class="empty-box mono">加载中…</div>
      <div v-else-if="users.length === 0" class="empty-box">暂无成员账号</div>
      <ul v-else class="member-list">
        <li v-for="user in users" :key="user.id" class="row-line">
          <div class="member-identity">
            <div class="avatar avatar-sm">
              <img
                v-if="user.avatarPath"
                :src="`/api/${user.avatarPath}`"
                :alt="user.displayName"
              />
              <span v-else>{{ initial(user.displayName || user.username) }}</span>
            </div>
            <div>
              <div class="member-title-line">
                <span class="row-title member-title">{{ user.displayName }}</span>
                <span class="mono mast-index">@{{ user.username }}</span>
                <RTag :variant="user.isActive ? 'mint' : 'danger'">
                  {{ user.isActive ? '正常' : '已停用' }}
                </RTag>
                <RTag :variant="user.role === 'admin' ? 'blue' : 'default'">
                  {{ roleLabel(user.role) }}
                </RTag>
                <RTag v-if="user.id === auth.user?.id">当前账号</RTag>
              </div>
              <div class="mono mast-index member-meta">
                登录名固定不可修改 · 创建于 {{ formatDateTime(user.createdAt) }}
              </div>
            </div>
          </div>
          <div class="member-actions">
            <RButton size="sm" @click="askReset(user)">重置密码</RButton>
            <RButton
              v-if="user.id !== auth.user?.id"
              size="sm"
              :variant="user.isActive ? 'danger' : 'primary'"
              @click="askToggle(user)"
            >
              {{ user.isActive ? '停用账号' : '恢复启用' }}
            </RButton>
          </div>
        </li>
      </ul>
    </template>

    <template v-else-if="activeTab === 'offline-sync'">
      <section class="card-box" style="max-width: 780px; display: flex; flex-direction: column; gap: 16px">
        <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap">
          <div>
            <h3 style="font-size: 16px; font-weight: 700; margin-bottom: 4px">开启离线同步能力</h3>
            <p style="font-size: 12.5px; color: var(--ink-2); line-height: 1.6">
              {{
                offlineSyncEnabled
                  ? '已开启：允许服务器为项目内使用的外部图标集提供本地离线缓存与按需定时更新，确保断网环境下已缓存图标集可持续检索与导入。'
                  : '已关闭：项目内引入外部在线图标集仅通过在线请求实时获取，不占用服务器额外同步任务与存储空间。'
              }}
            </p>
          </div>
          <div style="display: flex; align-items: center; gap: 10px">
            <RTag :variant="runtime.offlineMode ? 'amber' : 'mint'">
              {{ runtime.offlineMode ? '当前运行态：内网离线' : '当前运行态：联网在线' }}
            </RTag>
            <RSwitch
              :model-value="offlineSyncEnabled"
              :disabled="offlineSyncBusy || offlineSyncLoading"
              aria-label="开启离线同步"
              @update:model-value="toggleOfflineSync"
            />
          </div>
        </div>
        <div v-if="offlineSyncError" class="form-error">{{ offlineSyncError }}</div>
      </section>
    </template>

    <template v-else-if="activeTab === 'backup'">
      <section class="backup-section">
        <div class="backup-bar">
          <div>
            <h3 class="backup-heading">单项目自动备份与还原</h3>
          </div>
          <div class="backup-controls">
            <div class="backup-filter">
              <RSelect
                v-model="autoBackupProjectFilter"
                :options="autoBackupProjectFilterOptions"
                size="sm"
                aria-label="按项目过滤自动备份"
                @change="loadAutoBackups"
              />
            </div>
            <RButton size="sm" :disabled="autoBackupLoading" @click="loadAutoBackups">
              {{ autoBackupLoading ? '加载中…' : '刷新' }}
            </RButton>
          </div>
        </div>
        <p class="field-hint backup-hint">
          覆盖已有项目或从自动备份恢复前，系统会自动留存目标项目的完整备份。自动备份独立保存，可按目标项目和覆盖时间找回并还原；从备份还原前同样会先自动备份当前项目，自动备份失败将中止操作。
        </p>

        <div v-if="autoBackupError" class="form-error members-error" role="alert">
          {{ autoBackupError }}
          <RButton size="sm" :disabled="autoBackupLoading" @click="loadAutoBackups">重试</RButton>
        </div>
        <div
          v-else-if="autoBackupLoading && autoBackups.length === 0"
          class="empty-box mono"
        >
          加载自动备份中…
        </div>
        <div v-else-if="autoBackups.length === 0" class="empty-box">
          {{
            autoBackupProjectFilter
              ? '该项目暂无自动备份记录。'
              : '暂无项目自动备份。覆盖已有项目或从自动备份还原后，操作前的项目副本会保留在这里。'
          }}
        </div>
        <ul v-else class="auto-backup-list">
          <li v-for="entry in autoBackups" :key="entry.id" class="row-line auto-backup-row">
            <div class="auto-backup-main">
              <div class="auto-backup-title-line">
                <span class="row-title auto-backup-title">
                  {{ entry.projectName ?? '未知项目' }}
                </span>
                <span class="mono mast-index">
                  {{ entry.projectSlug ?? entry.projectId ?? '—' }}
                </span>
                <RTag variant="blue">{{ autoBackupReasonLabel(entry.reason) }}</RTag>
                <RTag v-if="entry.restoreCount > 0" variant="mint">
                  已还原 {{ entry.restoreCount }} 次
                </RTag>
              </div>
              <div class="mono mast-index auto-backup-meta">
                备份时间 {{ formatDateTime(entry.createdAt) }} · 大小 {{ formatFileSize(entry.size) }}
                · 来源 {{ entry.triggeredByName ?? '系统' }}
                <template v-if="entry.sourceAppVersion">
                  · 来源平台 v{{ entry.sourceAppVersion }}
                </template>
                <template v-if="entry.backupExportedAt">
                  · 备份时点 {{ formatDateTime(entry.backupExportedAt) }}
                </template>
                <template v-if="entry.lastRestoredAt">
                  · 最近还原 {{ formatDateTime(entry.lastRestoredAt) }}
                </template>
              </div>
            </div>
            <div class="member-actions">
              <RButton size="sm" @click="askRestore(entry)">从此备份还原</RButton>
            </div>
          </li>
        </ul>
      </section>

      <AdminSiteBackupPanel />
    </template>

    <RModal :open="createOpen" title="创建成员账号" size="sm" @close="createOpen = false">
      <form class="modal-form" novalidate @submit.prevent="submitCreate">
        <RInput
          v-model="createForm.username"
          label="登录名（创建后固定）"
          placeholder="例如：wangyue"
          mono
          autocomplete="off"
          :error="createErrors.username"
        />
        <RInput
          v-model="createForm.displayName"
          label="显示昵称"
          placeholder="例如：王悦"
          :error="createErrors.displayName"
        />
        <div class="field">
          <label class="field-label" for="new-user-role">角色</label>
          <RSelect
            id="new-user-role"
            v-model="createForm.role"
            :options="roleOptions"
            aria-label="角色"
          />
        </div>
        <p class="field-hint">创建后系统将生成 12 位临时密码，仅显示一次，请交给成员本人。</p>
        <div v-if="createSubmitError" class="form-error" role="alert">{{ createSubmitError }}</div>
      </form>
      <template #footer>
        <RButton :disabled="createBusy" @click="createOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="createBusy" @click="submitCreate">
          {{ createBusy ? '创建中…' : '创建账号' }}
        </RButton>
      </template>
    </RModal>

    <RModal
      :open="Boolean(confirmAction)"
      :title="confirmCopy?.title ?? ''"
      size="sm"
      @close="confirmAction = null"
    >
      <p class="confirm-text">{{ confirmCopy?.body }}</p>
      <template #footer>
        <RButton :disabled="confirmBusy" @click="confirmAction = null">取消</RButton>
        <RButton
          :variant="confirmCopy?.variant ?? 'primary'"
          :disabled="confirmBusy"
          @click="runConfirm"
        >
          {{ confirmBusy ? '处理中…' : confirmCopy?.button }}
        </RButton>
      </template>
    </RModal>

    <RModal
      :open="Boolean(resultPassword)"
      :title="resultPassword?.title ?? '临时密码'"
      size="sm"
      @close="resultPassword = null"
    >
      <template v-if="resultPassword">
        <p class="confirm-text">
          已为 {{ resultPassword.displayName }}（@{{ resultPassword.username }}）设置临时密码。
          该密码仅显示一次，关闭后无法再次查看，请立即交给成员本人并提醒其登录后修改。
        </p>
        <div class="code password-code">{{ resultPassword.password }}</div>
      </template>
      <template #footer>
        <RButton @click="copyPassword">复制密码</RButton>
        <RButton variant="primary" @click="resultPassword = null">我已保存，关闭</RButton>
      </template>
    </RModal>

    <RModal
      :open="Boolean(restoreTarget)"
      title="从自动备份还原项目"
      size="sm"
      @close="closeRestore"
    >
      <template v-if="restoreTarget">
        <p class="confirm-text">
          将使用 {{ formatDateTime(restoreTarget.createdAt) }} 的自动备份（{{
            autoBackupReasonLabel(restoreTarget.reason)
          }}，{{ formatFileSize(restoreTarget.size) }}）还原项目「{{
            restoreTarget.projectName ?? '未知项目'
          }}」。
        </p>
        <p class="confirm-text">
          还原前系统会先自动备份当前项目；若自动备份失败将中止还原，原项目保持不变。已使用的 Unicode
          占用记录会保留，还原后不会重新分配。归档项目还原后仍为只读。
        </p>
        <div v-if="restoreError" class="form-error" role="alert">{{ restoreError }}</div>
      </template>
      <template #footer>
        <RButton :disabled="restoreBusy" @click="closeRestore">取消</RButton>
        <RButton variant="primary" :disabled="restoreBusy" @click="confirmRestore">
          {{ restoreBusy ? '还原中…' : '确认还原' }}
        </RButton>
      </template>
    </RModal>
  </div>
</template>

<style scoped>
.members-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.members-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.empty-box {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 32px 16px;
  text-align: center;
  color: var(--ink-2);
}

.member-identity {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.member-title-line {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.member-title {
  font-size: 17px;
}

.member-meta {
  margin-top: 4px;
}

.member-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.password-code {
  font-size: 18px;
  letter-spacing: 0.12em;
  text-align: center;
  padding: 14px;
}

.backup-section {
  margin-bottom: 24px;
}

.backup-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.backup-heading {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-top: 4px;
}

.backup-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.backup-filter {
  width: 220px;
  min-height: 28px;
  padding: 4px 8px;
  font-size: 12px;
}

.backup-hint {
  margin-bottom: 12px;
  line-height: 1.6;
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
}
</style>
