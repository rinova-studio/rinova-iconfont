<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { AiProcess } from '@rinova/shared';
import { atLatest } from './ai-canvas';
import { processStatus } from './ai-process';

// 一条思考或工具记录。展开状态由对话保存，流式更新和整轮结束都不会替用户展开或收起。
const props = defineProps<{ id: string; process: AiProcess; since?: number; open: boolean }>();
defineEmits<{ toggle: [] }>();
const now = ref(Date.now());
const mounted = Date.now();
let timer: number | undefined;
watch(() => props.process.state === 'running', running => {
  window.clearInterval(timer);
  if (running) timer = window.setInterval(() => { now.value = Date.now(); }, 1000);
}, { immediate: true });
onBeforeUnmount(() => window.clearInterval(timer));
const status = computed(() => processStatus(props.process, Math.max(0, now.value - (props.since ?? mounted))));
const thinking = computed(() => props.process.kind === 'thinking');

// 思考还在进行时停在最新一行，用户往上翻看就不再跟随。结束后才展开的从头显示。
const thought = ref<HTMLElement>();
let following = true;
function track() {
  if (thought.value) following = atLatest(thought.value);
}
watch(() => [props.open, props.process.state === 'running', props.process.text] as const, ([open, running], [, before]) => {
  if (open && (running || before) && following && thought.value) thought.value.scrollTop = thought.value.scrollHeight;
}, { flush: 'post' });
</script>
<template>
  <div class="process" :class="['is-' + process.kind, 'state-' + process.state, { open }]"
    :data-testid="thinking ? 'ai-process-thinking' : 'ai-process-tool'">
    <button type="button" class="head" :aria-expanded="open" :aria-controls="'process-' + id" @click="$emit('toggle')">
      <span class="tag">{{ thinking ? '思考' : '工具' }}</span>
      <span class="title" :title="process.title">{{ process.title }}</span>
      <span class="status"><i v-if="process.state === 'running'" aria-hidden="true" />{{ status }}</span>
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <path d="m3.5 6 4.5 4.5L12.5 6" /></svg>
    </button>
    <div :id="'process-' + id" class="body" :hidden="!open">
      <template v-if="thinking">
        <div v-if="process.text" ref="thought" class="thought" role="group" aria-label="思考内容" tabindex="0"
          @scroll.passive="track">{{ process.text }}</div>
        <div v-else class="blank">{{ process.state === 'running' ? '还没有收到思考内容。' : '这段思考没有可显示的内容。' }}</div>
      </template>
      <dl v-else>
        <dt>调用标识</dt><dd class="mono">{{ process.tool }}</dd>
        <dt>调用参数</dt><dd><pre>{{ JSON.stringify(process.input ?? {}, null, 2) }}</pre></dd>
        <template v-if="process.state === 'running'"><dt>当前进展</dt><dd>{{ process.note || '等待返回' }}</dd></template>
        <template v-if="process.failure"><dt>失败原因</dt><dd>{{ process.failure }}</dd></template>
        <template v-if="process.output"><dt>返回结果</dt><dd><pre>{{ JSON.stringify(process.output, null, 2) }}</pre></dd></template>
        <template v-else-if="process.state === 'stopped'"><dt>返回结果</dt><dd>已停止，没有返回结果</dd></template>
      </dl>
    </div>
  </div>
</template>
<style scoped>
.process { margin: 0 0 9px 22px; border: 1px solid var(--line); background: var(--bg); transition: border-color .14s var(--ease); }
.process:hover { border-color: var(--line-strong); }
.process.open { border-color: var(--accent); }
.process.state-failed { --state: var(--danger); border-color: color-mix(in srgb, var(--danger) 55%, var(--line)); }
.process.state-stopped { --state: var(--warn); border-color: color-mix(in srgb, var(--warn) 55%, var(--line)); }
.head {
  width: 100%; min-height: 32px; padding: 5px 10px; display: flex; align-items: center; gap: 8px;
  text-align: left; font-size: 12px; line-height: 1.5; color: var(--ink); background: var(--bg-subtle);
  transition: background .12s var(--ease);
}
.head:hover { background: var(--bg-well); }
.head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.open .head { border-bottom: 1px solid var(--line); background: var(--soft); }
.tag { flex: none; padding: 1px 5px; border: 1px solid var(--line-strong); background: var(--bg); color: var(--state, var(--ink-2)); font: 600 10.5px/1.5 var(--mono); }
.is-thinking .tag { color: var(--state, var(--accent)); border-color: color-mix(in srgb, var(--state, var(--accent)) 42%, var(--line)); }
.state-failed .tag, .state-stopped .tag { border-color: color-mix(in srgb, var(--state) 50%, var(--line)); }
.title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.status { flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 5px; overflow: hidden; white-space: nowrap; color: var(--state, var(--ink-2)); font: 11px var(--mono); font-variant-numeric: tabular-nums; }
.status i { flex: none; width: 7px; height: 7px; background: var(--accent); animation: beat 1.2s var(--ease) infinite; }
.head svg { flex: none; color: var(--ink-3); transition: transform .14s var(--ease); }
.open .head svg { transform: rotate(180deg); color: var(--accent); }
.body { padding: 9px 11px 10px; font-size: 12px; line-height: 1.6; color: var(--ink-2); }
.thought {
  max-height: min(320px, 45vh); margin: -9px -11px -10px; padding: 9px 11px 10px; overflow-y: auto; scrollbar-width: thin;
  white-space: pre-wrap; color: var(--ink); overflow-wrap: anywhere;
}
.thought:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.blank { padding: 5px 8px; border: 1px dashed var(--line-strong); background: var(--bg-subtle); color: var(--ink-3); }
dl { margin: 0; display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 5px 8px; align-items: start; }
dt { font: 11px/1.7 var(--mono); color: var(--ink-3); }
dd { margin: 0; color: var(--ink); overflow-wrap: anywhere; }
pre { margin: 0; padding: 5px 7px; border: 1px solid var(--line); background: var(--code-bg); color: var(--code-ink); font: 11px/1.55 var(--mono); white-space: pre-wrap; word-break: break-all; }
@keyframes beat { 50% { opacity: .3; } }
@media (max-width: 1150px) { .process { margin-left: 0; } }
@media (prefers-reduced-motion: reduce) {
  .status i { animation: none; }
  .head svg, .process { transition-duration: .01ms; }
}
</style>
