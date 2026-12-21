<script setup lang="ts">
import {
  adminCreateUserSchema,
  type AdminUser,
  type UserRole,
} from '@rinova/shared';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { backupsApi, type AutoBackupEntry } from '../api/backups';
import { ApiError, apiGet, apiPatch, apiPost } from '../api/client';
import { sourcesApi } from '../api/sources';
import AdminAiConfigPanel from '../components/admin/AdminAiConfigPanel.vue';
import AdminSiteBackupPanel from '../components/admin/AdminSiteBackupPanel.vue';
import AppIcon from '../components/base/AppIcon.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import RSwitch from '../components/base/RSwitch.vue';
import { useSlidingTabBar } from '../composables/useSlidingTabBar';
import { useAuthStore } from '../stores/auth';
import { useRuntimeStore } from '../stores/runtime';
import { useToastStore } from '../stores/toast';
import {
  autoBackupReasonLabel,
  collectAutoBackupProjects,
  mapBackupError,
  type AutoBackupProjectOption,
} from '../utils/backup';
import { writeClipboardText } from '../utils/clipboard';
import { formatDate, formatDateTime } from '../utils/format';
import { formatFileSize } from '../utils/release';

type AdminTab = 'members' | 'backup' | 'offline-sync' | 'ai';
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

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const runtime = useRuntimeStore();
const toast = useToastStore();

function resolveInitialTab(): AdminTab {
  const q = typeof route.query.tab === 'string' ? route.query.tab : '';
  if (q === 'backup' || q === 'offline-sync' || q === 'ai') {
    return q;
  }
  return 'members';
}

const activeTab = ref<AdminTab>(resolveInitialTab());
const adminTabsRef = ref<HTMLElement | null>(null);
const { indicatorStyle: adminIndicatorStyle } = useSlidingTabBar(adminTabsRef, activeTab);

watch(
  () => route.query.tab,
  (tab) => {
    if (tab === 'members' || tab === 'backup' || tab === 'offline-sync' || tab === 'ai') {
      activeTab.value = tab;
      if (tab === 'backup') {
        void loadAutoBackups();
      } else if (tab === 'offline-sync') {
        void loadOfflineSyncSetting();
      }
    }
  },
);

function selectTab(tab: AdminTab): void {
  activeTab.value = tab;
  if (tab === 'backup') {
    void loadAutoBackups();
  } else if (tab === 'offline-sync') {
    void loadOfflineSyncSetting();
  }
  if (route.query.tab !== tab) {
    void router.replace({
      path: '/admin',
      query: { ...route.query, tab },
    });
  }
}

// Offline sync
const offlineSyncEnabled = ref(true);
const offlineSyncLoading = ref(false);
const offlineSyncBusy = ref(false);
const offlineSyncError = ref('');
const offlineSyncErrorSource = ref<'load' | 'toggle'>('load');

async function loadOfflineSyncSetting(): Promise<void> {
  offlineSyncLoading.value = true;
  offlineSyncError.value = '';
  try {
    const res = await sourcesApi.adminGetOfflineSync();
    offlineSyncEnabled.value = res.enabled;
    runtime.setOffline(res.offlineMode);
  } catch (error) {
    offlineSyncErrorSource.value = 'load';
    offlineSyncError.value = error instanceof ApiError ? error.message : '加载离线同步设置失败';
  } finally {
    offlineSyncLoading.value = false;
  }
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
    offlineSyncErrorSource.value = 'toggle';
    offlineSyncError.value =
      error instanceof ApiError ? error.message : '更新离线同步设置失败，请重试';
  } finally {
    offlineSyncBusy.value = false;
  }
}

function retryOfflineSync(): void {
  if (offlineSyncErrorSource.value === 'toggle') {
    void toggleOfflineSync();
  } else {
    void loadOfflineSyncSetting();
  }
}

// Members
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
      body: `确定停用「${name}」？停用后该账号的现有会话与 MCP 令牌均立即失效。`,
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
  if (user.id === auth.user?.id) {
    return;
  }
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
      toast.show(isActive ? '账号已恢复启用' : '账号已停用，会话与访问令牌均已失效');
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
  const ok = await writeClipboardText(resultPassword.value.password);
  toast.show(ok ? '临时密码已复制' : '复制失败，请手动选中记录', ok ? 'default' : 'danger');
}

