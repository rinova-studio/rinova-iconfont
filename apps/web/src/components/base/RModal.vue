<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { pushModalLayer, removeModalLayer } from './escape-guard';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    closable?: boolean;
    bodyScroll?: 'auto' | 'none';
  }>(),
  {
    size: 'lg',
    closable: true,
    bodyScroll: 'auto',
  },
);

const emit = defineEmits<{ close: [] }>();
const modalId = Symbol('r-modal');

function onMaskMousedown(): void {
  if (props.closable) {
    emit('close');
  }
}

function bind(open: boolean): void {
  if (open) {
    pushModalLayer({
      id: modalId,
      closable: () => props.closable,
      onClose: () => emit('close'),
    });
  } else {
    removeModalLayer(modalId);
  }
}

watch(
  () => props.open,
  (open) => bind(open),
  { immediate: true },
);

onBeforeUnmount(() => {
  removeModalLayer(modalId);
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
          'modal-md': size === 'md',
          'modal-xl': size === 'xl',
        }"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <header class="modal-head" :class="{ 'modal-head-has-subhead': Boolean($slots.subhead) }">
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
        <div v-if="$slots.subhead" class="modal-subhead">
          <slot name="subhead" />
        </div>
        <div class="modal-body" :class="{ 'modal-body-locked': bodyScroll === 'none' }">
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
.modal-head-has-subhead {
  border-bottom: 0;
  padding-bottom: 10px;
}

.modal-subhead {
  flex-shrink: 0;
  background: var(--bg);
}

.modal-close-btn {
  width: var(--ctrl-h);
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  padding: 0;
  flex-shrink: 0;
}

.modal-body-locked {
  overflow: hidden;
  min-height: 0;
  padding: 14px 18px;
  gap: 10px;
}

@media (max-width: 760px) {
  .modal-body-locked {
    padding: 10px 12px;
  }
}
</style>
