<script setup lang="ts">
import { computed } from 'vue';
import SvgGlyph from '../SvgGlyph.vue';
import { shouldPreserveAiSvgColor } from '../../utils/svg';

const props = defineProps<{ svg: string; size?: number }>();
// 多色、渐变及显式彩色图形直接保留原色与透明背景；单色图形走继承感知的 currentColor 预览。
const preserveColor = computed(() => shouldPreserveAiSvgColor(props.svg));
</script>
<template><SvgGlyph :svg="svg" :size="size" :preserve-color="preserveColor" /></template>
