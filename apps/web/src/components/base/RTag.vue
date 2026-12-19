<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'default' | 'blue' | 'mint' | 'warn' | 'amber' | 'danger';
  }>(),
  { variant: 'default' },
);
</script>

<template>
  <span
    class="tag"
    :class="[
      variant === 'blue' ? 'tag-blue' : '',
      variant === 'mint' ? 'tag-mint' : '',
      variant === 'warn' || variant === 'amber' ? 'tag-warn' : '',
      variant === 'danger' ? 'tag-danger' : '',
    ]"
  >
    <slot />
  </span>
</template>
