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
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Rinova Iconfont"
  >
    <rect x="5" y="5" width="5.5" height="22" fill="var(--ink)" />
    <rect x="12.5" y="5" width="7.5" height="5.5" fill="var(--ink)" />
    <rect x="21.8" y="5" width="5.2" height="11.5" fill="var(--accent)" />
    <rect x="12.5" y="12.5" width="7.5" height="4.5" fill="var(--ink)" />
    <path d="M12.5 19H18.4L27 27H20.2L12.5 19Z" fill="var(--ink)" />
  </svg>
</template>

<style scoped>
.brand-mark {
  display: block;
  flex-shrink: 0;
}
</style>
