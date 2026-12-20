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
    rotate?: number;
  }>(),
  {
    color: null,
    preserveColor: false,
    size: undefined,
    scale: 100,
    offsetX: 0,
    offsetY: 0,
    rotate: 0,
  },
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
  const scale = props.scale ?? 100;
  const ox = props.offsetX ?? 0;
  const oy = props.offsetY ?? 0;
  const rot = props.rotate ?? 0;
  const hasTransform =
    Math.abs(scale - 100) > 0.01 ||
    Math.abs(ox) > 0.01 ||
    Math.abs(oy) > 0.01 ||
    Math.abs(rot) > 0.01;
  if (hasTransform) {
    const parts: string[] = [];
    if (Math.abs(ox) > 0.01 || Math.abs(oy) > 0.01) {
      parts.push(`translate(${ox}%, ${oy}%)`);
    }
    if (Math.abs(rot) > 0.01) {
      parts.push(`rotate(${rot}deg)`);
    }
    if (Math.abs(scale - 100) > 0.01) {
      parts.push(`scale(${scale / 100})`);
    }
    style.transform = parts.join(' ');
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
