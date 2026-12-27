<script setup lang="ts">
import {
  SYNC_SCHEDULE_CRON_EXPR,
  adminCreateUserSchema,
  type AdminUser,
  type IconSourceItem,
  type SourceScheduleFrequency,
  type UserRole,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { backupsApi, type AutoBackupEntry } from '../api/backups';
import { ApiError, apiGet, apiPatch, apiPost } from '../api/client';
import { sourcesApi } from '../api/sources';
import AdminPlatformPanel from '../components/admin/AdminPlatformPanel.vue';
import AdminAiConfigPanel from '../components/admin/AdminAiConfigPanel.vue';
import AdminLoginLogsPanel from '../components/admin/AdminLoginLogsPanel.vue';
import AdminSiteBackupPanel from '../components/admin/AdminSiteBackupPanel.vue';
import AppIcon from '../components/base/AppIcon.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import RSwitch from '../components/base/RSwitch.vue';
import { formatSourceReplicaStatus } from '../components/workbench/import-modals-state';
import { useAuthStore } from '../stores/auth';
import { useRuntimeStore } from '../stores/runtime';
import { useToastStore } from '../stores/toast';
import { generateInitialPassword, resolveAvatarUrl } from '../utils/avatar-crop';
import {
  autoBackupReasonLabel,
  collectAutoBackupProjects,
  mapBackupError,
  type AutoBackupProjectOption,
} from '../utils/backup';
import { writeClipboardText } from '../utils/clipboard';
import { formatErrorMessage } from '../utils/error-messages';
import { formatDate, formatDateTime } from '../utils/format';
import { formatFileSize } from '../utils/release';

type AdminTab = 'platform' | 'members' | 'backup' | 'offline-sync' | 'ai' | 'login-logs';
type MemberStatusFilter = 'all' | 'active' | 'disabled';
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

const ADMIN_SECTIONS: ReadonlyArray<{
  id: AdminTab;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'members',
    label: '成员账号',
    subtitle: '平台不开放公开注册，账号由管理员统一创建。停用后无法登录，其创建的项目与历史记录保留。',
  },
  {
    id: 'backup',
    label: '备份与恢复',
    subtitle: '整站备份用于迁移与灾备；单项目覆盖还原前自动留存快照，支持按项目单独回退。',
  },
  {
    id: 'offline-sync',
    label: '离线同步',
    subtitle: '管理外部图标库服务器副本与定时同步计划；断网离线时成员仍可检索已同步副本。',
  },
  {
    id: 'platform',
    label: '平台配置',
    subtitle: '以下设置对所有成员生效。',
  },
  {
    id: 'ai',
    label: 'AI 服务',
    subtitle: '配置模型服务商连接、加密密钥与可用模型；通过合规测试并启用后对成员生效。',
  },
  {
    id: 'login-logs',
    label: '登录日志',
    subtitle: '回查平台账号的登录时间、来源客户端与认证结果；默认保留最近 90 天，仅管理员可见。',
  },
];

const SCHEDULE_OPTIONS: SelectOption[] = [
  { value: 'off', label: '关闭' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'hourly', label: '每小时' },
];

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const runtime = useRuntimeStore();
const toast = useToastStore();

function normalizeTab(raw: unknown): AdminTab {
  if (raw === 'platform' || raw === 'backup' || raw === 'ai' || raw === 'login-logs') {
    return raw;
  }
  if (raw === 'offline-sync' || raw === 'sync') {
    return 'offline-sync';
  }
  return 'members';
}

const activeTab = ref<AdminTab>(normalizeTab(route.query.tab));
const currentSectionMeta = computed(
  () => ADMIN_SECTIONS.find((s) => s.id === activeTab.value) ?? ADMIN_SECTIONS[0]!,
);

watch(
  () => route.query.tab,
  (tab) => {
    const normalized = normalizeTab(tab);
    activeTab.value = normalized;
    if (normalized === 'backup') {
      void loadAutoBackups();
    } else if (normalized === 'offline-sync') {
      void loadOfflineSyncAll();
    }
  },
);

function selectTab(tab: AdminTab): void {
  activeTab.value = tab;
  if (tab === 'backup') {
    void loadAutoBackups();
  } else if (tab === 'offline-sync') {
    void loadOfflineSyncAll();
  }
  if (route.query.tab !== tab) {
    void router.replace({
      path: '/admin',
      query: { ...route.query, tab },
    });
  }
}

// ==================== 1. MEMBERS ====================
const users = ref<AdminUser[]>([]);
const loading = ref(false);
const loadError = ref('');
const memberQuery = ref('');
const memberStatusFilter = ref<MemberStatusFilter>('all');
const failedAvatarIds = ref<Set<string>>(new Set());

function memberAvatarUrl(user: AdminUser): string | null {
  if (failedAvatarIds.value.has(user.id)) {
    return null;
  }
  if (user.id === auth.user?.id) {
    return auth.avatarUrl;
  }
  return resolveAvatarUrl(user.avatarPath);
}

function markAvatarFailed(userId: string): void {
  if (failedAvatarIds.value.has(userId)) {
    return;
  }
  const next = new Set(failedAvatarIds.value);
  next.add(userId);
  failedAvatarIds.value = next;
}

const memberCounts = computed(() => ({
  all: users.value.length,
  active: users.value.filter((u) => u.isActive).length,
  disabled: users.value.filter((u) => !u.isActive).length,
}));

