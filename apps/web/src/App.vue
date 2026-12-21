<script setup lang="ts">
import { useRoute } from 'vue-router';
import RToast from './components/base/RToast.vue';
import AuthReconnect from './components/layout/AuthReconnect.vue';
import { useAuthStore } from './stores/auth';

const auth = useAuthStore();
const route = useRoute();
</script>

<template>
  <RouterView v-if="auth.bootstrapped && (!route.meta.requiresAuth || auth.user)" />
  <main v-if="!auth.bootstrapped" class="auth-pending">
    <AuthReconnect v-if="auth.unavailable" />
    <span v-else role="status">正在确认登录状态…</span>
  </main>
  <RToast />
</template>

<style scoped>
.auth-pending {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  background: var(--bg-subtle);
  color: var(--ink-2);
}
.auth-pending > span {
  animation: auth-wait 0s 450ms backwards;
}
@keyframes auth-wait {
  from { visibility: hidden; }
  to { visibility: visible; }
}
</style>
