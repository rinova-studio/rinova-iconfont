<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    anchorEl: HTMLElement | null;
    width?: number;
    align?: 'left' | 'right';
    prefer?: 'bottom' | 'top';
    role?: 'dialog' | 'menu';
    ariaLabel?: string;
    autoFocusSelector?: string;
    closeOnOutside?: boolean;
  }>(),
  {
    width: 268,
    align: 'right',
    prefer: 'bottom',
    role: 'dialog',
    ariaLabel: '确认操作',
    autoFocusSelector: '[data-autofocus], button',
    closeOnOutside: true,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const panelEl = ref<HTMLElement | null>(null);
const posStyle = ref<Record<string, string>>({
  top: '0px',
  left: '0px',
  visibility: 'hidden',
});

function updatePosition(): void {
  const anchor = props.anchorEl;
  const panel = panelEl.value;
  if (!anchor || !panel) {
    return;
  }
  const rect = anchor.getBoundingClientRect();
  const pw = panel.offsetWidth || props.width;
  const ph = panel.offsetHeight || 120;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 6;
  const pad = 10;

  let left = props.align === 'right' ? rect.right - pw : rect.left;
  left = Math.max(pad, Math.min(vw - pw - pad, left));

  let top = props.prefer === 'top' ? rect.top - ph - gap : rect.bottom + gap;
  if (props.prefer === 'bottom' && top + ph > vh - pad && rect.top - ph - gap >= pad) {
    top = rect.top - ph - gap;
  } else if (props.prefer === 'top' && top < pad && rect.bottom + ph + gap <= vh - pad) {
    top = rect.bottom + gap;
  } else {
    top = Math.max(pad, Math.min(vh - ph - pad, top));
  }

  posStyle.value = {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    width: `${props.width}px`,
    visibility: 'visible',
  };
}

function handlePointerDown(event: PointerEvent): void {
  if (!props.open || !props.closeOnOutside) {
    return;
  }
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (panelEl.value?.contains(target)) {
    return;
  }
  if (props.anchorEl?.contains(target)) {
    return;
  }
  emit('close');
}

function handleFocusIn(event: FocusEvent): void {
  if (!props.open || !props.closeOnOutside) {
    return;
  }
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (panelEl.value?.contains(target) || props.anchorEl?.contains(target)) {
    return;
  }
  emit('close');
}

function handleExternalScroll(event: Event): void {
  if (!props.open) {
    return;
  }
  const target = event.target as Node | null;
  if (target && panelEl.value?.contains(target)) {
    return;
  }
  emit('close');
}

function handleKeydown(event: KeyboardEvent): void {
  if (!props.open) {
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
    props.anchorEl?.focus();
  }
}

watch(
  () => props.open,
  async (open, prev) => {
    if (open) {
      await nextTick();
      updatePosition();
      const focusTarget = panelEl.value?.querySelector<HTMLElement>(props.autoFocusSelector);
      focusTarget?.focus();
    } else if (prev) {
      if (document.activeElement && panelEl.value?.contains(document.activeElement)) {
        props.anchorEl?.focus();
      }
    }
  },
);

watch(
  () => props.anchorEl,
  () => {
    if (props.open) {
      void nextTick(updatePosition);
    }
  },
);

onMounted(() => {
  window.addEventListener('pointerdown', handlePointerDown, true);
  window.addEventListener('focusin', handleFocusIn, true);
  window.addEventListener('keydown', handleKeydown, true);
  window.addEventListener('resize', updatePosition);
  window.addEventListener('scroll', handleExternalScroll, true);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handlePointerDown, true);
  window.removeEventListener('focusin', handleFocusIn, true);
  window.removeEventListener('keydown', handleKeydown, true);
  window.removeEventListener('resize', updatePosition);
  window.removeEventListener('scroll', handleExternalScroll, true);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="panelEl"
      class="near-popover"
      :style="posStyle"
      :role="role"
      :aria-label="ariaLabel"
    >
      <slot />
    </div>
  </Teleport>
</template>

<style scoped>
.near-popover {
  position: fixed;
  z-index: 120;
  background: var(--bg);
  border: 1px solid var(--line-strong);
  box-shadow: 0 12px 30px rgba(var(--shadow-rgb), 0.14);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
