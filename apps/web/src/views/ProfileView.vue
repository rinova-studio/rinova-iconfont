<script setup lang="ts">
import {
  changePasswordSchema,
  createApiTokenSchema,
  updateProfileSchema,
  type ApiTokenItem,
  type AuthUser,
} from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { ApiError, apiPatch, apiPost, apiRequest } from '../api/client';
import { tokensApi } from '../api/tokens';
import AppIcon from '../components/base/AppIcon.vue';
import ManualCopyModal from '../components/base/ManualCopyModal.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RModal from '../components/base/RModal.vue';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import { writeClipboardText } from '../utils/clipboard';
import { formatErrorMessage } from '../utils/error-messages';
import { formatDateTime } from '../utils/format';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const auth = useAuthStore();
const toast = useToastStore();

const displayName = ref(auth.user?.displayName ?? '');
const nicknameError = ref('');
const nicknameBusy = ref(false);

watch(
  () => auth.user?.displayName,
  (value) => {
    if (value !== undefined) {
      displayName.value = value;
    }
  },
);

const nicknameChanged = computed(
  () =>
    displayName.value.trim() !== (auth.user?.displayName ?? '') &&
    displayName.value.trim().length > 0,
);

const avatarInput = ref<HTMLInputElement | null>(null);
const avatarBusy = ref(false);
const avatarVersion = ref(0);

const avatarUrl = computed(() => {
  if (!auth.user?.avatarPath) {
    return null;
  }
  const suffix = avatarVersion.value > 0 ? `?v=${avatarVersion.value}` : '';
  return `/api/${auth.user.avatarPath}${suffix}`;
});

const avatarInitial = computed(() => {
  const source = auth.user?.displayName || auth.user?.username || '?';
  return source.slice(0, 1).toUpperCase();
});

function pickAvatar(): void {
  avatarInput.value?.click();
}

async function onAvatarSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }
  if (!AVATAR_TYPES.includes(file.type)) {
    toast.show('头像仅支持 PNG、JPEG、WebP 格式', 'danger');
    return;
  }
  if (file.size > MAX_AVATAR_BYTES) {
    toast.show('头像文件不能超过 2 MB', 'danger');
    return;
  }
  avatarBusy.value = true;
  try {
    const form = new FormData();
    form.append('avatar', file);
    const response = await apiRequest<{ user: AuthUser }>('/api/profile/avatar', {
      method: 'POST',
      body: form,
    });
    auth.setUser(response.user);
    avatarVersion.value += 1;
    toast.show('头像已更新');
  } catch (error) {
    toast.show(formatErrorMessage(error, '头像上传失败，请稍后重试'), 'danger');
  } finally {
    avatarBusy.value = false;
  }
}

async function saveNickname(): Promise<void> {
  nicknameError.value = '';
  const parsed = updateProfileSchema.safeParse({ displayName: displayName.value });
  if (!parsed.success) {
    nicknameError.value = parsed.error.issues[0]?.message ?? '请检查显示昵称';
    return;
  }
  nicknameBusy.value = true;
  try {
    const response = await apiPatch<{ user: AuthUser }>('/api/profile', parsed.data);
    auth.setUser(response.user);
    toast.show('昵称已保存');
  } catch (error) {
    nicknameError.value = formatErrorMessage(error, '保存失败，请稍后重试');
  } finally {
    nicknameBusy.value = false;
  }
}

const currentPassword = ref('');
const newPassword = ref('');
const currentPasswordError = ref('');
const newPasswordError = ref('');
const passwordError = ref('');
const passwordBusy = ref(false);

