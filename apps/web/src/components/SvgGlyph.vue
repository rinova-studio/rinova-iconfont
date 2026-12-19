<script setup lang="ts">
import { computed } from 'vue';
import { prepareOriginalSvgForPreview, prepareSvgForPreview } from '../utils/svg';

const props = withDefaults(
  defineProps<{
    svg: string;
    color?: string | null;
    preserveColor?: boolean;
    size?: number;
    scale?: number;
    offsetX?: number;
    offsetY?: number;
  }>(),
  { color: null, preserveColor: false, size: undefined, scale: 100, offsetX: 0, offsetY: 0 },
);

const html = computed(() =>
  props.preserveColor
    ? prepareOriginalSvgForPreview(props.svg, props.color)
    : prepareSvgForPreview(props.svg, props.color),
);

const boxStyle = computed(() => {
  const style: Record<string, string> = {};
  if (props.size !== undefined) {
    style.width = `${props.size}px`;
    style.height = `${props.size}px`;
  }
  const hasTransform =
    Math.abs((props.scale ?? 100) - 100) > 0.01 ||
    Math.abs(props.offsetX ?? 0) > 0.01 ||
    Math.abs(props.offsetY ?? 0) > 0.01;
  if (hasTransform) {
    const scaleFactor = (props.scale ?? 100) / 100;
    style.transform = `translate(${props.offsetX ?? 0}%, ${props.offsetY ?? 0}%) scale(${scaleFactor})`;
  }
  return style;
});
</script>

<template>
  <span class="svg-glyph" :style="boxStyle" v-html="html"></span>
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