const filteredUsers = computed(() => {
  const q = memberQuery.value.trim().toLowerCase();
  return users.value.filter((u) => {
    if (memberStatusFilter.value === 'active' && !u.isActive) {
      return false;
    }
    if (memberStatusFilter.value === 'disabled' && u.isActive) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      u.username.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q)
    );
  });
});

const createOpen = ref(false);
const createBusy = ref(false);
const createSubmitError = ref('');
const createForm = reactive({
  username: '',
  displayName: '',
  role: 'member' as UserRole,
  password: '',
});
const createErrors = reactive({ username: '', displayName: '', password: '' });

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
      body: `确定重置「${name}」的登录密码？原密码立即失效，该成员已登录的所有设备将全部退出。`,
      button: '确认重置',
      variant: 'primary' as const,
    };
  }
  if (action.type === 'disable') {
    return {
      title: '停用成员账号',
      body: `确定停用「${name}」？停用后该账号的现有登录会话与访问令牌均立即失效；其创建的项目与历史版本保留。`,
      button: '确认停用',
      variant: 'danger' as const,
    };
  }
  return {
    title: '恢复启用账号',
    body: `确定恢复启用「${name}」？启用后该成员可重新登录并访问团队共享项目。`,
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
    failedAvatarIds.value = new Set();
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
  createForm.password = generateInitialPassword();
  createErrors.username = '';
  createErrors.displayName = '';
  createErrors.password = '';
  createSubmitError.value = '';
  createOpen.value = true;
}

function regenerateInitialPassword(): void {
  createForm.password = generateInitialPassword();
  createErrors.password = '';
}

async function copyInitialPassword(): Promise<void> {
  const ok = await writeClipboardText(createForm.password);
  toast.show(ok ? '已复制初始密码' : '复制失败，请手动选中复制', ok ? 'ok' : 'danger');
}

async function submitCreate(): Promise<void> {
  createErrors.username = '';
  createErrors.displayName = '';
  createErrors.password = '';
  createSubmitError.value = '';

  const parsed = adminCreateUserSchema.safeParse({
    username: createForm.username,
    displayName: createForm.displayName,
    role: createForm.role,
    password: createForm.password,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === 'username') {
        createErrors.username = issue.message;
      } else if (key === 'displayName') {
        createErrors.displayName = issue.message;
      } else if (key === 'password') {
        createErrors.password = issue.message;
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
    // L2 边界：真实成员创建不提供「撤销」删除账号动作，统一通过停用控制权限
    toast.show(
      `已创建成员「${response.user.displayName}」（@${response.user.username}），请将初始密码告知对方`,
      'ok',
    );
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
      createSubmitError.value =
        error instanceof ApiError ? error.message : '创建失败，请稍后重试';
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
      toast.show(
        isActive ? '账号已恢复启用' : '账号已停用，现有会话与访问令牌均已失效',
        'ok',
      );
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
  toast.show(ok ? '临时密码已复制' : '复制失败，请手动选中记录', ok ? 'ok' : 'danger');
}

// ==================== 2. PROJECT AUTO-BACKUPS ====================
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
    toast.show(`已从自动备份还原项目「${result.project.name}」，还原前快照已保留`, 'ok');
    await loadAutoBackups();
  } catch (error) {
    restoreError.value = mapBackupError(error, '从自动备份还原失败，请稍后重试');
  } finally {
    restoreBusy.value = false;
  }
}

// ==================== 3. OFFLINE SYNC & ICON SOURCES ====================
const offlineSyncEnabled = ref(true);
const offlineMode = ref(false);
const offlineSyncLoading = ref(false);
const offlineSyncBusy = ref(false);
const offlineSyncError = ref('');

const adminSources = ref<IconSourceItem[]>([]);
const sourcesLoading = ref(false);
const sourcesError = ref('');
const syncingSourceIds = ref(new Set<string>());
const updatingSourceIds = ref(new Set<string>());
const pollTimers = new Map<string, ReturnType<typeof setTimeout>>();

const syncedSourceCount = computed(
  () =>
    adminSources.value.filter(
      (s) => s.localSynced || s.kind === 'local_json' || s.kind === 'local_zip',
    ).length,
);

const localReplicaIconCount = computed(() =>
  adminSources.value.reduce(
    (sum, s) =>
      s.localSynced || s.kind === 'local_json' || s.kind === 'local_zip'
        ? sum + s.iconCount
        : sum,
    0,
  ),
);

function clearPollTimers(): void {
  for (const timer of pollTimers.values()) {
    clearTimeout(timer);
  }
  pollTimers.clear();
}

onBeforeUnmount(clearPollTimers);

async function loadOfflineSyncAll(): Promise<void> {
  offlineSyncLoading.value = true;
  sourcesLoading.value = true;
  offlineSyncError.value = '';
  sourcesError.value = '';
  try {
    const [settingRes, sourcesRes] = await Promise.all([
      sourcesApi.adminGetOfflineSync(),
      sourcesApi.adminList(),
    ]);
    offlineSyncEnabled.value = settingRes.enabled;
    offlineMode.value = settingRes.offlineMode;
    runtime.setOffline(settingRes.offlineMode);
    adminSources.value = sourcesRes.sources;
  } catch (error) {
    const msg = formatErrorMessage(error, '加载离线同步与图库来源失败');
    offlineSyncError.value = msg;
    sourcesError.value = msg;
  } finally {
    offlineSyncLoading.value = false;
    sourcesLoading.value = false;
  }
}

