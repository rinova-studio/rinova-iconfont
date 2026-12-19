<script setup lang="ts">
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui';

const props = withDefaults(
  defineProps<{
    modelValue?: boolean | 'indeterminate';
    checked?: boolean | 'indeterminate';
    disabled?: boolean;
    invalid?: boolean;
    id?: string;
    ariaLabel?: string;
  }>(),
  {
    modelValue: undefined,
    checked: undefined,
    disabled: false,
    invalid: false,
    id: undefined,
    ariaLabel: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: boolean | 'indeterminate'];
  'update:checked': [value: boolean | 'indeterminate'];
  change: [value: boolean];
}>();

function resolveValue(): boolean | 'indeterminate' {
  if (props.modelValue !== undefined) {
    return props.modelValue;
  }
  return props.checked ?? false;
}

function onUpdate(value: boolean | 'indeterminate'): void {
  emit('update:modelValue', value);
  emit('update:checked', value);
  emit('change', value === true);
}
</script>

<template>
  <label class="r-checkbox-wrap" :class="{ disabled }">
    <CheckboxRoot
      :id="id"
      :model-value="resolveValue()"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :aria-invalid="invalid || undefined"
      class="r-checkbox-root"
      :class="{ invalid }"
      @update:model-value="onUpdate"
    >
      <CheckboxIndicator class="r-checkbox-indicator">
        <svg
          v-if="resolveValue() === 'indeterminate'"
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path d="M2 6h8" stroke="currentColor" stroke-width="2" stroke-linecap="square" />
        </svg>
        <svg
          v-else
          width="11"
          height="11"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3 8.5l3.2 3.2L13 4.8"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="square"
          />
        </svg>
      </CheckboxIndicator>
    </CheckboxRoot>
    <span v-if="$slots.default" class="r-checkbox-label">
      <slot />
    </span>
  </label>
</template>

<style scoped>
.r-checkbox-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  font-size: 12.5px;
  color: var(--ink);
  line-height: 1.45;
}

.r-checkbox-wrap.disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.r-checkbox-root {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  border: 1.5px solid var(--line-strong);
  border-radius: 0;
  background: var(--bg);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: all 0.12s var(--ease);
}

.r-checkbox-root:hover:not([data-disabled]) {
  border-color: var(--accent);
}

.r-checkbox-root[data-state='checked'],
.r-checkbox-root[data-state='indeterminate'] {
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
}

.r-checkbox-root.invalid {
  border-color: var(--danger);
  background: var(--danger-soft);
}

.r-checkbox-root:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.r-checkbox-root[data-disabled] {
  background: var(--bg-well);
  border-color: var(--line);
  cursor: not-allowed;
}

.r-checkbox-indicator {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
}

.r-checkbox-label {
  min-width: 0;
}
</style>
