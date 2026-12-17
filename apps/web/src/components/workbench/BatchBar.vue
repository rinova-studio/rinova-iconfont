<script setup lang="ts">
import RButton from '../base/RButton.vue';

defineProps<{
  selectedCount: number;
  totalCount: number;
  editable: boolean;
}>();

const emit = defineEmits<{
  selectAll: [];
  invert: [];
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
    <span class="batch-count mono">已选 {{ selectedCount }} 项（跨分页）</span>
    <RButton size="sm" @click="emit('selectAll')">全选当前筛选 ({{ totalCount }})</RButton>
    <RButton size="sm" @click="emit('invert')">反选</RButton>
    <RButton size="sm" @click="emit('download')">下载 SVG</RButton>
    <template v-if="editable">
      <RButton size="sm" @click="emit('move')">移动分组</RButton>
      <RButton size="sm" @click="emit('monochrome')">转单色</RButton>
      <RButton size="sm" @click="emit('keywords')">加关键词</RButton>
      <RButton size="sm" variant="danger" @click="emit('delete')">删除</RButton>
    </template>
    <RButton size="sm" @click="emit('exit')">退出</RButton>
  </div>
</template>

<style scoped>
.batch-bar {
  position: fixed;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 50;
  background: var(--ink);
  color: var(--bg);
  border: 1px solid var(--klein);
  padding: 10px 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
  max-width: calc(100vw - 32px);
  border-radius: 0;
}

.batch-count {
  font-size: 11.5px;
  white-space: nowrap;
}

.batch-bar :deep(.btn) {
  border-color: rgba(244, 244, 241, 0.35);
  color: var(--bg);
}

.batch-bar :deep(.btn:hover:not(:disabled)) {
  background: var(--klein);
  border-color: var(--klein);
  color: #ffffff;
}

.batch-bar :deep(.btn-danger) {
  border-color: var(--danger);
  color: #fca5a5;
}

.batch-bar :deep(.btn-danger:hover:not(:disabled)) {
  background: var(--danger);
  border-color: var(--danger);
  color: #ffffff;
}
</style>
