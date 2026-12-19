<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';

withDefaults(
  defineProps<{
    modelValue: boolean;
    disabled?: boolean;
    id?: string;
    ariaLabel?: string;
  }>(),
  {
    disabled: false,
    id: undefined,
    ariaLabel: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  change: [value: boolean];
}>();

function onUpdate(value: boolean): void {
  emit('update:modelValue', value);
  emit('change', value);
}
</script>

<template>
  <SwitchRoot
    :id="id"
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    class="r-switch-root"
    @update:model-value="onUpdate"
  >
    <SwitchThumb class="r-switch-thumb" />
  </SwitchRoot>
</template>

<style scoped>
.r-switch-root {
  position: relative;
  width: 44px;
  height: 24px;
  padding: 2px;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--bg-well);
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  cursor: pointer;
  transition: background 0.18s var(--ease), border-color 0.18s var(--ease);
}

.r-switch-root[data-state='checked'] {
  background: var(--accent);
  border-color: var(--accent);
}

.r-switch-root:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.r-switch-root[data-disabled] {
  opacity: 0.4;
  cursor: not-allowed;
}

.r-switch-thumb {
  width: 18px;
  height: 18px;
  border-radius: 0;
  background: #ffffff;
  display: block;
  transform: translateX(0);
  transition: transform 0.18s var(--ease);
}

.r-switch-root[data-state='checked'] .r-switch-thumb {
  transform: translateX(20px);
}
</style>
