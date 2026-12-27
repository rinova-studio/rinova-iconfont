<script setup lang="ts">
import { computed, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    logo?: string;
    name: string;
    size?: number;
  }>(),
  {
    logo: undefined,
    size: 19,
  },
);

const failed = ref(false);

watch(
  () => props.logo,
  () => {
    failed.value = false;
  },
);

const src = computed(() => (props.logo ? `/provider-logos/${props.logo}.svg` : ''));
const initial = computed(() => {
  const trimmed = props.name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
});
</script>

<template>
  <img
    v-if="src && !failed"
    :src="src"
    :width="size"
    :height="size"
    alt=""
    aria-hidden="true"
    loading="lazy"
    decoding="async"
    class="provider-logo-img"
    @error="failed = true"
  />
  <span
    v-else
    class="provider-logo-fallback"
    aria-hidden="true"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    {{ initial }}
  </span>
</template>

<style scoped>
.provider-logo-img {
  display: block;
  object-fit: contain;
  flex-shrink: 0;
}

:global(:root.invert) .provider-logo-img,
:global(body.invert) .provider-logo-img {
  filter: invert(0.92);
}

.provider-logo-fallback {
  display: inline-grid;
  place-items: center;
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-2);
  flex-shrink: 0;
}
</style>
