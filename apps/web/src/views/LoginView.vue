<script setup lang="ts">
import { validateLogin } from './login/validate';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import BrandLogo from '../components/base/BrandLogo.vue';
import { useWall } from './login/wall';
import { ICONS, artwork, HEAD } from './login/icons';
import { mask } from './login/layout';
import { exitLogin } from './login/exit';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import { clearSiteRestoreNotice, readSiteRestoreNotice } from '../utils/site-backup';

const auth = useAuthStore();
const toast = useToastStore();
const restoreNotice = ref('');

onMounted(() => {
  const notice = readSiteRestoreNotice();
  if (notice) {
    restoreNotice.value = notice;
    clearSiteRestoreNotice();
    toast.show(notice);
  }
});
const route = useRoute();
const router = useRouter();

const username = ref('');
const password = ref('');
const fieldErrors = ref<Record<string, string>>({});
const submitError = ref('');
const busy = ref(false);

const wall = ref<HTMLElement | null>(null);
const card = ref<HTMLFormElement | null>(null);
const button = ref<HTMLButtonElement | null>(null);
const user = ref<HTMLInputElement | null>(null);
const pw = ref<HTMLInputElement | null>(null);
const strip = ref<HTMLElement | null>(null);
const visible = ref(false);
const failed = ref(false);
const pressed = ref(false);
const success = ref(false);
const { grid, faces, reduced, reset, pulse, requestFlip } = useWall(wall, card, button, busy);
const glyphs = computed(() => mask(password.value));
const spacing = ref('');
let failureTimer: number, pressTimer: number;

