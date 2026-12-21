<script setup lang="ts">
import { useRoute } from 'vue-router';
import RToast from './components/base/RToast.vue';
import RButton from './components/base/RButton.vue';
import BrandLogo from './components/base/BrandLogo.vue';
import { retryBootstrap } from './router';
import { useAuthStore } from './stores/auth';

const auth = useAuthStore();
const route = useRoute();
</script>

<template>
  <main v-if="!auth.bootstrapped" class="auth-pending" role="status" aria-live="polite">
    <BrandLogo :size="32" />
    <template v-if="auth.unavailable">
      <h1>暂时无法确认登录状态</h1>
      <p>请检查网络或稍后重试。连接恢复后将继续打开当前页面。</p>
      <RButton variant="primary" :disabled="auth.checking" @click="retryBootstrap">重新连接</RButton>
    </template>
    <p v-else>正在确认登录状态…</p>
  </main>
  <RouterView v-else-if="!route.meta.requiresAuth || auth.user" />
  <RToast />
</template>

<style scoped>
.auth-pending {
  min-height: 100dvh;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 16px;
  padding: var(--pad);
  text-align: center;
  background: var(--bg-vellum);
}
.auth-pending h1 { font-size: 22px; }
.auth-pending p { color: var(--ink-2); }
</style>
