<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useBasketStore } from '../../stores/basket';
import { useRuntimeStore } from '../../stores/runtime';
import { THEME_OPTIONS, useThemeStore } from '../../stores/theme';
import { useToastStore } from '../../stores/toast';
import AppIcon from '../base/AppIcon.vue';
import BrandLogo from '../base/BrandLogo.vue';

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
const userMenuRoot = ref<HTMLElement | null>(null);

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

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    appearanceOpen.value = false;
    userMenuOpen.value = false;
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

function toggleAppearance(): void {
  userMenuOpen.value = false;
  appearanceOpen.value = !appearanceOpen.value;
}

function toggleUserMenu(): void {
  appearanceOpen.value = false;
  userMenuOpen.value = !userMenuOpen.value;
}

function goProfile(): void {
  userMenuOpen.value = false;
  void router.push('/profile');
}

async function logout(): Promise<void> {
  userMenuOpen.value = false;
  try {
    await auth.logout();
  } catch {
    void 0;
  }
  toast.show('已退出登录');
  await router.push('/login');
}

onMounted(() => {
  window.addEventListener('pointerdown', closeMenusOnOutside);
  window.addEventListener('keydown', onGlobalKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', closeMenusOnOutside);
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
      >
        {{ item.label }}
      </RouterLink>
    </nav>

    <div class="mast-right">
      <button
        type="button"
        class="btn mast-basket-btn"
        :class="{ 'has-items': basket.count > 0 }"
        aria-label="打开图标篮"
        data-testid="basket-trigger"
        @click="basket.openDrawer()"
      >
        <AppIcon name="cart" :size="15" />
        <span class="mast-btn-text">图标篮</span>
        <span v-if="basket.count > 0" class="basket-badge mono">{{ basket.count }}</span>
      </button>

      <div ref="appearanceRoot" class="mast-dropdown">
        <button
          type="button"
          class="btn"
          aria-haspopup="menu"
          :aria-expanded="appearanceOpen"
          data-testid="appearance-trigger"
          @click="toggleAppearance"
        >
          <span
            class="appearance-swatch"
            :style="{ background: theme.currentThemeOption.swatch }"
          ></span>
          <AppIcon name="palette" :size="14" />
          <span class="mast-btn-text">外观</span>
        </button>

        <div
          v-if="appearanceOpen"
          class="popover popover-appearance"
          role="menu"
          aria-label="外观设置"
          data-testid="appearance-menu"
        >
          <div class="pop-head">色系</div>
          <button
            v-for="opt in THEME_OPTIONS"
            :key="opt.id"
            type="button"
            class="pop-item"
            :class="{ active: theme.palette === opt.id }"
            role="menuitemradio"
            :aria-checked="theme.palette === opt.id"
            @click="theme.setPalette(opt.id)"
          >
            <span class="pop-option-label">
              <span class="appearance-swatch" :style="{ background: opt.swatch }"></span>
              <span>{{ opt.code }} {{ opt.label }}</span>
            </span>
            <AppIcon v-if="theme.palette === opt.id" name="check" :size="13" />
          </button>

          <div class="pop-sep"></div>
          <div class="pop-head">明暗模式</div>
          <button
            type="button"
            class="pop-item"
            :class="{ active: !theme.invert }"
            role="menuitemradio"
            :aria-checked="!theme.invert"
            @click="theme.invert && theme.toggle()"
          >
            <span class="pop-option-label">
              <AppIcon name="sun" :size="13" />
              <span>浅色纯白</span>
            </span>
            <AppIcon v-if="!theme.invert" name="check" :size="13" />
          </button>
          <button
            type="button"
            class="pop-item"
            :class="{ active: theme.invert }"
            role="menuitemradio"
            :aria-checked="theme.invert"
            @click="!theme.invert && theme.toggle()"
          >
            <span class="pop-option-label">
              <AppIcon name="moon" :size="13" />
              <span>深色夜间</span>
            </span>
            <AppIcon v-if="theme.invert" name="check" :size="13" />
          </button>
        </div>
      </div>

      <div ref="userMenuRoot" class="mast-dropdown">
        <button
          class="btn"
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
          <span class="mast-user-name">{{ auth.user?.displayName ?? '成员' }}</span>
          <AppIcon name="chevron-down" :size="13" />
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
  width: 9px;
  height: 9px;
  display: inline-block;
  flex-shrink: 0;
}

.pop-option-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.mast-basket-btn.has-items {
  border-color: rgba(var(--accent-rgb), 0.45);
  color: var(--accent);
  background: var(--accent-soft);
}

.basket-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--accent);
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 700;
}

.mast-user-name {
  max-width: 112px;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 860px) {
  .mast-btn-text {
    display: none;
  }
}
</style>
