<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { retryBootstrap } from '../../router';
import { useAuthStore } from '../../stores/auth';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';

const auth = useAuthStore();
const dialog = ref<HTMLDialogElement>();
const reopen = ref<HTMLButtonElement>();
const collapsed = ref(false);
const reconnecting = ref(false);

function show() {
  collapsed.value = false;
  dialog.value?.showModal();
}

async function minimize() {
  collapsed.value = true;
  dialog.value?.close();
  await nextTick();
  reopen.value?.focus();
}

async function reconnect() {
  if (auth.bootstrapped || auth.checking || reconnecting.value) return;
  reconnecting.value = true;
  try {
    await retryBootstrap();
  } finally {
    reconnecting.value = false;
  }
}

onMounted(() => {
  show();
  window.addEventListener('online', reconnect);
});
onBeforeUnmount(() => {
  window.removeEventListener('online', reconnect);
  dialog.value?.close();
});
</script>

<template>
  <button v-if="collapsed" ref="reopen" class="btn" type="button" @click="show">
    <AppIcon name="refresh" />{{ reconnecting ? '正在重新连接…' : '查看连接提示' }}
  </button>
  <dialog
    ref="dialog"
    class="reconnect"
    aria-labelledby="reconnect-title"
    aria-describedby="reconnect-description"
    @cancel.prevent="minimize"
  >
    <div class="summary">
      <span class="symbol"><AppIcon name="shield" :size="18" /></span>
      <div>
        <h2 id="reconnect-title">暂时无法确认登录状态</h2>
        <p id="reconnect-description" role="status">
          {{ reconnecting ? '正在重新连接，请稍候…' : '请检查网络。连接成功后会继续打开当前页面。' }}
        </p>
      </div>
    </div>
    <div class="actions">
      <RButton size="sm" @click="minimize">收起</RButton>
      <RButton
        size="sm"
        variant="primary"
        autofocus
        :aria-disabled="reconnecting || auth.checking"
        @click="reconnect"
      >
        <AppIcon name="refresh" />{{ reconnecting ? '连接中…' : '重新连接' }}
      </RButton>
    </div>
  </dialog>
</template>

<style scoped>
.reconnect {
  margin: auto;
  width: min(384px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  overflow: auto;
  padding: 20px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  color: var(--ink);
  box-shadow: 0 12px 36px rgba(var(--shadow-rgb), 0.1);
}
.reconnect::backdrop { background: rgba(var(--shadow-rgb), 0.035); }
.summary { display: flex; align-items: flex-start; gap: 12px; }
.symbol {
  display: grid;
  place-items: center;
  flex: 0 0 32px;
  height: 32px;
  color: var(--accent);
  background: var(--accent-soft);
}
h2 { margin: 2px 0 6px; font-size: 16px; line-height: 1.5; }
p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--ink-2); min-height: 3.2em; }
.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; margin-top: 16px; gap: 8px; }
.actions [aria-disabled="true"] { opacity: 0.65; cursor: wait; }
</style>
