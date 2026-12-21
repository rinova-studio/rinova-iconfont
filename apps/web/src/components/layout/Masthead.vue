<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useBasketStore } from '../../stores/basket';
import { useRuntimeStore } from '../../stores/runtime';
import { THEME_OPTIONS, useThemeStore } from '../../stores/theme';
import { useToastStore } from '../../stores/toast';
import { runWithGlobalUnsavedGuard } from '../../utils/unsaved-guard';
import AppIcon from '../base/AppIcon.vue';
import BrandLogo from '../base/BrandLogo.vue';
import { hasActiveModalLayer, hasActivePopperLayer } from '../base/escape-guard';

const auth = useAuthStore();
const basket = useBasketStore();
const runtime = useRuntimeStore();
const theme = useThemeStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();

const appearanceOpen = ref(false);
const userMenuOpen = ref(false);
const appearanceRoot = ref<HTMLElement | null>(null);
const appearanceBtn = ref<HTMLButtonElement | null>(null);
const appearanceMenuEl = ref<HTMLElement | null>(null);
const userMenuRoot = ref<HTMLElement | null>(null);
const userMenuBtn = ref<HTMLButtonElement | null>(null);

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

function openBasket(): void {
  appearanceOpen.value = false;
  userMenuOpen.value = false;
  runWithGlobalUnsavedGuard(() => {
    basket.openDrawer();
  });
}

function closeMenusOnOutside(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (appearanceOpen.value && appearanceRoot.value && !appearanceRoot.value.contains(target)) {
    appearanceOpen.value = false;
  }
  if (userMenuOpen.value && userMenuRoot.value && !userMenuRoot.value.contains(target)) {
    userMenuOpen.value = false;
  }
}

