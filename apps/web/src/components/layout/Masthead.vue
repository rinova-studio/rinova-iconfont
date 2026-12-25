<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAboutStore } from '../../stores/about';
import { useAuthStore } from '../../stores/auth';
import { useBasketStore } from '../../stores/basket';
import { THEME_OPTIONS, useThemeStore } from '../../stores/theme';
import { runWithGlobalUnsavedGuard } from '../../utils/unsaved-guard';
import AppIcon, { type AppIconName } from '../base/AppIcon.vue';
import BrandLogo from '../base/BrandLogo.vue';
import { hasActiveModalLayer, hasActivePopperLayer } from '../base/escape-guard';

const about = useAboutStore();
const auth = useAuthStore();
const basket = useBasketStore();
const theme = useThemeStore();
const route = useRoute();
const router = useRouter();

const appearanceOpen = ref(false);
const mobileNavOpen = ref(false);
const appearanceRoot = ref<HTMLElement | null>(null);
const appearanceBtn = ref<HTMLButtonElement | null>(null);
const appearanceMenuEl = ref<HTMLElement | null>(null);
const mobileNavRoot = ref<HTMLElement | null>(null);
const mobileNavBtn = ref<HTMLButtonElement | null>(null);

const navItems = computed(() => {
  const items: Array<{
    key: string;
    label: string;
    icon: AppIconName;
    to: string;
    match: (name: unknown) => boolean;
  }> = [
    {
      key: 'home',
      label: '图标广场',
      icon: 'tiles',
      to: '/home',
      match: (name: unknown) => name === 'home' || name === 'project-usage',
    },
    {
      key: 'projects',
      label: '项目管理',
      icon: 'folder',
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
      icon: 'settings',
      to: '/admin',
      match: (name: unknown) => name === 'admin',
    });
  }
  return items;
});

const avatarUrl = computed(() => auth.avatarUrl);

const avatarInitial = computed(() => {
  const name = auth.user?.displayName?.trim() || auth.user?.username || '成员';
  return Array.from(name)[0] ?? '员';
});

const isProfileActive = computed(() => route.name === 'profile');

function openBasket(): void {
  appearanceOpen.value = false;
  mobileNavOpen.value = false;
  basket.openDrawer();
}

function closeMenusOnOutside(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (appearanceOpen.value && appearanceRoot.value && !appearanceRoot.value.contains(target)) {
    appearanceOpen.value = false;
  }
  if (mobileNavOpen.value && mobileNavRoot.value && !mobileNavRoot.value.contains(target)) {
    mobileNavOpen.value = false;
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
  if (mobileNavOpen.value && mobileNavRoot.value && !mobileNavRoot.value.contains(target)) {
    mobileNavOpen.value = false;
  }
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return;
  }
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
  if (mobileNavOpen.value) {
    event.preventDefault();
    mobileNavOpen.value = false;
    mobileNavBtn.value?.focus();
  }
}

async function toggleAppearance(): Promise<void> {
  mobileNavOpen.value = false;
  appearanceOpen.value = !appearanceOpen.value;
  if (appearanceOpen.value) {
    await nextTick();
    const activeBtn = appearanceMenuEl.value?.querySelector<HTMLButtonElement>(
      'button[aria-pressed="true"]',
    );
    activeBtn?.focus({ preventScroll: true });
  }
}

function closeAppearance(): void {
  appearanceOpen.value = false;
  appearanceBtn.value?.focus({ preventScroll: true });
}

function toggleMobileNav(): void {
  appearanceOpen.value = false;
  mobileNavOpen.value = !mobileNavOpen.value;
}

function navigateTo(to: string): void {
  appearanceOpen.value = false;
  mobileNavOpen.value = false;
  runWithGlobalUnsavedGuard(() => {
    void router.push(to);
  });
}