// Project auto-backups
const autoBackups = ref<AutoBackupEntry[]>([]);
const autoBackupLoading = ref(false);
const autoBackupError = ref('');
const autoBackupProjectFilter = ref('');
const autoBackupProjectOptions = ref<AutoBackupProjectOption[]>([]);
const restoreTarget = ref<AutoBackupEntry | null>(null);
const restoreBusy = ref(false);
const restoreError = ref('');

const autoBackupProjectFilterOptions = computed<SelectOption[]>(() => [
  { value: '', label: '全部项目' },
  ...autoBackupProjectOptions.value.map((project) => ({
    value: project.id,
    label: `${project.name}${project.slug ? `（${project.slug}）` : ''}`,
  })),
]);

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
    toast.show(`已从自动备份还原项目「${result.project.name}」，还原前快照已保留`);
    await loadAutoBackups();
  } catch (error) {
    restoreError.value = mapBackupError(error, '从自动备份还原失败，请稍后重试');
  } finally {
    restoreBusy.value = false;
  }
}

onMounted(() => {
  void loadUsers();
  if (activeTab.value === 'backup') {
    void loadAutoBackups();
  } else if (activeTab.value === 'offline-sync') {
    void loadOfflineSyncSetting();
  }
});
</script>

<template>
  <div class="admin-page">
    <!-- Full-bleed sticky 4-tab bar with FLIP 3px indicator -->
    <div class="admin-bar">
      <div ref="adminTabsRef" class="subtabs admin-tabs" role="tablist" aria-label="平台管理">
        <button
          class="subtab"
          :class="{ active: activeTab === 'members' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'members'"
          @click="selectTab('members')"
        >
          成员账号管理
        </button>
        <button
          class="subtab"
          :class="{ active: activeTab === 'backup' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'backup'"
          @click="selectTab('backup')"
        >
          备份与恢复
        </button>
        <button
          class="subtab"
          :class="{ active: activeTab === 'offline-sync' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'offline-sync'"
          @click="selectTab('offline-sync')"
        >
          离线同步设置
        </button>
        <button
          class="subtab"
          :class="{ active: activeTab === 'ai' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'ai'"
          data-testid="admin-tab-ai"
          @click="selectTab('ai')"
        >
          <AppIcon name="sparkle" :size="13" />
          <span>AI 配置</span>
        </button>
        <span class="subtab-indicator" :style="adminIndicatorStyle" aria-hidden="true" />
      </div>

      <div v-if="activeTab === 'members'" class="admin-bar-right">
        <button type="button" class="btn btn-blue" @click="openCreate">
          <AppIcon name="plus" :size="14" />
          <span>添加成员</span>
        </button>
      </div>
    </div>

    <!-- ==================== TAB 1: MEMBERS (5-column table) ==================== -->
    <section v-if="activeTab === 'members'" class="admin-content">
      <div v-if="loadError" class="form-error" role="alert">{{ loadError }}</div>
      <div v-else-if="loading && users.length === 0" class="field-hint">正在加载成员列表...</div>
      <div v-else class="table-wrap">
        <table class="member-table">
          <thead>
            <tr>
              <th>成员</th>
              <th>角色</th>
              <th>状态</th>
              <th>创建时间</th>
              <th style="text-align: right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="user in users" :key="user.id">
              <td>
                <div class="member-cell">
                  <span class="avatar avatar-sm">{{ initial(user.displayName || user.username) }}</span>
                  <div class="member-info">
                    <div class="member-name-row">
                      <strong>{{ user.displayName || user.username }}</strong>
                      <span v-if="user.id === auth.user?.id" class="tag tag-accent">我</span>
                    </div>
                    <span class="mono member-username">@{{ user.username }}</span>
                  </div>
                </div>
              </td>
              <td>
                <span class="tag" :class="user.role === 'admin' ? 'tag-accent' : ''">
                  {{ roleLabel(user.role) }}
                </span>
              </td>
              <td>
                <span class="tag" :class="user.isActive ? 'tag-mint' : 'tag-danger'">
                  {{ user.isActive ? '已启用' : '已停用' }}
                </span>
              </td>
              <td class="mono member-date">{{ formatDate(user.createdAt) }}</td>
              <td style="text-align: right">
                <div class="table-ops">
                  <button type="button" class="btn btn-sm" @click="askReset(user)">重置密码</button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :class="user.isActive ? 'btn-danger' : ''"
                    :disabled="user.id === auth.user?.id"
                    :title="user.id === auth.user?.id ? '无法停用当前登录账号' : ''"
                    @click="askToggle(user)"
                  >
                    {{ user.isActive ? '停用' : '启用' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- ==================== TAB 2: BACKUP & RESTORE (Project Auto-Backup -> Site Backup -> Site Auto-Backup) ==================== -->
    <section v-else-if="activeTab === 'backup'" class="admin-content backup-stack">
      <!-- 1. Project-level Auto Backups -->
      <div class="backup-block">
        <header class="backup-block-head">
          <div>
            <div class="backup-title-row">
              <h3>单项目自动留存快照</h3>
              <span class="tag">单项目级</span>
            </div>
            <p class="field-hint">
              在项目还原或覆盖操作前自动留存的单项目快照，仅恢复单个项目，不影响站点其他项目与账号。
            </p>
          </div>
          <div class="backup-filter-row">
            <RSelect
              v-model="autoBackupProjectFilter"
              :options="autoBackupProjectFilterOptions"
              aria-label="按项目筛选自动备份"
              @update:model-value="loadAutoBackups"
            />
            <button
              type="button"
              class="btn btn-sm"
              :disabled="autoBackupLoading"
              @click="loadAutoBackups"
            >
              <AppIcon name="refresh" :size="13" />
              <span>{{ autoBackupLoading ? '加载中...' : '刷新' }}</span>
            </button>
          </div>
        </header>

        <div v-if="autoBackupError" class="form-error" role="alert">{{ autoBackupError }}</div>
        <div v-else-if="autoBackupLoading && autoBackups.length === 0" class="field-hint">
          正在加载自动留存快照...
        </div>
        <div v-else-if="autoBackups.length === 0" class="card-box field-hint">
          暂无单项目自动留存快照。
        </div>
        <div v-else class="table-wrap">
          <table class="member-table">
            <thead>
              <tr>
                <th>项目</th>
                <th>触发原因</th>
                <th>留存时间</th>
                <th>体积</th>
                <th style="text-align: right">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in autoBackups" :key="entry.id">
                <td>
                  <strong>{{ entry.projectName || entry.projectSlug || '未知项目' }}</strong>
                  <div v-if="entry.projectSlug" class="mono" style="font-size: 11px; color: var(--ink-3)">
                    {{ entry.projectSlug }}
                  </div>
                </td>
                <td>{{ autoBackupReasonLabel(entry.reason) }}</td>
                <td class="mono">{{ formatDateTime(entry.createdAt) }}</td>
                <td class="mono">{{ formatFileSize(entry.size) }}</td>
                <td style="text-align: right">
                  <button type="button" class="btn btn-sm" @click="askRestore(entry)">
                    还原此项目
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 2 & 3. Site Backup & Restore + Site Auto-Backups -->
      <AdminSiteBackupPanel />
    </section>

    <!-- ==================== TAB 3: OFFLINE SYNC ==================== -->
    <section v-else-if="activeTab === 'offline-sync'" class="admin-content">
      <div class="card-box offline-card">
        <div class="offline-row">
          <div class="offline-copy">
            <h3>外部图标库离线同步</h3>
            <p class="field-hint">
              {{
                offlineSyncEnabled
                  ? '当前已开启：允许按计划或手动从联网源拉取外部图标库到本地缓存，内网离线时可直接检索已缓存的库。'
                  : '当前已关闭：系统不会发起外部图标库同步请求，成员仅可使用本地 SVG 上传、AI 创作及已有缓存。'
              }}
            </p>
          </div>
          <div class="offline-switch-wrap">
            <span class="tag" :class="offlineSyncEnabled ? 'tag-mint' : ''">
              {{ offlineSyncEnabled ? '已开启' : '已关闭' }}
            </span>
            <RSwitch
              :model-value="offlineSyncEnabled"
              :disabled="offlineSyncLoading || offlineSyncBusy"
              aria-label="外部图标库离线同步开关"
              @update:model-value="toggleOfflineSync"
            />
          </div>
        </div>

        <div v-if="offlineSyncError" class="offline-error-bar">
          <div class="form-error" role="alert">{{ offlineSyncError }}</div>
          <button
            type="button"
            class="btn btn-sm"
            :disabled="offlineSyncBusy || offlineSyncLoading"
            @click="retryOfflineSync"
          >
            <AppIcon name="refresh" :size="13" />
            <span>重试</span>
          </button>
        </div>
      </div>
    </section>

    <!-- ==================== TAB 4: AI CONFIG ==================== -->
    <section v-else class="admin-ai-wrap">
      <AdminAiConfigPanel />
    </section>

    <!-- Create Member Modal -->
    <RModal :open="createOpen" title="添加团队成员" size="sm" @close="createOpen = false">
      <div class="modal-form">
        <div v-if="createSubmitError" class="form-error" role="alert">{{ createSubmitError }}</div>
        <RInput
          v-model="createForm.username"
          label="登录账号"
          placeholder="例如：lin.chen"
          hint="创建后不可修改"
          :error="createErrors.username"
          mono
          required
        />
        <RInput
          v-model="createForm.displayName"
          label="显示昵称"
          placeholder="例如：林晨"
          :error="createErrors.displayName"
          required
        />
        <div class="field">
          <label class="field-label">角色</label>
          <RSelect v-model="createForm.role" :options="roleOptions" />
          <span class="field-hint">新成员可访问团队共享项目</span>
        </div>
      </div>
      <template #footer>
        <RButton @click="createOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="createBusy" @click="submitCreate">
          {{ createBusy ? '创建中...' : '创建账号' }}
        </RButton>
      </template>
    </RModal>

    <!-- Confirm Reset / Disable / Enable Modal -->
    <RModal
      :open="Boolean(confirmAction)"
      :title="confirmCopy?.title ?? ''"
      size="sm"
      @close="confirmAction = null"
    >
      <p class="field-hint">{{ confirmCopy?.body }}</p>
      <template #footer>
        <RButton @click="confirmAction = null">取消</RButton>
        <RButton
          :variant="confirmCopy?.variant ?? 'primary'"
          :disabled="confirmBusy"
          @click="runConfirm"
        >
          {{ confirmBusy ? '执行中...' : confirmCopy?.button }}
        </RButton>
      </template>
    </RModal>

    <!-- Temporary Password Modal -->
    <RModal
      :open="Boolean(resultPassword)"
      :title="resultPassword?.title ?? ''"
      size="sm"
      @close="resultPassword = null"
    >
      <div v-if="resultPassword" class="modal-form">
        <p class="field-hint">
          请将以下一次性临时密码安全发送给 <strong>{{ resultPassword.displayName }}</strong>（@{{ resultPassword.username }}），关闭弹窗后将无法再次查看。
        </p>
        <div class="code mono" style="font-size: 16px; text-align: center">
          {{ resultPassword.password }}
        </div>
      </div>
      <template #footer>
        <RButton @click="copyPassword">复制密码</RButton>
        <RButton variant="primary" @click="resultPassword = null">我已记下</RButton>
      </template>
    </RModal>

    <!-- Project Auto-Backup Restore Modal -->
    <RModal :open="Boolean(restoreTarget)" title="确认还原单项目快照" size="sm" @close="closeRestore">
      <div class="modal-form">
        <div v-if="restoreError" class="form-error" role="alert">{{ restoreError }}</div>
        <p class="field-hint">
          确认将项目「{{ restoreTarget?.projectName || restoreTarget?.projectSlug }}」还原到此自动快照？还原前系统会自动留存当前状态备份。
        </p>
      </div>
      <template #footer>
        <RButton :disabled="restoreBusy" @click="closeRestore">取消</RButton>
        <RButton variant="primary" :disabled="restoreBusy" @click="confirmRestore">
          {{ restoreBusy ? '还原中...' : '确认还原' }}
        </RButton>
      </template>
    </RModal>
  </div>
</template>

<style scoped>
.admin-page {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.admin-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0 var(--pad);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.admin-tabs {
  max-width:100%; overflow-x:auto; flex-wrap:nowrap;
  border-bottom: none;
  margin-bottom: -1px;
}

.admin-bar-right {
  padding: 6px 0;
}

.admin-content {
  padding: 24px var(--pad) 72px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.admin-ai-wrap {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.table-wrap {
  border: 1px solid var(--line);
  overflow-x: auto;
}

.member-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--bg);
}

.member-table th,
.member-table td {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-size: 13px;
}

.member-table th {
  background: var(--bg-subtle);
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-2);
}

.member-table tr:last-child td {
  border-bottom: none;
}

.member-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.member-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.member-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.member-username {
  font-size: 11.5px;
  color: var(--ink-3);
}

.member-date {
  font-size: 12px;
  color: var(--ink-2);
}

.table-ops {
  display: inline-flex;
  gap: 6px;
}

.backup-stack {
  gap: 32px;
}

.backup-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.backup-block-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.backup-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 3px;
}

.backup-title-row h3 {
  font-size: 16px;
  font-weight: 700;
}

.backup-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.offline-card {
  max-width: 820px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.offline-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.offline-copy {
  flex: 1;
  min-width: 240px;
}

.offline-copy h3 {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 4px;
}

.offline-switch-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.offline-error-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
</style>
