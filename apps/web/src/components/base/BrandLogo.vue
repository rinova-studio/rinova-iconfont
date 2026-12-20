<script setup lang="ts">
withDefaults(
  defineProps<{
    size?: number;
  }>(),
  { size: 26 },
);
</script>

<template>
  <svg
    class="brand-mark"
    :style="{ width: `${size}px`, height: `${size}px` }"
    viewBox="0 0 26 26"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path d="M1 1H7V25H1Z" fill="var(--ink)" />
    <path d="M9 1H18V7H9Z" fill="var(--ink)" />
    <path d="M20 1H25V18H20Z" fill="var(--accent)" />
    <path d="M9 12H18V18H9Z" fill="var(--ink)" />
    <path d="M9 20H18L25 25H15Z" fill="var(--ink)" />
  </svg>
</template>

<style scoped>
.brand-mark {
  display: block;
  flex-shrink: 0;
}
</style>
