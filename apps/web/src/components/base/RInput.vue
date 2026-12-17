<script setup lang="ts">
import { useId } from 'vue';

withDefaults(
  defineProps<{
    label?: string;
    modelValue: string;
    type?: string;
    error?: string;
    hint?: string;
    placeholder?: string;
    disabled?: boolean;
    mono?: boolean;
    autocomplete?: string;
    autofocus?: boolean;
  }>(),
  {
    type: 'text',
    disabled: false,
    mono: false,
    autofocus: false,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const id = useId();

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
}
</script>

<template>
  <div class="field">
    <label v-if="label" class="field-label" :for="id">{{ label }}</label>
    <input
      :id="id"
      class="input"
      :class="{ mono, 'has-error': Boolean(error) }"
      :type="type"
      :value="modelValue"
      :placeholder="placeholder"
      :disabled="disabled"
      :autocomplete="autocomplete"
      :autofocus="autofocus"
      :aria-invalid="error ? 'true' : undefined"
      @input="onInput"
    />
    <span v-if="error" class="field-error" role="alert">{{ error }}</span>
    <span v-else-if="hint" class="field-hint">{{ hint }}</span>
  </div>
</template>
