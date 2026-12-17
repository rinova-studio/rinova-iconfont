<script setup lang="ts">
import {
  adminCreateUserSchema,
  type AdminUser,
  type UserRole,
} from '@rinova/shared';
import { computed, onMounted, reactive, ref } from 'vue';
import { ApiError, apiGet, apiPatch, apiPost } from '../api/client';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import RTag from '../components/base/RTag.vue';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

type AdminTab = 'sources' | 'members' | 'backup';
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
const toast = useToastStore();

const activeTab = ref<AdminTab>('members');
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
</script>

<template>
  <div class="page-pad">
    <div class="page-head">
      <div>
        <div class="page-kicker">ADMINISTRATION · R02</div>
        <h2 class="page-title">平台管理</h2>
      </div>
    </div>

    <div class="subtabs" role="tablist">
      <button
        class="subtab"
        :class="{ active: activeTab === 'sources' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'sources'"
        @click="activeTab = 'sources'"
      >
        图标源与离线同步
      </button>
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
        @click="activeTab = 'backup'"
      >
        整站备份与恢复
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
      <div v-else-if="loading && users.length === 0" class="empty-box mono">LOADING MEMBERS...</div>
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

    <div v-else class="card-box placeholder-tab">
      <div class="mono mast-index">
        {{ activeTab === 'sources' ? 'ICON SOURCES · M4 / M5' : 'SITE BACKUP & RESTORE · M5' }}
      </div>
      <h3 class="placeholder-title">
        {{ activeTab === 'sources' ? '图标源与离线同步' : '整站备份与恢复' }}
      </h3>
      <p class="field-hint">
        {{
          activeTab === 'sources'
            ? '图标源管理、跨库搜索与 Iconify 离线同步将在 M4–M5 里程碑开放。'
            : '整站备份导出、恢复与自动备份回退将在 M5 里程碑开放。'
        }}
      </p>
    </div>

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
          <select id="new-user-role" v-model="createForm.role" class="select">
            <option value="member">普通成员</option>
            <option value="admin">管理员</option>
          </select>
        </div>
        <p class="field-hint">创建后系统将生成 12 位临时密码，仅显示一次，请交给成员本人。</p>
        <div v-if="createSubmitError" class="form-error" role="alert">{{ createSubmitError }}</div>
      </form>
      <template #footer>
        <RButton :disabled="createBusy" @click="createOpen = false">取消</RButton>
        <RButton variant="primary" :disabled="createBusy" @click="submitCreate">
          {{ createBusy ? 'CREATING...' : '创建账号' }}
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
          {{ confirmBusy ? 'PROCESSING...' : confirmCopy?.button }}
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

.placeholder-tab {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 24px;
}

.placeholder-title {
  font-size: 18px;
  font-weight: 600;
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
</style>
