<script setup lang="ts">
import { loginSchema } from '@rinova/shared';
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import AuthShell from '../components/layout/AuthShell.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import { clearSiteRestoreNotice, readSiteRestoreNotice } from '../utils/site-backup';

const auth = useAuthStore();
const toast = useToastStore();
const restoreNotice = ref('');

onMounted(() => {
  const notice = readSiteRestoreNotice();
  if (notice) {
    restoreNotice.value = notice;
    clearSiteRestoreNotice();
    toast.show(notice);
  }
});
const route = useRoute();
const router = useRouter();

const username = ref('');
const password = ref('');
const fieldErrors = ref<Record<string, string>>({});
const submitError = ref('');
const busy = ref(false);

function validate() {
  const result = loginSchema.safeParse({
    username: username.value,
    password: password.value,
  });
  if (result.success) {
    fieldErrors.value = {};
    return result.data;
  }
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  fieldErrors.value = errors;
  return null;
}

async function submit(): Promise<void> {
  submitError.value = '';
  const input = validate();
  if (!input) {
    return;
  }
  busy.value = true;
  try {
    const user = await auth.login(input);
    toast.show(`欢迎回来，${user.displayName}`);
    const redirect =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/';
    await router.push(redirect);
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'ACCOUNT_DISABLED') {
        submitError.value = '该账号已被管理员停用，无法查看项目或下载历史包';
      } else {
        submitError.value = error.message;
      }
    } else {
      submitError.value = '登录失败，请稍后重试';
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell mode="login">
    <div v-if="restoreNotice" class="site-restore-notice" role="status">
      {{ restoreNotice }}
    </div>
    <h2 class="auth-title">成员登录</h2>
    <p class="field-hint">账号由管理员统一创建，不支持公开注册或自助找回密码。</p>
    <form class="auth-form" novalidate @submit.prevent="submit">
      <RInput
        v-model="username"
        label="登录名"
        placeholder="输入登录名"
        mono
        autocomplete="username"
        autofocus
        :error="fieldErrors.username"
      />
      <RInput
        v-model="password"
        label="密码"
        type="password"
        password-toggle
        placeholder="输入密码"
        autocomplete="current-password"
        :error="fieldErrors.password"
      />
      <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>
      <RButton variant="primary" type="submit" block :disabled="busy">
        {{ busy ? '登录中…' : '登录工作台 →' }}
      </RButton>
    </form>
  </AuthShell>
</template>

<style scoped>
.auth-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.site-restore-notice {
  border: 1px solid var(--mint);
  border-left-width: 4px;
  background: var(--bg-3);
  padding: 9px 12px;
  margin-bottom: 14px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
}
</style>
