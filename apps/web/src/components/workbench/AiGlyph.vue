<script setup lang="ts">
import { computed } from 'vue';
import SvgGlyph from '../SvgGlyph.vue';
const props = defineProps<{ svg: string; size?: number }>();
// 保留组和根节点继承的 fill="none"，避免把线稿预览成实心。
const mono = computed(() =>
  props.svg
    .replace(/\b(fill|stroke)="([^"]+)"/g, (attr, key, v) =>
      v === 'none' ? attr : key + '="currentColor"',
    )
    .replace(/<svg\b([^>]*)>/, (tag, attrs) =>
      /\sfill=/.test(attrs) ? tag : '<svg fill="currentColor"' + attrs + '>',
    ),
);
</script>
<template><SvgGlyph :svg="mono" :size="size" preserve-color /></template>
