<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import AppIcon from './AppIcon.vue';

const props = withDefaults(
  defineProps<{
    label?: string;
    modelValue: string;
    type?: string;
    error?: string;
    hint?: string;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    mono?: boolean;
    autocomplete?: string;
    autofocus?: boolean;
    passwordToggle?: boolean;
    required?: boolean;
  }>(),
  {
    type: 'text',
    disabled: false,
    readonly: false,
    mono: false,
    autofocus: false,
    passwordToggle: false,
    required: false,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const id = useId();
const revealed = ref(false);

const canReveal = computed(() => props.passwordToggle && props.type === 'password');
const resolvedType = computed(() =>
  canReveal.value && revealed.value ? 'text' : props.type,
);

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
}
</script>

<template>
  <div class="field">
    <label v-if="label" class="field-label" :for="id">
      {{ label }}<span v-if="required" class="field-req" aria-hidden="true"> *</span>
    </label>
    <div v-if="canReveal" class="input-reveal-wrap">
      <input
        :id="id"
        class="input input-with-reveal"
        :class="{ mono, 'has-error': Boolean(error) }"
        :type="resolvedType"
        :value="modelValue"
        :placeholder="placeholder"
        :disabled="disabled"
        :readonly="readonly"
        :autocomplete="autocomplete"
        :autofocus="autofocus"
        :aria-invalid="error ? 'true' : undefined"
        @input="onInput"
      />
      <button
        type="button"
        class="input-reveal-btn"
        :disabled="disabled"
        :aria-label="revealed ? '隐藏明文' : '显示明文'"
        :title="revealed ? '隐藏明文' : '显示明文'"
        :aria-pressed="revealed"
        data-testid="password-reveal-toggle"
        @click="revealed = !revealed"
      >
        <AppIcon :name="revealed ? 'eye-off' : 'eye'" :size="16" />
      </button>
    </div>
    <input
      v-else
      :id="id"
      class="input"
      :class="{ mono, 'has-error': Boolean(error) }"
      :type="type"
      :value="modelValue"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :autocomplete="autocomplete"
      :autofocus="autofocus"
      :aria-invalid="error ? 'true' : undefined"
      @input="onInput"
    />
    <span v-if="error" class="field-error" role="alert">{{ error }}</span>
    <span v-else-if="hint" class="field-hint">{{ hint }}</span>
  </div>
</template>

<style scoped>
.field-req {
  color: var(--danger);
  white-space: nowrap;
}

.input-reveal-wrap {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
}

.input-with-reveal {
  padding-right: 44px;
}

.input-reveal-btn {
  position: absolute;
  right: 6px;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
  background: transparent;
  border: 0;
}

.input-reveal-btn:hover:not(:disabled) {
  color: var(--accent);
  background: var(--soft);
}
</style>