onMounted(() => {
  const context = document.createElement('canvas').getContext('2d');
  if (context) {
    context.font = '16px Arial';
    spacing.value = 20 - context.measureText('•').width + 'px';
  }
  user.value?.focus({ preventScroll: true });
  if (reduced.matches) return;
  card.value!.animate(
    [
      { opacity: 0, transform: 'scale(1.12)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 420, delay: 380, easing: 'cubic-bezier(.2,1.15,.35,1)', fill: 'backwards' },
  );
  const easing = 'cubic-bezier(.16,1,.3,1)';
  card.value!.querySelectorAll('.in').forEach((el, i) =>
    el.animate(
      [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 320, delay: 540 + i * 45, easing, fill: 'backwards' },
    ),
  );
  card
    .value!.querySelectorAll('h1 b')
    .forEach((el, i) =>
      el.animate(
        { transform: ['translateY(108%)', 'none'] },
        { duration: 620, delay: 600 + i * 110, easing, fill: 'backwards' },
      ),
    );
});
onBeforeUnmount(() => {
  clearTimeout(failureTimer);
  clearTimeout(pressTimer);
});

function align() {
  if (strip.value && pw.value) strip.value.style.transform = `translateX(${-pw.value.scrollLeft}px)`;
}
watch(
  glyphs,
  (current, previous) => {
    align();
    const input = pw.value;
    if (
      !input ||
      visible.value ||
      reduced.matches ||
      current.length <= previous.length ||
      document.activeElement !== input ||
      input.selectionStart !== input.value.length
    )
      return;
    strip.value?.lastElementChild?.animate(
      [
        { transform: 'translateY(-6px) rotate(-40deg)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      240,
    );
  },
  { flush: 'post' },
);
async function toggle() {
  const input = pw.value!;
  const { selectionStart, selectionEnd, selectionDirection } = input;
  visible.value = !visible.value;
  await nextTick();
  input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? 'none');
  align();
}
function centerKeyboardFocus() {
  if (button.value?.matches(':focus-visible')) {
    button.value.style.removeProperty('--x');
    button.value.style.removeProperty('--y');
  }
}
function origin(e: PointerEvent) {
  const el = button.value!;
  const b = el.getBoundingClientRect();
  el.style.setProperty('--x', e.clientX - b.left + 'px');
  el.style.setProperty('--y', e.clientY - b.top + 'px');
}
function clear(field?: string) {
  if (field) delete fieldErrors.value[field];
  submitError.value = '';
  failed.value = false;
  clearTimeout(failureTimer);
}
async function submit() {
  if (busy.value) return;
  clear();
  pressed.value = true;
  clearTimeout(pressTimer);
  pressTimer = window.setTimeout(() => (pressed.value = false), 140);
  const { input, errors } = validateLogin(username.value, password.value);
  fieldErrors.value = errors;
  if (!input) {
    await nextTick();
    const first = fieldErrors.value.username ? user : pw;
    first.value?.focus();
    return;
  }
  visible.value = false;
  busy.value = true;
  await nextTick();
  align();
  try {
    const member = await auth.login(input);
    if (!card.value) return;
    success.value = true;
    reset();
    const redirect =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/';
    await nextTick();
    await exitLogin(wall.value!, card.value!, button.value!, grid.value, reduced, () =>
      router.push(redirect),
    );
    toast.show(`欢迎回来，${member.displayName}`);
  } catch (error) {
    if (!card.value) return;
    submitError.value =
      error instanceof ApiError
        ? error.code === 'ACCOUNT_DISABLED'
          ? '该账号已被管理员停用，无法查看项目或下载历史包'
          : error.message
        : '登录失败，请稍后重试';
    failed.value = true;
    failureTimer = window.setTimeout(() => (failed.value = false), 1600);
    busy.value = false;
    await nextTick();
    if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
      pw.value?.focus();
      pw.value?.select();
    } else button.value?.focus();
    if (!reduced.matches) {
      card.value?.animate({ translate: ['0', '-8px', '7px', '-4px', '2px', '0'] }, 320);
      pulse(true);
    }
  } finally {
    busy.value = false;
    success.value = false;
  }
}
</script>
<template>
  <div class="login-page">
    <div id="wall" ref="wall" aria-hidden="true">
      <div
        v-for="(tile, i) in grid.tiles"
        :key="i"
        class="tile"
        :class="{ lit: faces.has(i) }"
        :style="tile.style"
        @mousedown.prevent
        @click="requestFlip(i)"
      >
        <svg v-if="(faces.get(i) ?? -1) >= 0" viewBox="0 0 32 32" v-html="artwork[faces.get(i)!]" />
        <svg v-else class="i" viewBox="0 0 24 24"><path :d="ICONS[i % ICONS.length]" /></svg>
      </div>
    </div>
    <main id="stage">
      <form id="card" ref="card" novalidate :style="grid.card" @submit.prevent="submit">
        <header class="welcome in">
          <p class="brand"><BrandLogo /></p>
          <h1 lang="en" aria-label="Welcome back">
            <span aria-hidden="true"><b>Welcome</b></span> <span aria-hidden="true"><b>back</b></span>
          </h1>
        </header>
        <div v-if="restoreNotice" id="notice" class="site-restore-notice" role="status">
          {{ restoreNotice }}
        </div>
        <div class="in">
          <label for="user">账号</label>
          <div class="field">
            <input
              id="user"
              ref="user"
              v-model="username"
              name="username"
              autocomplete="username"
              placeholder="请输入账号"
              autocapitalize="off"
              spellcheck="false"
              :readonly="busy"
              aria-describedby="userError"
              :aria-invalid="!!fieldErrors.username"
              @input="clear('username')"
            />
          </div>
          <div id="userError" class="msg">{{ fieldErrors.username }}</div>
        </div>
        <div class="in">
          <label for="pw">密码</label>
          <div class="field pw">
            <input
              id="pw"
              ref="pw"
              v-model="password"
              name="password"
              :type="visible ? 'text' : 'password'"
              :class="{ masked: spacing && glyphs.length }"
              :style="{ '--spacing': spacing }"
              autocomplete="current-password"
              placeholder="请输入密码"
              :readonly="busy"
              aria-describedby="pwError"
              :aria-invalid="!!fieldErrors.password"
              @scroll="align"
              @input="clear('password')"
            />
            <div v-show="!visible && spacing" id="glyphs" aria-hidden="true">
              <div ref="strip">
                <svg v-for="(path, i) in glyphs" :key="i" viewBox="0 0 24 24"><path :d="path" /></svg>
              </div>
            </div>
            <button
              id="eye"
              type="button"
              :disabled="busy"
              :aria-pressed="visible"
              @mousedown.prevent
              @click="toggle"
            >
              {{ visible ? '隐藏' : '显示' }}
            </button>
          </div>
          <div id="pwError" class="msg">{{ fieldErrors.password }}</div>
        </div>
        <div v-if="submitError" id="formError" role="alert">{{ submitError }}</div>
        <button
          id="submit"
          ref="button"
          class="in"
          type="submit"
          :class="{ busy: busy && !success, success, failed, pressed }"
          :disabled="busy"
          @pointerenter="origin"
          @pointerleave="origin"
          @pointerdown="origin"
          @focus="centerKeyboardFocus"
        >
          <span class="label" aria-live="polite">{{
            success ? '登录成功' : busy ? '登录中' : '登录'
          }}</span>
          <span class="arrow" aria-hidden="true"
            ><i v-if="!failed && !success" /><svg class="i" viewBox="0 0 24 24">
              <path :d="success ? HEAD.ok : failed ? HEAD.retry : HEAD.go" /></svg
          ></span>
          <span class="rail" aria-hidden="true" />
        </button>
        <p class="note in">管理员创建账号，不支持注册或自助找回密码。</p>
      </form>
    </main>
  </div>
</template>
<style scoped src="./login/login.css"></style>
