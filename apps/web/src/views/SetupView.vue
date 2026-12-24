<script setup lang="ts">
import { setupSchema } from '@rinova/shared';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import AuthShell from '../components/layout/AuthShell.vue';
import RButton from '../components/base/RButton.vue';
import RInput from '../components/base/RInput.vue';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

const auth = useAuthStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();

const username = ref('');
const displayName = ref('');
const password = ref('');
const fieldErrors = ref<Record<string, string>>({});
const submitError = ref('');
const busy = ref(false);

function validate() {
  const result = setupSchema.safeParse({
    username: username.value,
    displayName: displayName.value,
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
    const user = await auth.setup(input);
    toast.show('部署初始化完成，已以管理员身份进入工作区');
    const redirect =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/';
    await router.push(redirect);
    void user;
  } catch (error) {
    submitError.value = error instanceof ApiError ? error.message : '初始化失败，请稍后重试';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell mode="setup">
    <h2 class="auth-title">创建首个管理员</h2>
    <p class="field-hint">
      本平台不开放公开注册。完成初始化后，由管理员在后台创建团队成员账号。
    </p>
    <form class="auth-form" novalidate @submit.prevent="submit">
      <RInput
        v-model="username"
        label="登录名"
        placeholder="例如：admin"
        mono
        autocomplete="username"
        autofocus
        :error="fieldErrors.username"
      />
      <RInput
        v-model="displayName"
        label="显示昵称"
        placeholder="例如：Rina"
        autocomplete="nickname"
        :error="fieldErrors.displayName"
      />
      <RInput
        v-model="password"
        label="密码"
        type="password"
        password-toggle
        placeholder="至少 6 位"
        autocomplete="new-password"
        :error="fieldErrors.password"
      />
      <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>
      <RButton variant="primary" type="submit" block :disabled="busy">
        {{ busy ? '初始化中…' : '完成初始化并进入' }}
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
</style>
