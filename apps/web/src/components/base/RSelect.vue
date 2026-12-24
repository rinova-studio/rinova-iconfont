<script setup lang="ts">
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui';
import { computed } from 'vue';
import { fromInternalSelectValue, toInternalSelectValue } from './select-value';

export interface SelectOption {
  value: string;
  label: string;
  group?: string;
  hint?: string;
  disabled?: boolean;
  mono?: boolean;
}

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    options: SelectOption[];
    placeholder?: string;
    emptyText?: string;
    disabled?: boolean;
    size?: 'md' | 'sm';
    mono?: boolean;
    id?: string;
    ariaLabel?: string;
    invalid?: boolean;
  }>(),
  {
    modelValue: '',
    placeholder: '请选择',
    emptyText: '暂无可选项',
    disabled: false,
    size: 'md',
    mono: false,
    id: undefined,
    ariaLabel: undefined,
    invalid: false,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  change: [value: string];
}>();

const internalValue = computed({
  get: () => toInternalSelectValue(props.modelValue),
  set: (next: string) => {
    const resolved = fromInternalSelectValue(next);
    emit('update:modelValue', resolved);
    emit('change', resolved);
  },
});

const selectedOption = computed(
  () => props.options.find((item) => item.value === props.modelValue) ?? null,
);
</script>

<template>
  <div class="r-select-root">
    <SelectRoot v-model="internalValue" :disabled="disabled">
      <SelectTrigger
        :id="id"
        class="r-select-trigger"
        :class="[size === 'sm' ? 'is-sm' : '', mono ? 'mono' : '', invalid ? 'has-error' : '']"
        :aria-label="ariaLabel"
        :aria-invalid="invalid || undefined"
      >
        <span class="r-select-value-wrap">
          <SelectValue :placeholder="placeholder">
            {{ selectedOption ? selectedOption.label : placeholder }}
          </SelectValue>
        </span>
        <svg
          class="r-select-chevron"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" />
        </svg>
      </SelectTrigger>

      <SelectPortal>
        <SelectContent
          class="r-select-content"
          position="popper"
          :side-offset="4"
          :collision-padding="8"
        >
          <SelectViewport class="r-select-viewport">
            <div v-if="options.length === 0" class="r-select-empty">
              {{ emptyText }}
            </div>
            <template v-for="(opt, index) in options" :key="opt.value || '__empty__'">
              <div v-if="opt.group && opt.group !== options[index - 1]?.group" class="r-select-empty">
                {{ opt.group }}
              </div>
              <SelectItem
                :title="opt.label"
                :value="toInternalSelectValue(opt.value)"
                :disabled="opt.disabled"
                class="r-select-item"
                :class="{ mono: opt.mono || mono }"
              >
                <SelectItemText class="r-select-item-text">
                  {{ opt.label }}
                </SelectItemText>
                <small v-if="opt.hint">{{ opt.hint }}</small>
                <SelectItemIndicator class="r-select-check" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M3 8.5l3.2 3.2L13 4.8"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="square"
                    />
                  </svg>
                </SelectItemIndicator>
              </SelectItem>
            </template>
          </SelectViewport>
        </SelectContent>
      </SelectPortal>
    </SelectRoot>
  </div>
</template>

<style scoped>
.r-select-trigger {
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  padding: 0 10px 0 12px;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--bg);
  color: var(--ink);
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  transition:
    border-color 0.12s var(--ease),
    background 0.12s var(--ease);
}

.r-select-trigger.is-sm {
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  padding: 0 8px 0 10px;
  font-size: 12.5px;
}

.r-select-trigger:hover:not([data-disabled]) {
  border-color: var(--accent);
}

.r-select-trigger[data-state='open'] {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.r-select-trigger:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.r-select-trigger.has-error {
  border-color: var(--danger);
}

.r-select-trigger[data-disabled] {
  opacity: 0.4;
  background: var(--bg-subtle);
  cursor: not-allowed;
}

.r-select-value-wrap {
  flex: 1;
  min-width: 0;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.r-select-chevron {
  flex-shrink: 0;
  color: var(--ink-2);
  transition: transform 0.16s var(--ease);
}

.r-select-trigger[data-state='open'] .r-select-chevron {
  transform: rotate(180deg);
  color: var(--accent);
}
</style>

<style>
:where(.r-select-root) {
  display: inline-flex;
  width: 100%;
  min-width: 0;
}

:where(.r-select-trigger) {
  width: 100%;
}

.r-select-content {
  z-index: 120;
  min-width: var(--reka-select-trigger-width);
  max-width: min(440px, calc(100vw - 16px));
  max-height: 220px;
  background: var(--bg);
  border: 1px solid var(--line-strong);
  border-radius: 0;
  box-shadow: 0 12px 28px rgba(var(--shadow-rgb), 0.14);
  overflow: hidden;
}

.r-select-viewport {
  max-height: 220px;
  overflow-y: auto;
}

.r-select-item {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  font-size: 12.5px;
  color: var(--ink);
  border-bottom: 1px solid var(--line);
  cursor: pointer;
  outline: none;
  user-select: none;
}

.r-select-item:last-child {
  border-bottom: none;
}

.r-select-item[data-highlighted] {
  background: var(--bg-subtle);
  color: var(--ink);
}

.r-select-item[data-state='checked'] {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.r-select-item[data-disabled] {
  opacity: 0.4;
  cursor: not-allowed;
}

.r-select-item-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.r-select-check {
  flex-shrink: 0;
  display: inline-flex;
  color: var(--accent);
}

.r-select-empty {
  padding: 14px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
}
</style>
