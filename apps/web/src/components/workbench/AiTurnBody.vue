<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import type { TurnBlock } from '../../api/ai';
import AppIcon from '../base/AppIcon.vue';
import AiProcessItem from './AiProcessItem.vue';

// 按实际发生顺序显示一轮的正文、思考和工具记录。没有正文分段的旧记录或修改说明补在最后。
const AiMarkdown = defineAsyncComponent(() => import('./ai-markdown'));
const props = defineProps<{
  blocks?: TurnBlock[];
  text?: string;
  // 出图时模型另给的一句构思，放在过程之后。
  concept?: string;
  streaming?: boolean;
  note?: string;
  opened: Set<string>;
}>();
defineEmits<{ toggle: [id: string] }>();
const items = computed<TurnBlock[]>(() => {
  const list = [...props.blocks ?? []];
  if (props.text && !list.some(block => block.type === 'text')) list.push({ id: 'text', type: 'text', text: props.text });
  if (props.concept && props.concept !== props.text) list.push({ id: 'concept', type: 'text', text: props.concept });
  return list;
});
</script>
<template>
  <template v-for="(block, i) in items" :key="block.id">
    <AiProcessItem v-if="block.type === 'process'" :id="block.id" :process="block.process" :since="block.since"
      :open="opened.has(block.id)" @toggle="$emit('toggle', block.id)" />
    <div v-else class="answer">
      <AppIcon name="sparkle" :size="16" />
      <div class="answer-text"><AiMarkdown :text="block.text" :streaming="streaming && i === items.length - 1" /></div>
    </div>
  </template>
  <p v-if="note" class="turn-note">{{ note }}</p>
</template>
<style scoped>
.answer { display: flex; align-items: flex-start; gap: 9px; margin-bottom: 9px; }
.answer svg { flex: none; margin-top: 3px; color: var(--accent); }
.answer-text { min-width: 0; white-space: pre-wrap; }
.answer-text :deep(.reply-markdown) { white-space: normal; overflow-wrap: anywhere; }
.answer-text :deep(.reply-markdown :is(p, ul, ol, pre, blockquote, .reply-table)) { margin: 0 0 .55em; }
.answer-text :deep(.reply-markdown :is(p, li)) { white-space: pre-wrap; }
.answer-text :deep(.reply-markdown :is(ul, ol)) { padding-left: 1.4em; }
.answer-text :deep(.reply-markdown ul) { list-style: disc; }
.answer-text :deep(.reply-markdown ol) { list-style: decimal; }
.answer-text :deep(.reply-markdown li > p) { margin: 0; }
.answer-text :deep(.reply-markdown code) { background: var(--soft); font-size: .92em; }
.answer-text :deep(.reply-markdown pre) { white-space: pre-wrap; background: var(--soft); padding: 10px; }
.answer-text :deep(.reply-table) { max-width: 100%; overflow-x: auto; }
.answer-text :deep(.reply-table table) { border-collapse: collapse; font-size: .92em; }
.answer-text :deep(.reply-table :is(th, td)) { min-width: 5em; padding: 5px 9px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
.answer-text :deep(.reply-table th) { background: var(--soft); font-weight: 600; }
.answer-text :deep(.reply-table .at-center) { text-align: center; }
.answer-text :deep(.reply-table .at-right) { text-align: right; }
.turn-note { margin: 0 0 9px 25px; font-size: 12px; color: var(--ink-2); }
@media (max-width: 1150px) { .turn-note { margin-left: 0; } }
</style>
