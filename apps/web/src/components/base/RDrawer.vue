<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
  }>(),
  {},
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
      <aside class="drawer" role="dialog" aria-modal="true" :aria-label="title">
        <header class="drawer-head">
          <h3>{{ title }}</h3>
          <button class="btn btn-sm" type="button" @click="emit('close')">ESC</button>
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
