<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import {
  ICON_DISPLAY_NAME_MAX_LENGTH,
  resolveIconDisplayName,
} from './icon-rename';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    fallbackName?: string;
    placeholder?: string;
    disabled?: boolean;
    detailsTestId?: string;
    summaryTestId?: string;
    inputTestId?: string;
  }>(),
  {
    fallbackName: '',
    placeholder: '',
    disabled: false,
    detailsTestId: undefined,
    summaryTestId: undefined,
    inputTestId: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  enter: [];
  openChange: [open: boolean];
}>();

const open = ref(false);
const summaryRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

const displayLabel = computed(() =>
  resolveIconDisplayName(props.modelValue, props.fallbackName || props.placeholder),
);

function onToggle(event: Event): void {
  const details = event.currentTarget as HTMLDetailsElement | null;
  const nextOpen = Boolean(details?.open);
  open.value = nextOpen;
  emit('openChange', nextOpen);
  if (nextOpen && !props.disabled) {
    void nextTick(() => {
      inputRef.value?.focus({ preventScroll: true });
    });
  }
}

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
}

function close(restoreFocus = false): void {
  if (!open.value) {
    return;
  }
  open.value = false;
  emit('openChange', false);
  if (restoreFocus) {
    void nextTick(() => {
      summaryRef.value?.focus({ preventScroll: true });
    });
  }
}

function openAndFocus(selectAll = false): void {
  if (!open.value) {
    open.value = true;
    emit('openChange', true);
  }
  if (!props.disabled) {
    void nextTick(() => {
      inputRef.value?.focus({ preventScroll: true });
      if (selectAll) {
        inputRef.value?.select();
      }
    });
  }
}

function toggleAndFocus(): void {
  if (open.value) {
    close(false);
  } else {
    openAndFocus(true);
  }
}

defineExpose({
  open,
  close,
  openAndFocus,
  toggleAndFocus,
});
</script>

<template>
  <details
    class="rename"
    :open="open"
    :data-testid="detailsTestId"
    @toggle="onToggle"
  >
    <summary ref="summaryRef" :data-testid="summaryTestId">
      显示名称 · {{ displayLabel }}
    </summary>
    <input
      ref="inputRef"
      :value="modelValue"
      type="text"
      class="input"
      aria-label="显示名称"
      :maxlength="ICON_DISPLAY_NAME_MAX_LENGTH"
      :disabled="disabled"
      :placeholder="placeholder || fallbackName"
      :data-testid="inputTestId"
      @input="onInput"
      @keydown.enter.prevent="emit('enter')"
      @keydown.escape.stop.prevent="close(true)"
    />
  </details>
</template>

<style scoped>
.rename {
  font-size: 12px;
  color: var(--ink-2);
  overflow-wrap: anywhere;
}

.rename summary {
  cursor: pointer;
  user-select: none;
  line-height: 1.5;
  transition: color 120ms var(--ease);
}

.rename summary:hover {
  color: var(--accent);
}

.rename summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.rename input {
  margin-top: 6px;
}
</style>