async function toggleOfflineSync(): Promise<void> {
  const next = !offlineSyncEnabled.value;
  offlineSyncBusy.value = true;
  offlineSyncError.value = '';
  try {
    const res = await sourcesApi.adminSetOfflineSync({ enabled: next });
    offlineSyncEnabled.value = res.enabled;
    offlineMode.value = res.offlineMode;
    runtime.setOffline(res.offlineMode);
    toast.show(
      res.enabled
        ? '已开启离线同步调度，定时计划恢复执行'
        : '已暂停自动定时同步，已有服务器副本继续保留可用',
      'ok',
    );
  } catch (error) {
    offlineSyncError.value = formatErrorMessage(error, '更新离线同步总开关失败，请重试');
  } finally {
    offlineSyncBusy.value = false;
  }
}

function sourceKindLabel(kind: IconSourceItem['kind']): string {
  switch (kind) {
    case 'iconify':
      return 'Iconify';
    case 'custom_url':
      return '在线 JSON';
    case 'local_json':
      return '本地 JSON';
    case 'local_zip':
      return '本地 SVG ZIP';
  }
}

function sourceScheduleValue(src: IconSourceItem): string {
  if (!src.syncScheduleEnabled || !src.syncCronExpr) {
    return 'off';
  }
  if (src.syncCronExpr === SYNC_SCHEDULE_CRON_EXPR.hourly) {
    return 'hourly';
  }
  if (src.syncCronExpr === SYNC_SCHEDULE_CRON_EXPR.weekly) {
    return 'weekly';
  }
  return 'daily';
}

function isSourceSyncing(src: IconSourceItem): boolean {
  return syncingSourceIds.value.has(src.id) || src.lastSyncStatus === 'syncing';
}

async function toggleSourceEnabled(src: IconSourceItem, nextEnabled: boolean): Promise<void> {
  if (updatingSourceIds.value.has(src.id)) {
    return;
  }
  updatingSourceIds.value = new Set([...updatingSourceIds.value, src.id]);
  try {
    const res = await sourcesApi.adminUpdateSource(src.id, { enabled: nextEnabled });
    adminSources.value = adminSources.value.map((s) => (s.id === src.id ? res.source : s));
    toast.show(
      res.source.enabled
        ? `已启用图库「${res.source.name}」`
        : `已停用图库「${res.source.name}」，成员端已隐藏，本地副本保留`,
    );
  } catch (error) {
    toast.show(formatErrorMessage(error, '更新图库启用状态失败'), 'danger');
  } finally {
    const next = new Set(updatingSourceIds.value);
    next.delete(src.id);
    updatingSourceIds.value = next;
  }
}

async function changeSourceSchedule(src: IconSourceItem, value: string): Promise<void> {
  if (src.kind !== 'iconify' || updatingSourceIds.value.has(src.id)) {
    return;
  }
  updatingSourceIds.value = new Set([...updatingSourceIds.value, src.id]);
  try {
    const payload =
      value === 'off'
        ? { enabled: false }
        : { enabled: true, frequency: value as SourceScheduleFrequency };
    const res = await sourcesApi.adminUpdateSchedule(src.id, payload);
    adminSources.value = adminSources.value.map((s) => (s.id === src.id ? res.source : s));
    toast.show(
      value === 'off'
        ? `已关闭「${src.name}」的自动同步计划，现有有效副本继续保留`
        : `已更新「${src.name}」的自动同步计划`,
      'ok',
    );
  } catch (error) {
    toast.show(formatErrorMessage(error, '更新定时同步计划失败'), 'danger');
  } finally {
    const next = new Set(updatingSourceIds.value);
    next.delete(src.id);
    updatingSourceIds.value = next;
  }
}

async function triggerSyncSource(src: IconSourceItem): Promise<void> {
  if (src.kind !== 'iconify' || isSourceSyncing(src) || !src.enabled) {
    return;
  }
  syncingSourceIds.value = new Set([...syncingSourceIds.value, src.id]);
  try {
    const res = await sourcesApi.adminSyncSource(src.id);
    adminSources.value = adminSources.value.map((s) => (s.id === src.id ? res.source : s));
    if (res.source.lastSyncStatus === 'syncing') {
      pollSourceSync(src.id);
      return;
    }
    const next = new Set(syncingSourceIds.value);
    next.delete(src.id);
    syncingSourceIds.value = next;
    if (res.success) {
      toast.show(
        `「${res.source.name}」已同步至第 ${res.source.activeSnapshotVer} 版（${res.source.iconCount.toLocaleString('zh-CN')} 枚）`,
        'ok',
      );
    } else {
      toast.show(
        res.source.localSynced && res.source.activeSnapshotVer > 0
          ? `「${res.source.name}」更新失败，已保留第 ${res.source.activeSnapshotVer} 版有效副本`
          : res.error || `「${res.source.name}」同步失败`,
        'warn',
      );
    }
  } catch (error) {
    const next = new Set(syncingSourceIds.value);
    next.delete(src.id);
    syncingSourceIds.value = next;
    toast.show(formatErrorMessage(error, '发起图库同步失败'), 'danger');
  }
}