function closeMenusOnFocusOut(event: FocusEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (appearanceOpen.value && appearanceRoot.value && !appearanceRoot.value.contains(target)) {
    appearanceOpen.value = false;
  }
  if (userMenuOpen.value && userMenuRoot.value && !userMenuRoot.value.contains(target)) {
    userMenuOpen.value = false;
  }
}

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    if (
      event.defaultPrevented ||
      hasActivePopperLayer(document) ||
      hasActiveModalLayer(document) ||
      Boolean(document.querySelector('.drawer-mask'))
    ) {
      return;
    }
    if (appearanceOpen.value) {
      event.preventDefault();
      appearanceOpen.value = false;
      appearanceBtn.value?.focus();
      return;
    }
    if (userMenuOpen.value) {
      event.preventDefault();
      userMenuOpen.value = false;
      userMenuBtn.value?.focus();
      return;
    }
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey || isTypingElement(event.target)) {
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

async function toggleAppearance(): Promise<void> {
  userMenuOpen.value = false;
  appearanceOpen.value = !appearanceOpen.value;
  if (appearanceOpen.value) {
    await nextTick();
    const activeBtn = appearanceMenuEl.value?.querySelector<HTMLButtonElement>(
      'button[aria-pressed="true"]',
    );
    activeBtn?.focus();
  }
}

function toggleUserMenu(): void {
  appearanceOpen.value = false;
  userMenuOpen.value = !userMenuOpen.value;
}

function goProfile(): void {
  userMenuOpen.value = false;
  runWithGlobalUnsavedGuard(() => {
    void router.push('/profile');
  });
}

async function logout(): Promise<void> {
  userMenuOpen.value = false;
  try {
    await auth.logout();
  } catch {
    toast.show('暂时无法确认退出，请检查连接后重试', 'danger');
    return;
  }
  auth.logRedirect();
  toast.show('已退出登录');
  await router.push('/login');
}

onMounted(() => {
  window.addEventListener('pointerdown', closeMenusOnOutside);
  window.addEventListener('focusin', closeMenusOnFocusOut);
  window.addEventListener('keydown', onGlobalKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', closeMenusOnOutside);
  window.removeEventListener('focusin', closeMenusOnFocusOut);
  window.removeEventListener('keydown', onGlobalKeydown);
});
</script>

<template>
  <header class="masthead">
    <RouterLink class="mast-brand" to="/home">
      <BrandLogo :size="26" />
      <span class="mast-name">Rinova Iconfont</span>
    </RouterLink>

    <nav class="mast-nav" aria-label="主导航">
      <RouterLink
        v-for="item in navItems"
        :key="item.key"
        :to="item.to"
        :class="{ active: item.match(route.name) }"
        :aria-current="item.match(route.name) ? 'page' : undefined"
      >
        {{ item.label }}
      </RouterLink>
    </nav>

    <div class="mast-right">
      <button
        type="button"
        class="btn btn-flat mast-basket-btn"
        :class="{ 'has-items': basket.count > 0 }"
        :aria-label="`图标篮 ${basket.count}`"
        data-testid="basket-trigger"
        @click="openBasket"
      >
        <AppIcon name="cart" :size="19" />
        <span class="mast-btn-text">图标篮</span>
        <span class="basket-badge mono">{{ basket.count }}</span>
      </button>

      <div ref="appearanceRoot" class="mast-dropdown">
        <button
          ref="appearanceBtn"
          type="button"
          class="btn btn-flat"
          aria-controls="appearance-menu"
          aria-haspopup="true"
          :aria-expanded="appearanceOpen"
          data-testid="appearance-trigger"
          @click="toggleAppearance"
        >
          <AppIcon name="theme" :size="17" />
          <span class="mast-btn-text">外观</span>
        </button>

        <div
          v-if="appearanceOpen"
          id="appearance-menu"
          ref="appearanceMenuEl"
          class="popover popover-appearance"
          aria-label="外观设置"
          data-testid="appearance-menu"
        >
          <button
            v-for="opt in THEME_OPTIONS"
            :key="opt.id"
            type="button"
            class="pop-item"
            :class="{ active: theme.palette === opt.id }"
            :aria-pressed="theme.palette === opt.id"
            @click="theme.setPalette(opt.id)"
          >
            <span class="pop-option-label">
              <span class="appearance-swatch" :style="{ background: opt.swatch }"></span>
              <span>{{ opt.label }}</span>
            </span>
            <AppIcon v-if="theme.palette === opt.id" name="check" :size="14" />
          </button>

          <div class="pop-sep"></div>
          <button
            type="button"
            class="pop-item"
            :class="{ active: theme.invert }"
            :aria-pressed="theme.invert"
            @click="theme.toggle()"
          >
            <span class="pop-option-label">
              <AppIcon name="moon" :size="14" />
              <span>夜间模式</span>
            </span>
            <AppIcon v-if="theme.invert" name="check" :size="14" />
          </button>
        </div>
      </div>

      <div ref="userMenuRoot" class="mast-dropdown">
        <button
          ref="userMenuBtn"
          class="btn btn-flat"
          type="button"
          aria-haspopup="menu"
          :aria-expanded="userMenuOpen"
          @click="toggleUserMenu"
        >
          <span
            class="status-dot"
            :class="runtime.offlineMode ? 'offline' : 'online'"
            :title="runtime.offlineMode ? '内网离线模式' : '联网在线'"
          ></span>
          <AppIcon name="user" :size="16" />
          <span class="mast-user-name">{{ auth.user?.displayName ?? '成员' }} · {{ roleLabel }}</span>
        </button>

        <div v-if="userMenuOpen" class="popover" role="menu">
          <div class="pop-head">当前成员</div>
          <div class="pop-identity">
            <strong>{{ auth.user?.displayName }}</strong>
            <span class="mono mast-index">@{{ auth.user?.username }} · {{ roleLabel }}</span>
          </div>
          <button class="pop-item" type="button" role="menuitem" @click="goProfile">
            <span class="pop-option-label">
              <AppIcon name="user" :size="13" />
              <span>个人资料、密码与 MCP 令牌</span>
            </span>
          </button>
          <div class="pop-sep"></div>
          <button class="pop-item danger" type="button" role="menuitem" @click="logout">
            <span class="pop-option-label">
              <AppIcon name="logout" :size="13" />
              <span>退出登录</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.mast-dropdown {
  position: relative;
}

.appearance-swatch {
  width: 10px;
  height: 10px;
  display: inline-block;
  flex-shrink: 0;
}

.pop-option-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.popover-appearance {
  width: 220px;
  max-width: calc(100vw - 8px);
  max-height: calc(100dvh - 68px);
  overflow-y: auto;
}

.mast-basket-btn.has-items {
  color: var(--accent);
}

.basket-badge {
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-well);
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 700;
}

.mast-basket-btn.has-items .basket-badge {
  background: var(--accent);
  color: var(--bg);
}

.mast-user-name {
  max-width: 168px;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 860px) {
  .mast-btn-text {
    display: none;
  }
}
</style>
