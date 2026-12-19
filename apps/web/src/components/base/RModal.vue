<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { shouldCloseOverlayOnEscape } from './escape-guard';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    size?: 'sm' | 'lg';
  }>(),
  { size: 'lg' },
);

const emit = defineEmits<{ close: [] }>();

function onKeydown(event: KeyboardEvent): void {
  if (props.open && shouldCloseOverlayOnEscape(event, 'modal')) {
    emit('close');
  }
}

function bind(open: boolean): void {
  if (typeof document === 'undefined') {
    return;
  }
  if (open) {
    window.addEventListener('keydown', onKeydown, true);
  } else {
    window.removeEventListener('keydown', onKeydown, true);
  }
  document.body.classList.toggle('no-scroll', open);
}

watch(
  () => props.open,
  (open) => bind(open),
  { immediate: true },
);

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown, true);
  }
  if (typeof document !== 'undefined') {
    document.body.classList.remove('no-scroll');
  }
});
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-mask" @mousedown.self="emit('close')">
      <div
        class="modal"
        :class="size === 'sm' ? 'modal-sm' : ''"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <header class="modal-head">
          <h3>{{ title }}</h3>
          <button class="btn btn-sm" type="button" @click="emit('close')">关闭</button>
        </header>
        <div class="modal-body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="modal-foot">
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>