function goProfile(): void {
  navigateTo('/profile');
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
    <RouterLink class="mast-brand" to="/home" aria-label="Rinova Iconfont">
      <BrandLogo variant="wordmark" />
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
        <AppIcon name="basket" :size="18" />
        <span class="mast-btn-text">图标篮</span>
        <span class="basket-badge mono">{{ basket.count }}</span>
      </button>

      <div ref="appearanceRoot" class="mast-dropdown">
        <button
          ref="appearanceBtn"
          type="button"
          class="btn btn-flat mast-icon-btn"
          aria-label="外观"
          title="外观"
          aria-controls="appearance-menu"
          aria-haspopup="dialog"
          :aria-expanded="appearanceOpen"
          data-testid="appearance-trigger"
          @click="toggleAppearance"
        >
          <AppIcon name="half" :size="18" />
        </button>

        <div
          v-if="appearanceOpen"
          id="appearance-menu"
          ref="appearanceMenuEl"
          class="popover popover-appearance"
          role="dialog"
          aria-label="外观"
          data-testid="appearance-menu"
        >
          <div class="pop-compact-head">
            <strong>外观</strong>
            <button
              type="button"
              class="pop-close-btn"
              aria-label="关闭"
              @click="closeAppearance"
            >
              <AppIcon name="close" :size="15" />
            </button>
          </div>

          <button
            v-for="(opt, idx) in THEME_OPTIONS"
            :key="opt.id"
            type="button"
            class="pop-item appearance-item"
            :class="{ active: theme.palette === opt.id }"
            :aria-pressed="theme.palette === opt.id"
            @click="theme.setPalette(opt.id)"
          >
            <span class="pop-option-label">
              <span class="appearance-swatch" :style="{ background: opt.swatch }"></span>
              <span>{{ opt.label }}</span>
            </span>
            <span class="pop-option-right">
              <AppIcon v-if="theme.palette === opt.id" name="check" :size="15" />
              <kbd class="appearance-kbd mono">{{ idx + 1 }}</kbd>
            </span>
          </button>

          <div class="pop-sep"></div>
          <button
            type="button"
            class="pop-item appearance-item appearance-switch"
            role="switch"
            :aria-checked="theme.invert"
            :class="{ active: theme.invert }"
            @click="theme.toggle()"
          >
            <span class="pop-option-label">
              <AppIcon name="moon" :size="15" />
              <span>夜间模式</span>
            </span>
            <span class="switch-track" :class="{ on: theme.invert }" aria-hidden="true">
              <span class="switch-thumb"></span>
            </span>
          </button>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-flat mast-account"
        :class="{ active: isProfileActive }"
        :aria-label="about.hasUnreadUpdate ? '个人中心（有新版本更新）' : '个人中心'"
        data-testid="account-trigger"
        @click="goProfile"
      >
        <span class="mast-avatar-wrap">
          <span class="avatar avatar-sm" :class="{ 'has-img': Boolean(avatarUrl) }">
            <img v-if="avatarUrl" :src="avatarUrl" alt="" />
            <template v-else>{{ avatarInitial }}</template>
          </span>
          <span
            v-if="about.hasUnreadUpdate"
            class="mast-avatar-dot"
            aria-hidden="true"
            data-testid="avatar-update-dot"
          />
        </span>
        <span class="mast-user-name">{{ auth.user?.displayName ?? '成员' }}</span>
      </button>

      <div ref="mobileNavRoot" class="mast-dropdown mast-mobile-only">
        <button
          ref="mobileNavBtn"
          type="button"
          class="btn btn-flat mast-icon-btn"
          aria-label="站点导航"
          aria-haspopup="dialog"
          :aria-expanded="mobileNavOpen"
          data-testid="mobile-nav-trigger"
          @click="toggleMobileNav"
        >
          <AppIcon name="menu" :size="19" />
        </button>

        <div
          v-if="mobileNavOpen"
          class="popover popover-mobile-nav"
          role="dialog"
          aria-label="站点导航"
          data-testid="mobile-nav-menu"
        >
          <div class="pop-compact-head">
            <strong>站点导航</strong>
            <button
              type="button"
              class="pop-close-btn"
              aria-label="关闭"
              @click="mobileNavOpen = false; mobileNavBtn?.focus({ preventScroll: true })"
            >
              <AppIcon name="close" :size="15" />
            </button>
          </div>
          <button
            v-for="item in navItems"
            :key="item.key"
            type="button"
            class="pop-item mobile-nav-item"
            :class="{ active: item.match(route.name) }"
            @click="navigateTo(item.to)"
          >
            <span class="pop-option-label">
              <AppIcon :name="item.icon" :size="16" />
              <span>{{ item.label }}</span>
            </span>
          </button>
          <button
            type="button"
            class="pop-item mobile-nav-item"
            :class="{ active: isProfileActive }"
            @click="goProfile"
          >
            <span class="pop-option-label">
              <AppIcon name="user" :size="16" />
              <span>个人中心</span>
              <span
                v-if="about.hasUnreadUpdate"
                class="mobile-nav-update-dot"
                aria-hidden="true"
                data-testid="mobile-nav-update-dot"
              />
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

.mast-icon-btn {
  width: var(--ctrl-h);
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  padding: 0;
}

.mast-icon-btn[aria-expanded='true'] {
  background: var(--soft);
  color: var(--accent);
}

.pop-compact-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 3px 4px 6px 10px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 4px;
  font-size: 13.5px;
}

