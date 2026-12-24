<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { consumeModalEscape } from './escape-guard';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    size?: 'xs' | 'sm' | 'lg' | 'xl';
    closable?: boolean;
  }>(),
  {
    size: 'lg',
    closable: true,
  },
);

const emit = defineEmits<{ close: [] }>();

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) {
    return;
  }
  if (!props.closable && event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (props.closable && consumeModalEscape(event)) {
    emit('close');
  }
}

function onMaskMousedown(): void {
  if (props.closable) {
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
    <div v-if="open" class="modal-mask" @mousedown.self="onMaskMousedown">
      <div
        class="modal"
        :class="{
          'modal-xs': size === 'xs',
          'modal-sm': size === 'sm',
          'modal-xl': size === 'xl',
        }"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <header class="modal-head">
          <h3>{{ title }}</h3>
          <button
            v-if="closable"
            class="btn btn-flat modal-close-btn"
            type="button"
            aria-label="关闭"
            @click="emit('close')"
          >
            <AppIcon name="close" :size="17" />
          </button>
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

<style scoped>
.modal-close-btn {
  width: 36px;
  height: 36px;
  min-height: 36px;
  padding: 0;
  flex-shrink: 0;
}

@media (max-width: 760px) {
  .modal-close-btn {
    width: 44px;
    height: 44px;
    min-height: 44px;
  }
}
</style>