async function savePassword(): Promise<void> {
  currentPasswordError.value = '';
  newPasswordError.value = '';
  passwordError.value = '';
  const parsed = changePasswordSchema.safeParse({
    currentPassword: currentPassword.value,
    newPassword: newPassword.value,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path[0] === 'currentPassword') {
        currentPasswordError.value = issue.message;
      } else if (issue.path[0] === 'newPassword') {
        newPasswordError.value = issue.message;
      }
    }
    return;
  }
  passwordBusy.value = true;
  try {
    const response = await apiPost<{ user: AuthUser }>('/api/profile/password', parsed.data);
    auth.setUser(response.user);
    currentPassword.value = '';
    newPassword.value = '';
    toast.show('密码已修改，旧密码与其他会话已失效');
  } catch (error) {
    if (error instanceof ApiError && error.code === 'INVALID_CURRENT_PASSWORD') {
      currentPasswordError.value = error.message;
    } else {
      passwordError.value = formatErrorMessage(error, '修改密码失败，请稍后重试');
    }
  } finally {
    passwordBusy.value = false;
  }
}

// MCP Read-Only Access Tokens (R38 / R40 / R43)
const tokens = ref<ApiTokenItem[]>([]);
const tokensLoading = ref(false);
const tokenName = ref('');
const tokenExpiresDays = ref<number | ''>(90);
const tokenBusy = ref(false);
const tokenError = ref('');
const createdPlainToken = ref<string | null>(null);
const revokingId = ref<string | null>(null);
const manualCopyText = ref('');
const manualCopyTitle = ref('');

const mcpEndpointUrl = computed(() => {
  if (typeof window === 'undefined') {
    return '/api/mcp';
  }
  return `${window.location.origin}/api/mcp`;
});

const mcpConfigSnippet = computed(
  () => `{
  "mcpServers": {
    "rinova-iconfont": {
      "url": "${mcpEndpointUrl.value}",
      "headers": {
        "Authorization": "Bearer ${createdPlainToken.value || '<你的只读访问令牌>'}"
      }
    }
  }
}`,
);

async function loadTokens(): Promise<void> {
  tokensLoading.value = true;
  try {
    const res = await tokensApi.list();
    tokens.value = res.tokens;
  } catch (error) {
    toast.show(formatErrorMessage(error, '加载访问令牌失败'), 'danger');
  } finally {
    tokensLoading.value = false;
  }
}

async function createToken(): Promise<void> {
  tokenError.value = '';
  const parsed = createApiTokenSchema.safeParse({
    name: tokenName.value.trim(),
    expiresInDays:
      tokenExpiresDays.value === '' || Number(tokenExpiresDays.value) <= 0
        ? undefined
        : Number(tokenExpiresDays.value),
  });
  if (!parsed.success) {
    tokenError.value = parsed.error.issues[0]?.message ?? '请填写有效的令牌名称';
    return;
  }
  tokenBusy.value = true;
  try {
    const res = await tokensApi.create(parsed.data);
    createdPlainToken.value = res.plainToken;
    tokenName.value = '';
    toast.show('已创建只读 MCP 访问令牌，请妥善保存');
    await loadTokens();
  } catch (error) {
    tokenError.value = formatErrorMessage(error, '创建访问令牌失败');
  } finally {
    tokenBusy.value = false;
  }
}

async function revokeToken(id: string): Promise<void> {
  revokingId.value = id;
  try {
    await tokensApi.revoke(id);
    toast.show('访问令牌已撤销，对应 MCP 客户端将立即失效');
    await loadTokens();
  } catch (error) {
    toast.show(formatErrorMessage(error, '撤销令牌失败'), 'danger');
  } finally {
    revokingId.value = null;
  }
}

async function copyString(title: string, value: string): Promise<void> {
  const ok = await writeClipboardText(value);
  if (ok) {
    toast.show(`已复制${title}`);
  } else {
    manualCopyTitle.value = title;
    manualCopyText.value = value;
  }
}

onMounted(() => {
  void loadTokens();
});
</script>

