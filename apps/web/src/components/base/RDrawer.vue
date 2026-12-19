<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    width?: string;
    closeLabel?: string;
  }>(),
  {
    width: '460px',
    closeLabel: '关闭',
  },
);

const emit = defineEmits<{ close: [] }>();

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open) {
    emit('close');
  }
}

watch(
  () => props.open,
  (open) => {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('no-scroll', open);
    }
    if (typeof window === 'undefined') {
      return;
    }
    if (open) {
      window.addEventListener('keydown', onKeydown);
    } else {
      window.removeEventListener('keydown', onKeydown);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown);
  }
  if (typeof document !== 'undefined') {
    document.body.classList.remove('no-scroll');
  }
});
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="drawer-mask" @mousedown.self="emit('close')">
      <aside
        class="drawer"
        :style="{ width: props.width }"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <header class="drawer-head">
          <div style="display: flex; align-items: center; gap: 10px; min-width: 0">
            <h3 style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ title }}</h3>
            <slot name="title-extra" />
          </div>
          <button class="btn btn-sm" type="button" @click="emit('close')">{{ closeLabel }}</button>
        </header>
        <div class="drawer-body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="drawer-foot">
          <slot name="footer" />
        </footer>
      </aside>
    </div>
  </Teleport>
</template>
