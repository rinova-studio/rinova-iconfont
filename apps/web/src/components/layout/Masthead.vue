<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import { THEME_OPTIONS, useThemeStore } from '../../stores/theme';
import { useToastStore } from '../../stores/toast';
import BrandLogo from '../base/BrandLogo.vue';

const auth = useAuthStore();
const runtime = useRuntimeStore();
const theme = useThemeStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();

const menuOpen = ref(false);
const menuRoot = ref<HTMLElement | null>(null);

const navItems = computed(() => {
  const items: Array<{
    key: string;
    label: string;
    to: string;
    match: (name: unknown) => boolean;
  }> = [
    {
      key: 'home',
      label: '首页',
      to: '/home',
      match: (name: unknown) => name === 'home' || name === 'project-usage',
    },
    {
      key: 'projects',
      label: '项目管理',
      to: '/projects',
      match: (name: unknown) =>
        name === 'projects' ||
        name === 'workbench' ||
        name === 'workbench-draft' ||
        name === 'workbench-versions' ||
        name === 'workbench-settings',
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

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    menuOpen.value = false;
    return;
  }
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    isTypingElement(event.target)
  ) {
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
  window.addEventListener('keydown', onGlobalKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', closeMenuOnOutside);
  window.removeEventListener('keydown', onGlobalKeydown);
});
</script>

<template>
  <header class="masthead">
    <RouterLink class="mast-brand" to="/home">
      <BrandLogo :size="26" />
      <span class="mast-name">Rinova Iconfont</span>
      <span class="mast-palette-tag">{{ theme.currentThemeOption.code }} {{ theme.currentThemeOption.label }}</span>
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
      <div class="palette-switcher" role="group" aria-label="切换色系">
        <button
          v-for="opt in THEME_OPTIONS"
          :key="opt.id"
          type="button"
          class="palette-btn"
          :class="{ active: theme.palette === opt.id }"
          :title="`${opt.code} ${opt.label}`"
          @click="theme.setPalette(opt.id)"
        >
          <span class="palette-swatch" :style="{ background: opt.swatch }"></span>
          <span class="palette-label">{{ opt.code }} {{ opt.label }}</span>
        </button>
      </div>

      <button class="btn btn-sm" type="button" @click="theme.toggle()">
        {{ theme.invert ? '☀ 日间纯白' : '☾ 夜间模式' }}
      </button>

      <button
        class="btn btn-sm"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen"
      >
        <span
          class="status-dot"
          :class="runtime.offlineMode ? 'offline' : 'online'"
          :title="runtime.offlineMode ? '内网离线模式' : '联网在线'"
        ></span>
        <span>{{ auth.user?.displayName ?? '成员' }}</span>
        <span class="mono" style="font-size: 10px; color: var(--ink-3)">{{ roleLabel }} ▾</span>
      </button>

      <div v-if="menuOpen" class="popover" role="menu">
        <div class="pop-head">当前成员</div>
        <div class="pop-identity">
          <strong>{{ auth.user?.displayName }}</strong>
          <span class="mono mast-index">@{{ auth.user?.username }} · {{ roleLabel }}</span>
        </div>
        <button class="pop-item" type="button" role="menuitem" @click="goProfile">
          <span>个人资料与密码</span>
          <span class="mono" style="font-size: 10px; color: var(--ink-3)">→</span>
        </button>
        <div class="pop-sep"></div>
        <button class="pop-item danger" type="button" role="menuitem" @click="logout">
          <span>退出登录</span>
          <span class="mono" style="font-size: 10px">退出</span>
        </button>
      </div>
    </div>
  </header>
</template>
