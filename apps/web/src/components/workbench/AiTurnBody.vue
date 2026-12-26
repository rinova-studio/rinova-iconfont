<script setup lang="ts">
import { computed } from 'vue';
import type { TurnBlock } from '../../api/ai';
import AppIcon from '../base/AppIcon.vue';
import AiProcessItem from './AiProcessItem.vue';
import AiReplyText from './AiReplyText.vue';

// 按实际发生顺序显示一轮的正文、思考和工具记录。没有正文分段的旧记录或修改说明补在最后。
const props = defineProps<{
  blocks?: TurnBlock[];
  text?: string;
  streaming?: boolean;
  note?: string;
  opened: Set<string>;
}>();
defineEmits<{ toggle: [id: string] }>();
const items = computed<TurnBlock[]>(() => {
  const list = [...props.blocks ?? []];
  if (props.text && !list.some(block => block.type === 'text')) list.push({ id: 'text', type: 'text', text: props.text });
  return list;
});
</script>
<template>
  <template v-for="(block, i) in items" :key="block.id">
    <AiProcessItem v-if="block.type === 'process'" :id="block.id" :process="block.process" :since="block.since"
      :open="opened.has(block.id)" @toggle="$emit('toggle', block.id)" />
    <div v-else class="answer">
      <AppIcon name="sparkle" :size="16" />
      <AiReplyText :text="block.text" :streaming="streaming && i === items.length - 1" />
    </div>
  </template>
  <p v-if="note" class="turn-note">{{ note }}</p>
</template>
<style scoped>
.answer { display: flex; align-items: flex-start; gap: 9px; margin-bottom: 9px; }
.answer svg { flex: none; margin-top: 3px; color: var(--accent); }
.turn-note { margin: 0 0 9px 25px; font-size: 12px; color: var(--ink-2); }
@media (max-width: 1150px) { .turn-note { margin-left: 0; } }
</style>
