<script setup lang="ts">
import { RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from 'reka-ui';

export interface RadioOption {
  value: string;
  label: string;
  disabled?: boolean;
}

withDefaults(
  defineProps<{
    modelValue: string;
    options: RadioOption[];
    disabled?: boolean;
    ariaLabel?: string;
    orientation?: 'horizontal' | 'vertical';
  }>(),
  {
    disabled: false,
    ariaLabel: undefined,
    orientation: 'horizontal',
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();
</script>

<template>
  <RadioGroupRoot
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :orientation="orientation"
    class="r-radio-group"
    :class="`is-${orientation}`"
    @update:model-value="emit('update:modelValue', $event === null ? '' : String($event))"
  >
    <label
      v-for="opt in options"
      :key="opt.value"
      class="r-radio-label"
      :class="{ disabled: disabled || opt.disabled }"
    >
      <RadioGroupItem
        :value="opt.value"
        :disabled="opt.disabled"
        class="r-radio-item"
      >
        <RadioGroupIndicator class="r-radio-indicator" />
      </RadioGroupItem>
      <span>{{ opt.label }}</span>
    </label>
  </RadioGroupRoot>
</template>

<style scoped>
.r-radio-group {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}

.r-radio-group.is-vertical {
  flex-direction: column;
  gap: 8px;
}

.r-radio-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  font-size: 12.5px;
  color: var(--ink);
}

.r-radio-label.disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.r-radio-item {
  width: 16px;
  height: 16px;
  border: 1.5px solid var(--line-strong);
  border-radius: 0;
  background: var(--bg);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: border-color 0.12s var(--ease);
}

.r-radio-item:hover:not([data-disabled]) {
  border-color: var(--accent);
}

.r-radio-item[data-state='checked'] {
  border-color: var(--accent);
}

.r-radio-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.r-radio-indicator {
  width: 8px;
  height: 8px;
  border-radius: 0;
  background: var(--accent);
  display: block;
}
</style>
