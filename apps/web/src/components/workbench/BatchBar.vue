<script setup lang="ts">
import RButton from '../base/RButton.vue';

withDefaults(
  defineProps<{
    selectedCount: number;
    totalCount: number;
    editable?: boolean;
    downloadLabel?: string;
  }>(),
  {
    editable: false,
    downloadLabel: '打包导出 SVG',
  },
);

const emit = defineEmits<{
  selectAll: [];
  invert: [];
  clear: [];
  download: [];
  move: [];
  monochrome: [];
  keywords: [];
  delete: [];
  exit: [];
}>();
</script>

<template>
  <div class="batch-bar" role="toolbar" aria-label="批量操作">
    <span class="batch-count mono">
      已选 <strong class="batch-num">{{ selectedCount }}</strong> 项
    </span>
    <span class="batch-sep" aria-hidden="true"></span>
    <RButton size="sm" @click="emit('selectAll')">全选当前筛选 ({{ totalCount }})</RButton>
    <RButton size="sm" @click="emit('invert')">反选</RButton>
    <RButton
      v-if="selectedCount > 0"
      size="sm"
      @click="emit('clear')"
    >
      清空
    </RButton>
    <span class="batch-sep" aria-hidden="true"></span>
    <RButton
      size="sm"
      variant="primary"
      :disabled="selectedCount === 0"
      @click="emit('download')"
    >
      {{ downloadLabel }}
    </RButton>
    <template v-if="editable">
      <RButton size="sm" :disabled="selectedCount === 0" @click="emit('move')">移动分组</RButton>
      <RButton size="sm" :disabled="selectedCount === 0" @click="emit('monochrome')">转单色字体</RButton>
      <RButton size="sm" :disabled="selectedCount === 0" @click="emit('keywords')">添加关键词</RButton>
      <RButton size="sm" variant="danger" :disabled="selectedCount === 0" @click="emit('delete')">删除</RButton>
    </template>
    <RButton size="sm" @click="emit('exit')">退出多选</RButton>
  </div>
</template>

<style scoped>
.batch-bar {
  position: fixed;
  bottom: 22px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 55;
  background: var(--bg);
  color: var(--ink);
  border: 2px solid var(--accent);
  box-shadow: 0 12px 32px rgba(var(--shadow-rgb), 0.14);
  padding: 10px 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
  max-width: calc(100vw - 32px);
}

.batch-count {
  font-size: 12px;
  color: var(--ink-2);
  white-space: nowrap;
}

.batch-num {
  color: var(--accent);
  font-weight: 700;
}

.batch-sep {
  width: 1px;
  height: 18px;
  background: var(--line);
}
</style>
