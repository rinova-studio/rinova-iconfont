<script setup lang="ts">
import { defineAsyncComponent } from 'vue';

// 助手正文。Markdown 解析器较大，出现正文时才加载。
const AiMarkdown = defineAsyncComponent(() => import('./ai-markdown'));
defineProps<{ text: string; streaming?: boolean }>();
</script>
<template>
  <div class="reply-text"><AiMarkdown :text="text" :streaming="streaming" /></div>
</template>
<style scoped>
.reply-text { min-width: 0; white-space: pre-wrap; }
.reply-text :deep(.reply-markdown) { white-space: normal; overflow-wrap: anywhere; }
.reply-text :deep(.reply-markdown :is(p, ul, ol, pre, blockquote, .reply-table)) { margin: 0 0 .55em; }
.reply-text :deep(.reply-markdown > :last-child) { margin-bottom: 0; }
.reply-text :deep(.reply-markdown :is(p, li)) { white-space: pre-wrap; }
.reply-text :deep(.reply-markdown :is(ul, ol)) { padding-left: 1.4em; }
.reply-text :deep(.reply-markdown ul) { list-style: disc; }
.reply-text :deep(.reply-markdown ol) { list-style: decimal; }
.reply-text :deep(.reply-markdown li > p) { margin: 0; }
.reply-text :deep(.reply-markdown code) { background: var(--soft); font-size: .92em; }
.reply-text :deep(.reply-markdown pre) { white-space: pre-wrap; background: var(--soft); padding: 10px; }
.reply-text :deep(.reply-table) { max-width: 100%; overflow-x: auto; }
.reply-text :deep(.reply-table table) { border-collapse: collapse; font-size: .92em; }
.reply-text :deep(.reply-table :is(th, td)) { min-width: 5em; padding: 5px 9px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
.reply-text :deep(.reply-table th) { background: var(--soft); font-weight: 600; }
.reply-text :deep(.reply-table .at-center) { text-align: center; }
.reply-text :deep(.reply-table .at-right) { text-align: right; }
</style>
