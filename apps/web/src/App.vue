<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import RToast from './components/base/RToast.vue';
import AuthReconnect from './components/layout/AuthReconnect.vue';
import RouteSkeleton from './components/layout/RouteSkeleton.vue';
import { pendingRouteName } from './router';
import { useAuthStore } from './stores/auth';
import { useThemeStore } from './stores/theme';

const auth = useAuthStore();
const route = useRoute();
const theme = useThemeStore();
// 路由守卫确认过的页面与重连提示各自渲染，暂时断连不切换 RouterView。
const pageReady = computed(() => route.matched.length > 0 && (
  route.meta.publicAuth
    ? auth.bootstrapped
    : auth.user && (!route.meta.requiresAdmin || auth.isAdmin)
));

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function onGlobalThemeKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTypingElement(event.target)) {
    return;
  }
  if (event.shiftKey && (event.key === 'D' || event.key === 'd')) {
    event.preventDefault();
    theme.toggle();
    return;
  }
  if (event.shiftKey) {
    return;
  }
  if (event.key === '1') {
    theme.setPalette('slate');
  } else if (event.key === '2') {
    theme.setPalette('terracotta');
  } else if (event.key === '3') {
    theme.setPalette('sage');
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalThemeKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalThemeKeydown);
});
</script>

<template>
  <RouterView v-if="pageReady" />
  <RouteSkeleton v-else :name="pendingRouteName" :waiting="!auth.unavailable" />
  <AuthReconnect v-if="auth.unavailable" />
  <RToast />
</template>
