<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useThemeStore } from '../../stores/theme';
import { useToastStore } from '../../stores/toast';

const auth = useAuthStore();
const theme = useThemeStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();

const menuOpen = ref(false);
const menuRoot = ref<HTMLElement | null>(null);

const versionsLink = computed(() => {
  const id = route.params.projectId;
  if (
    (route.name === 'project' || route.name === 'project-versions') &&
    typeof id === 'string' &&
    id
  ) {
    return `/projects/${id}/versions`;
  }
  return '/versions';
});

const navItems = computed(() => {
  const items: Array<{
    key: string;
    label: string;
    to: string;
    match: (name: unknown) => boolean;
  }> = [
    {
      key: 'specimen',
      label: '字形标本',
      to: '/',
      match: (name: unknown) => name === 'specimen' || name === 'project',
    },
    {
      key: 'projects',
      label: '项目索引',
      to: '/projects',
      match: (name: unknown) => name === 'projects',
    },
    { key: 'library', label: '图标库', to: '/library', match: (name: unknown) => name === 'library' },
    {
      key: 'versions',
      label: '版本交付',
      to: versionsLink.value,
      match: (name: unknown) => name === 'versions' || name === 'project-versions',
    },
  ];
  if (auth.isAdmin) {
    items.push({
      key: 'admin',
      label: '平台管理',
      to: '/admin',
      match: (name: unknown) => name === 'admin',
    });
  }
  return items;
});

const roleLabel = computed(() => (auth.user?.role === 'admin' ? '管理员' : '普通成员'));

function closeMenuOnOutside(event: PointerEvent): void {
  if (!menuOpen.value) {
    return;
  }
  const target = event.target as Node | null;
  if (target && menuRoot.value && !menuRoot.value.contains(target)) {
    menuOpen.value = false;
  }
}

function closeMenuOnEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    menuOpen.value = false;
  }
}

function goProfile(): void {
  menuOpen.value = false;
  void router.push('/profile');
}

async function logout(): Promise<void> {
  menuOpen.value = false;
  try {
    await auth.logout();
  } catch {
    void 0;
  }
  toast.show('已退出登录');
  await router.push('/login');
}

onMounted(() => {
  window.addEventListener('pointerdown', closeMenuOnOutside);
  window.addEventListener('keydown', closeMenuOnEscape);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', closeMenuOnOutside);
  window.removeEventListener('keydown', closeMenuOnEscape);
});
</script>

<template>
  <header class="masthead">
    <RouterLink class="mast-brand" to="/">
      <span class="mast-mark"></span>
      <span class="mast-name">Rinova Iconfont</span>
      <span class="mast-index">/ V1.0</span>
    </RouterLink>

    <nav class="mast-nav" aria-label="主导航">
      <RouterLink
        v-for="item in navItems"
        :key="item.key"
        :to="item.to"
        :class="{ active: item.match(route.name) }"
      >
        {{ item.label }}
      </RouterLink>
    </nav>

    <div ref="menuRoot" class="mast-right">
      <button class="btn" type="button" @click="theme.toggle()">
        {{ theme.invert ? 'LIGHT' : 'INVERT' }}
      </button>
      <button
        class="btn"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen"
      >
        {{ auth.user?.displayName ?? '成员' }}
      </button>

      <div v-if="menuOpen" class="popover" role="menu">
        <div class="pop-head">当前成员</div>
        <div class="pop-identity">
          <strong>{{ auth.user?.displayName }}</strong>
          <span class="mono mast-index">@{{ auth.user?.username }} · {{ roleLabel }}</span>
        </div>
        <button class="pop-item" type="button" role="menuitem" @click="goProfile">
          <span>个人资料与密码</span>
          <span class="mono">R02</span>
        </button>
        <div class="pop-sep"></div>
        <button class="pop-item danger" type="button" role="menuitem" @click="logout">
          <span>退出登录</span>
          <span class="mono">EXIT</span>
        </button>
      </div>
    </div>
  </header>
</template>
