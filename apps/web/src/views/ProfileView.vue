<script setup lang="ts">
import { changePasswordSchema, updateProfileSchema, type AuthUser } from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { ApiError, apiPatch, apiPost, apiRequest } from '../api/client';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import RTag from '../components/base/RTag.vue';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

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
  () => displayName.value.trim() !== (auth.user?.displayName ?? '') && displayName.value.trim().length > 0,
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
    toast.show(error instanceof ApiError ? error.message : '头像上传失败，请稍后重试', 'danger');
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
    nicknameError.value = error instanceof ApiError ? error.message : '保存失败，请稍后重试';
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
    } else if (error instanceof ApiError) {
      passwordError.value = error.message;
    } else {
      passwordError.value = '密码修改失败，请稍后重试';
    }
  } finally {
    passwordBusy.value = false;
  }
}
</script>

<template>
  <div class="page-pad profile-page">
    <div class="page-head">
      <div>
        <div class="page-kicker">ACCOUNT PROFILE · R02</div>
        <h2 class="page-title">个人资料与密码</h2>
      </div>
      <RTag :variant="auth.user?.role === 'admin' ? 'blue' : 'default'">
        {{ auth.user?.role === 'admin' ? '管理员' : '普通成员' }}
      </RTag>
    </div>

    <section class="card-box profile-section">
      <div class="avatar-row">
        <div class="avatar">
          <img v-if="avatarUrl" :src="avatarUrl" :alt="auth.user?.displayName ?? '头像'" />
          <span v-else>{{ avatarInitial }}</span>
        </div>
        <div class="avatar-info">
          <strong class="profile-name">{{ auth.user?.displayName }}</strong>
          <span class="mono mast-index">@{{ auth.user?.username }}</span>
        </div>
        <div class="avatar-action">
          <input
            ref="avatarInput"
            class="visually-hidden"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            @change="onAvatarSelected"
          />
          <RButton size="sm" :disabled="avatarBusy" @click="pickAvatar">
            {{ avatarBusy ? 'UPLOADING...' : '更换头像' }}
          </RButton>
          <span class="field-hint">PNG / JPEG / WebP，不超过 2 MB</span>
        </div>
      </div>

      <div class="section-sep"></div>

      <div class="grid-2">
        <RInput
          :model-value="auth.user?.username ?? ''"
          label="登录名（固定不可改）"
          mono
          disabled
        />
        <RInput
          v-model="displayName"
          label="显示昵称"
          placeholder="输入显示昵称"
          :error="nicknameError"
          autocomplete="nickname"
        />
      </div>
      <div class="section-actions">
        <RButton :disabled="!nicknameChanged || nicknameBusy" @click="saveNickname">
          {{ nicknameBusy ? 'SAVING...' : '保存昵称' }}
        </RButton>
      </div>

      <div class="section-sep"></div>

      <div>
        <h3 class="section-title">修改密码</h3>
        <p class="field-hint">修改成功后新密码立即生效，旧密码与所有其他会话同时失效。</p>
      </div>
      <div class="grid-2">
        <RInput
          v-model="currentPassword"
          label="当前密码"
          type="password"
          placeholder="输入当前密码"
          autocomplete="current-password"
          :error="currentPasswordError"
        />
        <RInput
          v-model="newPassword"
          label="新密码"
          type="password"
          placeholder="至少 6 位"
          autocomplete="new-password"
          :error="newPasswordError"
        />
      </div>
      <div v-if="passwordError" class="form-error" role="alert">{{ passwordError }}</div>
      <div class="section-actions">
        <RButton variant="primary" :disabled="passwordBusy" @click="savePassword">
          {{ passwordBusy ? 'UPDATING...' : '保存密码修改' }}
        </RButton>
      </div>
    </section>
  </div>
</template>

<style scoped>
.profile-page {
  max-width: 720px;
}

.profile-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.avatar-row {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.avatar-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 120px;
}

.profile-name {
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.avatar-action {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.section-sep {
  height: 1px;
  background: var(--line);
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 4px;
}

.section-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