.pop-close-btn {
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
}

.pop-close-btn:hover {
  background: var(--soft);
  color: var(--accent);
}

.appearance-swatch {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.pop-option-label {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.pop-option-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.appearance-kbd {
  padding: 0 6px;
  border: 1px solid var(--line);
  background: var(--well);
  color: var(--ink-2);
  font-size: 11px;
}

.popover-appearance {
  width: min(248px, calc(100vw - 16px));
  max-height: calc(100dvh - 74px);
  overflow-y: auto;
  box-shadow: var(--lift);
  border-color: var(--line);
  animation: panel-in 150ms var(--ease);
}

.popover-mobile-nav {
  width: min(228px, calc(100vw - 16px));
  box-shadow: var(--lift);
  border-color: var(--line);
  animation: panel-in 150ms var(--ease);
}

.appearance-item,
.mobile-nav-item {
  min-height: 40px;
  padding: 0 10px;
  font-size: 13px;
}

.switch-track {
  width: 34px;
  height: 20px;
  padding: 3px;
  border-radius: 12px;
  background: var(--ink-3);
  display: inline-flex;
  align-items: center;
  transition: background-color 160ms var(--ease);
}

.switch-track.on {
  background: var(--accent);
}

.switch-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--bg);
  transition: transform 160ms var(--ease);
}

.switch-track.on .switch-thumb {
  transform: translateX(14px);
}

.mast-basket-btn {
  padding: 0 12px;
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
}

.mast-basket-btn.has-items {
  color: var(--accent);
}

.basket-badge {
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--soft);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.mast-account {
  position: relative;
  border: 0;
  border-left: 1px solid var(--line);
  margin-left: 4px;
  padding: 0 13px;
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  max-width: 176px;
  gap: 8px;
}

.mast-account:hover:not(:disabled) {
  border-left-color: var(--line);
  background: var(--soft);
  color: var(--accent);
}

.mast-account.active {
  background: var(--soft);
  color: var(--accent);
}

.mast-account .avatar.has-img {
  border-color: transparent;
  background: var(--soft);
}

.mast-avatar-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.mast-avatar-dot {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--danger);
  box-shadow: 0 0 0 2px var(--bg);
  pointer-events: none;
}

.mobile-nav-update-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
  display: inline-block;
  flex-shrink: 0;
}

.mast-user-name {
  max-width: 112px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.mast-mobile-only {
  display: none;
}

@keyframes panel-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (max-width: 960px) {
  .mast-btn-text,
  .mast-user-name {
    display: none;
  }

  .mast-nav a {
    padding: 0 12px;
  }
}

@media (max-width: 760px) {
  .mast-brand {
    margin-right: 0;
  }

  .mast-nav {
    display: none;
  }

  .mast-mobile-only {
    display: block;
  }

  .mast-icon-btn,
  .mast-basket-btn,
  .mast-account {
    min-height: var(--ctrl-h);
    height: var(--ctrl-h);
  }

  .mast-icon-btn {
    width: var(--ctrl-h);
  }

  .mast-basket-btn {
    padding: 0 6px;
  }

  .mast-account {
    border-left: 0;
    margin-left: 0;
    padding: 0 5px;
  }

  .appearance-item,
  .mobile-nav-item {
    min-height: 44px;
  }

  .appearance-kbd {
    display: none;
  }
}

@media (max-width: 380px) {
  .basket-badge {
    display: none;
  }
}
</style>