function pollSourceSync(sourceId: string): void {
  const prev = pollTimers.get(sourceId);
  if (prev) {
    clearTimeout(prev);
  }
  const timer = setTimeout(async () => {
    pollTimers.delete(sourceId);
    try {
      const status = await sourcesApi.adminGetSyncStatus(sourceId);
      adminSources.value = adminSources.value.map((s) =>
        s.id === sourceId
          ? {
              ...s,
              localSynced: status.localSynced,
              activeSnapshotVer: status.activeSnapshotVer,
              iconCount: status.iconCount,
              lastSyncStatus: status.lastSyncStatus,
              lastSyncAt: status.lastSyncAt,
              lastSyncError: status.lastSyncError,
              syncScheduleEnabled: status.syncScheduleEnabled,
              syncCronExpr: status.syncCronExpr,
              nextSyncAt: status.nextSyncAt,
            }
          : s,
      );
      if (status.isSyncing || status.lastSyncStatus === 'syncing') {
        pollSourceSync(sourceId);
        return;
      }
      const next = new Set(syncingSourceIds.value);
      next.delete(sourceId);
      syncingSourceIds.value = next;
    } catch {
      const next = new Set(syncingSourceIds.value);
      next.delete(sourceId);
      syncingSourceIds.value = next;
    }
  }, 1200);
  pollTimers.set(sourceId, timer);
}

onMounted(() => {
  void loadUsers();
  if (activeTab.value === 'backup') {
    void loadAutoBackups();
  } else if (activeTab.value === 'offline-sync') {
    void loadOfflineSyncAll();
  }
});
</script>

