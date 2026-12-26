<script setup lang="ts">
import { computed } from 'vue';

// 顶栏里的左右面板开关，与面板内的收起按钮作用相同。
const props = defineProps<{ left: boolean; right: boolean }>();
defineEmits<{ toggle: [side: 'left' | 'right'] }>();
const sides = computed(() => [
  { key: 'left' as const, open: props.left, label: (props.left ? '收起' : '展开') + '对话记录', x: 1.5, line: 5.7 },
  { key: 'right' as const, open: props.right, label: (props.right ? '收起' : '展开') + '右侧面板', x: 10.3, line: 10.3 },
]);
</script>
<template>
  <div class="panel-toggles" role="group" aria-label="面板展开与收起">
    <button v-for="side in sides" :key="side.key" type="button" :class="{ 'is-active': side.open }" :aria-pressed="side.open"
      :aria-label="side.label" :title="side.label" :data-testid="'ai-toggle-' + side.key" @click="$emit('toggle', side.key)">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
        <rect v-if="side.open" :x="side.x" y="2.5" width="4.2" height="11" fill="currentColor" fill-opacity=".22" stroke="none" />
        <rect x="1.5" y="2.5" width="13" height="11" /><path :d="`M${side.line} 2.5v11`" />
      </svg>
    </button>
  </div>
</template>
<style scoped>
.panel-toggles { display: inline-flex; gap: 4px; }
button { width: 28px; height: 28px; display: inline-grid; place-items: center; border: 1px solid var(--line-strong); background: var(--bg); color: var(--ink-2); transition: background .12s var(--ease), color .12s var(--ease), border-color .12s var(--ease); }
button:hover, .is-active { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); background: var(--soft); color: var(--accent); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
