<script setup lang="ts">
import { computed } from 'vue';
import { prepareOriginalSvgForPreview, prepareSvgForPreview } from '../utils/svg';

const props = withDefaults(
  defineProps<{
    svg: string;
    color?: string | null;
    preserveColor?: boolean;
  }>(),
  { color: null, preserveColor: false },
);

const html = computed(() =>
  props.preserveColor
    ? prepareOriginalSvgForPreview(props.svg, props.color)
    : prepareSvgForPreview(props.svg, props.color),
);
</script>

<template>
  <span class="svg-glyph" v-html="html"></span>
</template>

<style scoped>
.svg-glyph {
  display: block;
  width: 100%;
  height: 100%;
}

.svg-glyph :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
