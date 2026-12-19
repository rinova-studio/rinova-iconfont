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
    <rect class="lm-b1" x="5" y="5" width="5.5" height="22" fill="var(--ink)" />
    <rect class="lm-b2" x="12.5" y="5" width="7.5" height="5.5" fill="var(--ink)" />
    <rect class="lm-accent" x="21.8" y="5" width="5.2" height="11.5" fill="var(--accent)" />
    <rect class="lm-b2" x="12.5" y="12.5" width="7.5" height="4.5" fill="var(--ink)" />
    <path class="lm-b3" d="M12.5 19H18.4L27 27H20.2L12.5 19Z" fill="var(--ink)" />
  </svg>
</template>

<style scoped>
.brand-mark {
  display: block;
  flex-shrink: 0;
}

.brand-mark * {
  transition: transform 0.36s cubic-bezier(0.16, 1, 0.3, 1);
}

:global(.mast-brand:hover) .lm-b1 {
  transform: translateY(-1.2px);
}

:global(.mast-brand:hover) .lm-b2 {
  transform: translateX(1.6px);
}

:global(.mast-brand:hover) .lm-b3 {
  transform: translate(1.4px, 1.4px);
}

:global(.mast-brand:hover) .lm-accent {
  transform: translate(1.8px, -1.8px);
}
</style>