<template>
  <div class="profile-page">
    <div class="profile-bar">
      <div class="profile-bar-left">
        <strong class="profile-bar-title">个人中心</strong>
        <span class="field-hint">昵称、登录密码与只读 MCP 访问令牌</span>
      </div>
      <span class="tag">{{ auth.isAdmin ? '管理员' : '普通成员' }}</span>
    </div>

    <div class="profile-body">

    <div class="profile-grid">
      <!-- Basic Profile -->
      <section class="card-box profile-card">
        <h3>个人资料</h3>
        <div class="avatar-row">
          <div class="avatar">
            <img v-if="avatarUrl" :src="avatarUrl" alt="头像" />
            <span v-else>{{ avatarInitial }}</span>
          </div>
          <div class="avatar-meta">
            <strong>{{ auth.user?.displayName }}</strong>
            <span class="mono">@{{ auth.user?.username }} · {{ auth.isAdmin ? '管理员' : '普通成员' }}</span>
            <input
              ref="avatarInput"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              class="visually-hidden"
              @change="onAvatarSelected"
            />
            <button type="button" class="btn btn-sm" :disabled="avatarBusy" @click="pickAvatar">
              {{ avatarBusy ? '上传中...' : '更换头像' }}
            </button>
          </div>
        </div>

        <RInput
          v-model="displayName"
          label="显示昵称"
          :error="nicknameError"
          placeholder="输入显示昵称"
        />
        <div class="card-foot">
          <RButton
            variant="primary"
            :disabled="!nicknameChanged || nicknameBusy"
            @click="saveNickname"
          >
            {{ nicknameBusy ? '保存中...' : '保存昵称' }}
          </RButton>
        </div>
      </section>

      <!-- Password -->
      <section class="card-box profile-card">
        <h3>修改登录密码</h3>
        <div v-if="passwordError" class="form-error" role="alert">{{ passwordError }}</div>
        <RInput
          v-model="currentPassword"
          type="password"
          label="当前密码"
          :error="currentPasswordError"
        />
        <RInput
          v-model="newPassword"
          type="password"
          label="新密码（至少 8 位）"
          :error="newPasswordError"
        />
        <div class="card-foot">
          <RButton variant="primary" :disabled="passwordBusy" @click="savePassword">
            {{ passwordBusy ? '修改中...' : '更新密码' }}
          </RButton>
        </div>
      </section>
    </div>

    <!-- MCP Read-Only Access Tokens -->
    <section class="card-box mcp-section" data-testid="profile-mcp-tokens">
      <div class="mcp-head">
        <div>
          <h3>MCP 只读访问令牌</h3>
          <p class="field-hint">
            供 Claude Code / Cursor / Codex 等编程助手通过 MCP 协议（<code class="mono">POST /api/mcp</code>）只读检索团队已发布图标库并下载冻结版本 ZIP。令牌严格只读，无法读取或修改草稿；撤销或停用账号时立即失效。
          </p>
        </div>
        <span class="tag tag-mint">仅限只读 · 仅已发布版本</span>
      </div>

      <div v-if="tokenError" class="form-error" role="alert">{{ tokenError }}</div>

      <div class="token-create-row">
        <input
          v-model="tokenName"
          type="text"
          class="input"
          placeholder="令牌备注名（如：Claude Code 本机）"
        />
        <input
          v-model.number="tokenExpiresDays"
          type="number"
          min="1"
          max="365"
          class="input mono"
          style="width: 150px"
          placeholder="1–365 天"
          title="留空表示不过期，最长 365 天"
        />
        <button type="button" class="btn btn-blue" :disabled="tokenBusy || !tokenName.trim()" @click="createToken">
          <AppIcon name="key" :size="14" />
          <span>{{ tokenBusy ? '创建中...' : '生成只读令牌' }}</span>
        </button>
      </div>

      <div v-if="tokensLoading" class="field-hint">正在加载令牌列表...</div>
      <div v-else-if="tokens.length === 0" class="field-hint">
        尚未创建任何 MCP 访问令牌。
      </div>
      <div v-else class="table-wrap">
        <table class="token-table">
          <thead>
            <tr>
              <th>名称</th>
              <th>令牌前缀</th>
              <th>创建时间</th>
              <th>最近使用</th>
              <th>有效期至</th>
              <th style="text-align: right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="tok in tokens" :key="tok.id">
              <td><strong>{{ tok.name }}</strong></td>
              <td class="mono">{{ tok.tokenPrefix }}…</td>
              <td class="mono">{{ formatDateTime(tok.createdAt) }}</td>
              <td class="mono">{{ tok.lastUsedAt ? formatDateTime(tok.lastUsedAt) : '尚未使用' }}</td>
              <td class="mono">{{ tok.expiresAt ? formatDateTime(tok.expiresAt) : '长期有效' }}</td>
              <td style="text-align: right">
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  :disabled="revokingId === tok.id"
                  @click="revokeToken(tok.id)"
                >
                  {{ revokingId === tok.id ? '撤销中...' : '撤销' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="mcp-snippet-box">
        <div class="mcp-snippet-head">
          <span class="field-label">MCP 客户端配置示例</span>
          <button
            type="button"
            class="btn btn-sm"
            @click="copyString('MCP 配置片段', mcpConfigSnippet)"
          >
            <AppIcon name="copy" :size="13" />
            <span>复制配置</span>
          </button>
        </div>
        <pre class="code">{{ mcpConfigSnippet }}</pre>
      </div>
    </section>

    <!-- One-time Plain Token Modal -->
    <RModal
      :open="Boolean(createdPlainToken)"
      title="只读 MCP 访问令牌已生成"
      size="sm"
      @close="createdPlainToken = null"
    >
      <div class="profile-card">
        <p class="field-hint">
          此明文令牌仅显示这一次，关闭窗口后无法再次查看。请立即复制并填入您的 MCP 客户端配置：
        </p>
        <div class="code mono" style="word-break: break-all; white-space: pre-wrap">
          {{ createdPlainToken }}
        </div>
      </div>
      <template #footer>
        <RButton @click="createdPlainToken && copyString('访问令牌', createdPlainToken)">
          复制令牌
        </RButton>
        <RButton variant="primary" @click="createdPlainToken = null">我已保存</RButton>
      </template>
    </RModal>

    <ManualCopyModal
      :open="Boolean(manualCopyText)"
      :title="manualCopyTitle"
      :content="manualCopyText"
      @close="manualCopyText = ''"
    />
    </div>
  </div>
</template>

<style scoped>
.profile-page {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.profile-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0 var(--pad);
  min-height: 50px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.profile-bar-left {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}

.profile-bar-title {
  font-size: 15px;
  font-weight: 700;
}

.profile-body {
  padding: 24px var(--pad) 72px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.profile-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}

.profile-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.profile-card h3,
.mcp-section h3 {
  font-size: 16px;
  font-weight: 700;
}

.avatar-row {
  display: flex;
  align-items: center;
  gap: 14px;
}

.avatar-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.avatar-meta .mono {
  font-size: 11.5px;
  color: var(--ink-3);
}

.card-foot {
  margin-top: auto;
  display: flex;
  justify-content: flex-end;
}

.mcp-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.mcp-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.token-create-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.token-create-row > input:first-child {
  flex: 1;
  min-width: 220px;
}

.table-wrap {
  border: 1px solid var(--line);
  overflow-x: auto;
}

.token-table {
  width: 100%;
  border-collapse: collapse;
}

.token-table th,
.token-table td {
  padding: 10px 14px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-size: 12px;
}

.token-table th {
  background: var(--bg-subtle);
  color: var(--ink-2);
  font-size: 11.5px;
}

.token-table tr:last-child td {
  border-bottom: none;
}

.mcp-snippet-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 6px;
}

.mcp-snippet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

@media (max-width: 820px) {
  .profile-grid {
    grid-template-columns: 1fr;
  }
}
</style>
