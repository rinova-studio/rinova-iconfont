<script setup lang="ts">
import type { AiChoice } from '@rinova/shared';
import { computed } from 'vue';
import RSelect from './base/RSelect.vue';
const props = defineProps<{
  models: AiChoice[];
  defaultKey?: string | null;
  modelValue: string;
  disabled?: boolean;
}>();
defineEmits<{ 'update:modelValue': [key: string] }>();
const options = computed(() =>
  props.models.map((m) => ({
    value: m.key,
    label: m.displayName,
    group: m.connectionName,
    hint: m.key === props.defaultKey ? '平台默认' : '',
  })),
);
const title = computed(() => props.models.find((m) => m.key === props.modelValue)?.displayName);
</script>
<template>
  <RSelect
    v-if="models.length > 1"
    :model-value="modelValue"
    :options="options"
    :disabled="disabled"
    :title="title"
    aria-label="选择模型"
    @update:model-value="$emit('update:modelValue', $event)"
  />
  <span v-else class="single" :title="title">{{ title || '暂无可用模型' }}</span>
</template>
<style scoped>
.single {
  display: block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--accent);
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 5px 8px;
  font-size: 12px;
}
</style>
