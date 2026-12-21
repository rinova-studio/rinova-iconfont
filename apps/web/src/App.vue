<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import RToast from './components/base/RToast.vue';
import AuthReconnect from './components/layout/AuthReconnect.vue';
import RouteSkeleton from './components/layout/RouteSkeleton.vue';
import { pendingRouteName } from './router';
import { useAuthStore } from './stores/auth';

const auth = useAuthStore();
const route = useRoute();
// 路由守卫确认过的页面与重连提示各自渲染，暂时断连不切换 RouterView。
const pageReady = computed(() => route.matched.length > 0 && (
  route.meta.publicAuth
    ? auth.bootstrapped
    : auth.user && (!route.meta.requiresAdmin || auth.isAdmin)
));
</script>

<template>
  <RouterView v-if="pageReady" />
  <RouteSkeleton v-else :name="pendingRouteName" :waiting="!auth.unavailable" />
  <AuthReconnect v-if="auth.unavailable" />
  <RToast />
</template>
