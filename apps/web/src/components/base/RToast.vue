<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { useToastStore } from '../../stores/toast';
import { collectBottomToolbarObstacles, computeToastBottomOffset } from './toast-position';

const toast = useToastStore();
const stackRef = ref<HTMLElement | null>(null);
const dynamicBottom = ref<number | null>(null);

let rafId = 0;
let settleTimer = 0;
let mutationObserver: MutationObserver | null = null;
let tracking = false;

const stackStyle = computed(() => {
  if (dynamicBottom.value === null) {
    return undefined;
  }
  return {
    '--toast-bottom-override': `max(${dynamicBottom.value}px, calc(20px + env(safe-area-inset-bottom, 0px)))`,
  };
});

function measureBottomOffset(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const obstacles = collectBottomToolbarObstacles(document, viewportWidth);
  const toastHeight = stackRef.value?.offsetHeight ?? 48;
  dynamicBottom.value = computeToastBottomOffset({
    viewportWidth,
    viewportHeight,
    toastHeight,
    obstacles,
  });
}

function scheduleMeasure(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (rafId) {
    window.cancelAnimationFrame(rafId);
  }
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    measureBottomOffset();
  });
}

function startTracking(): void {
  if (tracking || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  tracking = true;
  window.addEventListener('resize', scheduleMeasure);
  window.addEventListener('scroll', scheduleMeasure, true);
  window.addEventListener('animationend', scheduleMeasure, true);
  window.visualViewport?.addEventListener('resize', scheduleMeasure);
  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver((mutations) => {
      if (mutations.some((m) => !stackRef.value?.contains(m.target))) {
        scheduleMeasure();
      }
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
  }
}

function stopTracking(): void {
  if (!tracking || typeof window === 'undefined') {
    return;
  }
  tracking = false;
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (settleTimer) {
    window.clearTimeout(settleTimer);
    settleTimer = 0;
  }
  window.removeEventListener('resize', scheduleMeasure);
  window.removeEventListener('scroll', scheduleMeasure, true);
  window.removeEventListener('animationend', scheduleMeasure, true);
  window.visualViewport?.removeEventListener('resize', scheduleMeasure);
  mutationObserver?.disconnect();
  mutationObserver = null;
  dynamicBottom.value = null;
}

watch(
  () => toast.items.length,
  async (len) => {
    if (len > 0) {
      startTracking();
      await nextTick();
      measureBottomOffset();
      if (typeof window !== 'undefined') {
        if (settleTimer) {
          window.clearTimeout(settleTimer);
        }
        settleTimer = window.setTimeout(() => {
          settleTimer = 0;
          if (toast.items.length > 0) {
            measureBottomOffset();
          }
        }, 350);
      }
    } else {
      stopTracking();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  stopTracking();
});
</script>

<template>
  <Teleport to="body">
    <div ref="stackRef" class="toast-stack" :style="stackStyle" aria-live="polite">
      <div
        v-for="item in toast.items"
        :key="item.id"
        class="toast"
        :class="{
          'toast-ok': item.tone === 'ok',
          'toast-warn': item.tone === 'warn',
          'toast-danger': item.tone === 'danger',
          'toast-ai': item.tone === 'ai',
        }"
        :role="item.tone === 'danger' ? 'alert' : 'status'"
      >
        <span class="toast-msg">{{ item.message }}</span>
        <button
          v-if="item.action"
          type="button"
          class="toast-action"
          @click="toast.triggerAction(item.id)"
        >
          {{ item.action.label }}
        </button>
        <button
          type="button"
          class="toast-close"
          aria-label="关闭通知"
          @click="toast.dismiss(item.id)"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </div>
    </div>
  </Teleport>
</template>