<template>
  <div class="admin-page">
    <header class="admin-head">
      <h1>平台管理</h1>
      <span class="tag tag-accent">管理员专属</span>
    </header>

    <div class="admin-split">
      <!-- Left Vertical Navigation Rail (horizontal bar on <=960px) -->
      <aside class="admin-side" aria-label="平台管理分区">
        <button
          v-for="item in ADMIN_SECTIONS"
          :key="item.id"
          type="button"
          class="side-btn"
          :class="{ on: activeTab === item.id }"
          :aria-current="activeTab === item.id ? 'page' : undefined"
          :data-testid="item.id === 'ai' ? 'admin-tab-ai' : `admin-tab-${item.id}`"
          @click="selectTab(item.id)"
        >
          {{ item.label }}
        </button>
      </aside>

      <!-- Right Content Pane with Continuous 1px Left Border -->
      <section class="admin-pane">
        <p v-if="activeTab !== 'ai'" class="pane-desc field-hint">
          {{ currentSectionMeta.subtitle }}
        </p>

        <!-- ==================== TAB 1: MEMBERS ==================== -->
        <div v-if="activeTab === 'members'" class="pane-stack">
          <div class="members-toolbar">
            <div class="search-box members-search">
              <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
              <input
                v-model="memberQuery"
                type="search"
                class="input"
                aria-label="搜索成员"
                placeholder="搜索昵称或登录名"
                data-testid="admin-member-search"
              />
              <button
                v-if="memberQuery"
                type="button"
                class="search-box-clear"
                aria-label="清空搜索"
                @click="memberQuery = ''"
              >
                <AppIcon name="close" :size="12" />
              </button>
            </div>

            <div class="seg-filter" role="radiogroup" aria-label="按账号状态筛选">
              <button
                type="button"
                role="radio"
                class="seg-btn"
                :class="{ active: memberStatusFilter === 'all' }"
                :aria-checked="memberStatusFilter === 'all'"
                @click="memberStatusFilter = 'all'"
              >
                全部 <span class="mono">{{ memberCounts.all }}</span>
              </button>
              <button
                type="button"
                role="radio"
                class="seg-btn"
                :class="{ active: memberStatusFilter === 'active' }"
                :aria-checked="memberStatusFilter === 'active'"
                @click="memberStatusFilter = 'active'"
              >
                启用 <span class="mono">{{ memberCounts.active }}</span>
              </button>
              <button
                type="button"
                role="radio"
                class="seg-btn"
                :class="{ active: memberStatusFilter === 'disabled' }"
                :aria-checked="memberStatusFilter === 'disabled'"
                @click="memberStatusFilter = 'disabled'"
              >
                停用 <span class="mono">{{ memberCounts.disabled }}</span>
              </button>
            </div>

            <button
              type="button"
              class="btn btn-blue toolbar-cta"
              data-testid="admin-add-member-btn"
              @click="openCreate"
            >
              <AppIcon name="plus" :size="14" />
              <span>添加成员</span>
            </button>
          </div>

          <div class="field-hint" aria-live="polite">
            共 <span class="mono">{{ filteredUsers.length }}</span> 位成员
            <template v-if="filteredUsers.length !== users.length">
              （总计 <span class="mono">{{ users.length }}</span> 位）
            </template>
          </div>

          <div v-if="loadError" class="form-error" role="alert">{{ loadError }}</div>
          <div v-else-if="loading && users.length === 0" class="field-hint">
            正在加载成员列表…
          </div>
          <div v-else-if="filteredUsers.length === 0" class="card-box empty-box">
            <strong>没有匹配的成员</strong>
            <p class="field-hint">尝试调整搜索关键词或状态筛选条件。</p>
            <button
              v-if="memberQuery || memberStatusFilter !== 'all'"
              type="button"
              class="btn btn-sm"
              @click="memberQuery = ''; memberStatusFilter = 'all'"
            >
              清除筛选
            </button>
          </div>

          <template v-else>
            <!-- Desktop Table (>=861px) -->
            <div class="table-wrap adm-table">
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
                  <tr v-for="user in filteredUsers" :key="user.id">
                    <td>
                      <div class="member-cell">
                        <span
                          class="avatar avatar-sm"
                          :class="{ 'has-img': Boolean(memberAvatarUrl(user)) }"
                        >
                          <img
                            v-if="memberAvatarUrl(user)"
                            :src="memberAvatarUrl(user)!"
                            :alt="user.displayName || user.username"
                            @error="markAvatarFailed(user.id)"
                          />
                          <template v-else>{{ initial(user.displayName || user.username) }}</template>
                        </span>
                        <div class="member-info">
                          <div class="member-name-row">
                            <strong>{{ user.displayName || user.username }}</strong>
                            <span v-if="user.id === auth.user?.id" class="tag tag-accent">
                              我
                            </span>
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
                        <button type="button" class="btn btn-sm" @click="askReset(user)">
                          重置密码
                        </button>
                        <button
                          type="button"
                          class="btn btn-sm"
                          :class="user.isActive ? 'btn-danger' : ''"
                          :disabled="user.id === auth.user?.id"
                          :title="user.id === auth.user?.id ? '不能停用当前登录账号' : ''"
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

            <!-- Mobile Cards (<=860px) -->
            <div class="adm-cards" role="list">
              <div
                v-for="user in filteredUsers"
                :key="user.id"
                class="adm-card"
                role="listitem"
              >
                <div class="adm-card-head">
                  <div class="member-cell">
                    <span
                      class="avatar avatar-sm"
                      :class="{ 'has-img': Boolean(memberAvatarUrl(user)) }"
                    >
                      <img
                        v-if="memberAvatarUrl(user)"
                        :src="memberAvatarUrl(user)!"
                        :alt="user.displayName || user.username"
                        @error="markAvatarFailed(user.id)"
                      />
                      <template v-else>{{ initial(user.displayName || user.username) }}</template>
                    </span>
                    <div class="member-info">
                      <div class="member-name-row">
                        <strong>{{ user.displayName || user.username }}</strong>
                        <span v-if="user.id === auth.user?.id" class="tag tag-accent">我</span>
                      </div>
                      <span class="mono member-username">@{{ user.username }}</span>
                    </div>
                  </div>
                  <span class="tag" :class="user.isActive ? 'tag-mint' : 'tag-danger'">
                    {{ user.isActive ? '已启用' : '已停用' }}
                  </span>
                </div>
                <div class="adm-card-meta">
                  <span class="tag" :class="user.role === 'admin' ? 'tag-accent' : ''">
                    {{ roleLabel(user.role) }}
                  </span>
                  <span class="mono">创建于 {{ formatDate(user.createdAt) }}</span>
                </div>
                <div class="adm-card-acts">
                  <button type="button" class="btn btn-sm" @click="askReset(user)">
                    重置密码
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :class="user.isActive ? 'btn-danger' : ''"
                    :disabled="user.id === auth.user?.id"
                    @click="askToggle(user)"
                  >
                    {{ user.isActive ? '停用' : '启用' }}
                  </button>
                </div>
              </div>
            </div>
          </template>
        </div>

        <!-- ==================== TAB 2: BACKUP & RESTORE ==================== -->
        <div v-else-if="activeTab === 'backup'" class="pane-stack backup-stack">
          <AdminSiteBackupPanel />

          <div class="backup-block">
            <header class="backup-block-head">
              <div>
                <div class="backup-title-row">
                  <h3>单项目自动留存快照</h3>
                  <span class="tag">单项目级</span>
                </div>
                <p class="field-hint">
                  项目覆盖导入或回退前自动留存的单项目快照，还原只影响对应项目，不影响其他项目与整站账号。
                </p>
              </div>
              <div class="backup-filter-row">
                <RSelect
                  v-model="autoBackupProjectFilter"
                  :options="autoBackupProjectFilterOptions"
                  class="backup-filter-select"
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
                  <span>{{ autoBackupLoading ? '加载中…' : '刷新' }}</span>
                </button>
              </div>
            </header>

            <div v-if="autoBackupError" class="form-error" role="alert">
              {{ autoBackupError }}
            </div>
            <div v-else-if="autoBackupLoading && autoBackups.length === 0" class="field-hint">
              正在加载自动留存快照…
            </div>
            <div v-else-if="autoBackups.length === 0" class="card-box field-hint">
              暂无单项目自动留存快照。
            </div>
            <template v-else>
              <div class="table-wrap adm-table">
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
                        <div
                          v-if="entry.projectSlug"
                          class="mono"
                          style="font-size: 11px; color: var(--ink-3)"
                        >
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

              <div class="adm-cards" role="list">
                <div
                  v-for="entry in autoBackups"
                  :key="entry.id"
                  class="adm-card"
                  role="listitem"
                >
                  <div class="adm-card-head">
                    <strong>{{ entry.projectName || entry.projectSlug || '未知项目' }}</strong>
                    <span class="mono field-hint">{{ formatFileSize(entry.size) }}</span>
                  </div>
                  <div class="adm-card-meta">
                    <span>{{ autoBackupReasonLabel(entry.reason) }}</span>
                    <span class="mono">{{ formatDateTime(entry.createdAt) }}</span>
                  </div>
                  <div class="adm-card-acts">
                    <button type="button" class="btn btn-sm" @click="askRestore(entry)">
                      还原此项目
                    </button>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- ==================== TAB 3: OFFLINE SYNC & SOURCES ==================== -->
        <div v-else-if="activeTab === 'offline-sync'" class="pane-stack">
          <div class="card-box offline-card">
            <div class="offline-row">
              <div class="offline-copy">
                <h3>外部图标库离线同步总开关</h3>
                <p class="field-hint">
                  {{
                    offlineSyncEnabled
                      ? '已开启：按各图库定时计划或手动拉取外部图标库到本地服务器副本；断网离线时成员可直接检索有效副本。'
                      : '已关闭自动调度：所有定时计划暂停执行，已同步的有效服务器副本完整保留并可继续使用。'
                  }}
                </p>
              </div>
              <div class="offline-switch-wrap">
                <span class="tag" :class="offlineSyncEnabled ? 'tag-mint' : 'tag-warn'">
                  {{ offlineSyncEnabled ? '已开启' : '调度暂停' }}
                </span>
                <RSwitch
                  :model-value="offlineSyncEnabled"
                  :disabled="offlineSyncLoading || offlineSyncBusy"
                  aria-label="外部图标库离线同步总开关"
                  @update:model-value="toggleOfflineSync"
                />
              </div>
            </div>

            <div class="offline-stats-row">
              <span>
                已具备本地副本
                <strong class="mono">{{ syncedSourceCount }}/{{ adminSources.length }}</strong>
                个图库
              </span>
              <span>
                本地副本图标
                <strong class="mono">{{ localReplicaIconCount.toLocaleString('zh-CN') }}</strong>
                枚
              </span>
              <span v-if="offlineMode" class="tag tag-warn">
                当前实例处于离线模式（禁止出站连接）
              </span>
              <button
                type="button"
                class="btn btn-xs"
                style="margin-left: auto"
                :disabled="sourcesLoading"
                @click="loadOfflineSyncAll"
              >
                <AppIcon name="refresh" :size="12" />
                <span>刷新</span>
              </button>
            </div>

            <div v-if="offlineSyncError" class="offline-error-bar">
              <div class="form-error" role="alert">{{ offlineSyncError }}</div>
              <button
                type="button"
                class="btn btn-sm"
                :disabled="offlineSyncBusy || offlineSyncLoading"
                @click="loadOfflineSyncAll"
              >
                重试
              </button>
            </div>
          </div>

          <section class="pane-stack" aria-label="图库来源列表">
            <div class="sources-sec-head">
              <h3>图库来源 <span class="mono field-hint">{{ adminSources.length }}</span></h3>
              <span class="field-hint">停用来源对成员隐藏且不可检索，已有服务器副本保留</span>
            </div>

            <div v-if="sourcesLoading && adminSources.length === 0" class="field-hint">
              正在加载图库来源…
            </div>
            <div v-else-if="adminSources.length === 0" class="card-box empty-box">
              <strong>暂无已注册的图库来源</strong>
              <p class="field-hint">在项目工作台的「外部图库」或「自定义图库」中启用或导入后会在此处统一管理。</p>
            </div>
            <template v-else>
              <!-- Desktop Table (>=861px) -->
              <div class="table-wrap adm-table">
                <table class="member-table">
                  <thead>
                    <tr>
                      <th>图库</th>
                      <th>许可</th>
                      <th style="text-align: right">图标数</th>
                      <th>同步状态</th>
                      <th>定时计划</th>
                      <th>启用</th>
                      <th style="text-align: right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="src in adminSources"
                      :key="src.id"
                      :class="{ 'row-muted': !src.enabled }"
                    >
                      <td>
                        <div class="src-name-cell">
                          <strong>{{ src.name }}</strong>
                          <small class="mono">{{ sourceKindLabel(src.kind) }} · {{ src.code }}</small>
                        </div>
                      </td>
                      <td>{{ src.license || '—' }}</td>
                      <td class="mono" style="text-align: right">
                        {{ src.iconCount > 0 ? src.iconCount.toLocaleString('zh-CN') : '—' }}
                      </td>
                      <td>
                        <div class="src-status-cell">
                          <span
                            class="tag"
                            :class="
                              isSourceSyncing(src)
                                ? 'tag-accent'
                                : src.lastSyncStatus === 'failed'
                                  ? 'tag-danger'
                                  : src.localSynced || src.kind === 'local_json' || src.kind === 'local_zip'
                                    ? 'tag-mint'
                                    : ''
                            "
                          >
                            {{ formatSourceReplicaStatus(src, isSourceSyncing(src), offlineMode) }}
                          </span>
                          <div
                            v-if="src.lastSyncStatus === 'failed' && src.lastSyncError"
                            class="src-fail-reason"
                          >
                            <span>{{ src.lastSyncError }}</span>
                            <button
                              v-if="src.kind === 'iconify' && src.enabled && !offlineMode"
                              type="button"
                              class="link-retry"
                              :disabled="isSourceSyncing(src)"
                              @click="triggerSyncSource(src)"
                            >
                              重试
                            </button>
                          </div>
                        </div>
                      </td>
                      <td>
                        <template v-if="src.kind === 'iconify'">
                          <div class="sched-cell">
                            <RSelect
                              size="sm"
                              :model-value="sourceScheduleValue(src)"
                              :options="SCHEDULE_OPTIONS"
                              :disabled="
                                !src.enabled ||
                                !src.localSynced ||
                                updatingSourceIds.has(src.id)
                              "
                              :aria-label="`${src.name} 定时同步计划`"
                              class="sched-select"
                              @update:model-value="changeSourceSchedule(src, String($event))"
                            />
                            <span
                              v-if="!offlineSyncEnabled && src.syncScheduleEnabled"
                              class="tag tag-warn"
                            >
                              已暂停
                            </span>
                          </div>
                        </template>
                        <span v-else class="field-hint">—</span>
                      </td>
                      <td>
                        <RSwitch
                          :model-value="src.enabled"
                          :disabled="updatingSourceIds.has(src.id)"
                          :aria-label="`启用 ${src.name}`"
                          @update:model-value="toggleSourceEnabled(src, $event)"
                        />
                      </td>
                      <td style="text-align: right">
                        <button
                          v-if="src.kind === 'iconify'"
                          type="button"
                          class="btn btn-sm"
                          :disabled="!src.enabled || offlineMode || isSourceSyncing(src)"
                          :title="
                            !src.enabled
                              ? '启用图库后可同步'
                              : offlineMode
                                ? '离线模式下无法联网同步'
                                : '立即同步服务器副本'
                          "
                          @click="triggerSyncSource(src)"
                        >
                          <AppIcon name="refresh" :size="13" />
                          <span>{{ isSourceSyncing(src) ? '同步中…' : '立即同步' }}</span>
                        </button>
                        <span v-else class="field-hint">已托管</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <!-- Mobile Cards (<=860px) -->
              <div class="adm-cards" role="list">
                <div
                  v-for="src in adminSources"
                  :key="src.id"
                  class="adm-card"
                  role="listitem"
                >
                  <div class="adm-card-head">
                    <div class="src-name-cell">
                      <strong>{{ src.name }}</strong>
                      <small class="mono">{{ sourceKindLabel(src.kind) }}</small>
                    </div>
                    <RSwitch
                      :model-value="src.enabled"
                      :disabled="updatingSourceIds.has(src.id)"
                      :aria-label="`启用 ${src.name}`"
                      @update:model-value="toggleSourceEnabled(src, $event)"
                    />
                  </div>
                  <div class="adm-card-meta">
                    <span>许可：{{ src.license || '—' }} · {{ src.iconCount.toLocaleString('zh-CN') }} 枚</span>
                    <span>
                      {{ formatSourceReplicaStatus(src, isSourceSyncing(src), offlineMode) }}
                    </span>
                    <span v-if="src.lastSyncStatus === 'failed' && src.lastSyncError" class="src-fail-reason">
                      {{ src.lastSyncError }}
                    </span>
                  </div>
                  <div v-if="src.kind === 'iconify'" class="adm-card-acts">
                    <button
                      type="button"
                      class="btn btn-sm"
                      :disabled="!src.enabled || offlineMode || isSourceSyncing(src)"
                      @click="triggerSyncSource(src)"
                    >
                      {{ isSourceSyncing(src) ? '同步中…' : '立即同步' }}
                    </button>
                    <RSelect
                      size="sm"
                      :model-value="sourceScheduleValue(src)"
                      :options="SCHEDULE_OPTIONS"
                      :disabled="!src.enabled || !src.localSynced || updatingSourceIds.has(src.id)"
                      :aria-label="`${src.name} 定时同步计划`"
                      class="sched-select"
                      @update:model-value="changeSourceSchedule(src, String($event))"
                    />
                  </div>
                </div>
              </div>
            </template>
          </section>
        </div>

        <!-- ==================== TAB 4: AI SERVICE ==================== -->
        <AdminPlatformPanel v-else-if="activeTab === 'platform'" />
        <AdminAiConfigPanel v-else-if="activeTab === 'ai'" />

        <!-- ==================== TAB 5: LOGIN LOGS ==================== -->
        <AdminLoginLogsPanel v-else-if="activeTab === 'login-logs'" />
      </section>
    </div>

    <!-- Create Member Modal (exact order: 登录名 -> 显示昵称 -> 角色 -> 初始密码) -->
    <RModal :open="createOpen" title="添加成员" size="sm" @close="createOpen = false">
      <form id="admin-create-member-form" class="modal-form" novalidate @submit.prevent="submitCreate">
        <div v-if="createSubmitError" class="form-error" role="alert">{{ createSubmitError }}</div>

        <RInput
          v-model="createForm.username"
          label="登录名"
          placeholder="例如：lin.chen"
          hint="2–32 位字母、数字、点、下划线或连字符，创建后不可修改"
          :error="createErrors.username"
          mono
          required
          @update:model-value="createErrors.username = ''"
        />

        <RInput
          v-model="createForm.displayName"
          label="显示昵称"
          placeholder="例如：林晨"
          :error="createErrors.displayName"
          required
          @update:model-value="createErrors.displayName = ''"
        />

        <div class="field">
          <label class="field-label">角色</label>
          <RSelect v-model="createForm.role" :options="roleOptions" aria-label="成员角色" />
          <span class="field-hint">
            {{
              createForm.role === 'admin'
                ? '管理员可管理成员账号、备份恢复、离线同步与 AI 服务'
                : '普通成员可浏览与使用图标、编辑项目草稿并发布版本'
            }}
          </span>
        </div>

        <div class="field">
          <label class="field-label" for="admin-initial-password">初始密码</label>
          <div class="pw-gen-row">
            <input
              id="admin-initial-password"
              :value="createForm.password"
              type="text"
              class="input mono is-readonly"
              readonly
              data-testid="admin-initial-password"
            />
            <button
              type="button"
              class="btn btn-icon"
              aria-label="重新生成初始密码"
              title="重新生成初始密码"
              data-testid="admin-regen-password-btn"
              @click="regenerateInitialPassword"
            >
              <AppIcon name="refresh" :size="15" />
            </button>
            <button
              type="button"
              class="btn"
              data-testid="admin-copy-password-btn"
              @click="copyInitialPassword"
            >
              <AppIcon name="copy" :size="14" />
              <span>复制</span>
            </button>
          </div>
          <span v-if="createErrors.password" class="field-error" role="alert">
            {{ createErrors.password }}
          </span>
          <span class="field-hint">
            系统自动生成。请通过安全渠道告知对方，并提醒其首次登录后在个人中心修改。
          </span>
        </div>
      </form>

      <template #footer>
        <RButton type="button" :disabled="createBusy" @click="createOpen = false">取消</RButton>
        <RButton
          type="submit"
          form="admin-create-member-form"
          variant="primary"
          :disabled="createBusy"
        >
          {{ createBusy ? '创建中…' : '创建账号' }}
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
          {{ confirmBusy ? '执行中…' : confirmCopy?.button }}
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
          请将以下一次性初始密码安全发送给 <strong>{{ resultPassword.displayName }}</strong>（@{{
            resultPassword.username
          }}），关闭窗口后无法再次查看。
        </p>
        <div class="code mono" style="font-size: 16px; text-align: center; user-select: all">
          {{ resultPassword.password }}
        </div>
      </div>
      <template #footer>
        <RButton @click="copyPassword">复制密码</RButton>
        <RButton variant="primary" @click="resultPassword = null">我已记下</RButton>
      </template>
    </RModal>

    <!-- Project Auto-Backup Restore Modal -->
    <RModal
      :open="Boolean(restoreTarget)"
      title="确认还原单项目快照"
      size="sm"
      @close="closeRestore"
    >
      <div class="modal-form">
        <div v-if="restoreError" class="form-error" role="alert">{{ restoreError }}</div>
        <p class="field-hint">
          确认将项目「{{ restoreTarget?.projectName || restoreTarget?.projectSlug }}」还原到此自动快照？还原前系统会自动留存当前状态备份。
        </p>
      </div>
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
.admin-page {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.admin-head {
  flex-shrink: 0;
  padding: 16px var(--edge);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 10px;
}

.admin-head h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.admin-split {
  flex: 1;
  display: grid;
  grid-template-columns: 216px minmax(0, 1fr);
  min-height: 0;
}

.admin-side {
  padding: 18px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.side-btn {
  width: 100%;
  min-height: var(--ctrl-h);
  padding: 0 14px;
  display: flex;
  align-items: center;
  text-align: left;
  font-size: 13.5px;
  color: var(--ink-2);
}

.side-btn:hover {
  background: var(--soft);
  color: var(--ink);
}

.side-btn.on {
  background: var(--soft);
  color: var(--accent);
  font-weight: 600;
}

/* 右栏绘制连续 1px 左边线 */
.admin-pane {
  border-left: 1px solid var(--line);
  padding: 24px clamp(18px, 3vw, 40px) 64px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.pane-desc {
  margin: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.pane-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.members-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.members-search {
  width: 260px;
  max-width: 100%;
}

.toolbar-cta {
  margin-left: auto;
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
  padding: 12px 14px;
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
  border-bottom: 0;
}

.row-muted {
  color: var(--ink-3);
}

.member-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.member-cell .avatar.has-img {
  border-color: transparent;
  background: var(--soft);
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

.adm-cards {
  display: none;
}

.empty-box {
  padding: 36px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}

.backup-stack {
  gap: 28px;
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

.backup-title-row h3,
.sources-sec-head h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.backup-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.backup-filter-select {
  width: 184px;
  flex-shrink: 0;
}

.offline-card {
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
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 700;
}

.offline-switch-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.offline-stats-row {
  padding-top: 10px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--ink-2);
}

.offline-error-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sources-sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.src-name-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.src-name-cell small {
  font-size: 11px;
  color: var(--ink-3);
}

.src-status-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.src-fail-reason {
  font-size: 11.5px;
  color: var(--danger);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.link-retry {
  color: var(--accent);
  font-weight: 600;
  text-decoration: underline;
}

.sched-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sched-select {
  width: 104px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pw-gen-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pw-gen-row .input {
  flex: 1;
  min-width: 0;
}

.is-readonly {
  background: var(--bg-subtle);
}

@media (max-width: 960px) {
  .admin-split {
    grid-template-columns: 1fr;
  }

  .admin-side {
    flex-direction: row;
    overflow-x: auto;
    padding: 0 var(--edge);
    border-bottom: 1px solid var(--line);
    gap: 0;
  }

  .side-btn {
    flex: 1 0 auto;
    width: auto;
    justify-content: center;
    padding: 0 12px;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
  }

  .side-btn.on {
    background: transparent;
    border-bottom-color: var(--accent);
  }

  .admin-pane {
    border-left: 0;
    padding: 20px var(--edge) 64px;
  }
}

@media (max-width: 860px) {
  .adm-table {
    display: none;
  }

  .adm-cards {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .adm-card {
    border: 1px solid var(--line);
    background: var(--bg);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .adm-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .adm-card-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .adm-card-acts {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }

  .members-search {
    flex: 1 1 100%;
    width: 100%;
  }

  .toolbar-cta {
    margin-left: 0;
  }
}
</style>
