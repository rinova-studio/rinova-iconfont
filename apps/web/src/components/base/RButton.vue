<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'default' | 'primary' | 'ink' | 'danger';
    size?: 'md' | 'sm';
    type?: 'button' | 'submit';
    disabled?: boolean;
    block?: boolean;
  }>(),
  {
    variant: 'default',
    size: 'md',
    type: 'button',
    disabled: false,
    block: false,
  },
);
</script>

<template>
  <button
    :type="type"
    class="btn"
    :class="[
      variant === 'primary' ? 'btn-klein' : '',
      variant === 'ink' ? 'btn-ink' : '',
      variant === 'danger' ? 'btn-danger' : '',
      size === 'sm' ? 'btn-sm' : '',
      block ? 'btn-block' : '',
    ]"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>
