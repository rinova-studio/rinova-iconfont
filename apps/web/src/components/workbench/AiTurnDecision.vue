<script setup lang="ts">
import type { AiConversationIcon, AiConversationMessage } from '@rinova/shared';
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';
import { drawState, variantLabel } from './ai-timeline';

// 一条回复里等用户决定的事：选数量、指明目标、停止或补齐。答复后收成一行。
const props = defineProps<{
  message: AiConversationMessage;
  icons: readonly AiConversationIcon[];
  // 正由本页处理，可以停止。
  working: boolean;
  ready: boolean;
}>();
const emit = defineEmits<{
  count: [count: number];
  source: [iconId: string];
  option: [option: string];
  reselect: [];
  stop: [];
  resume: [];
}>();
const decision = computed(() => props.message.decision);
const targets = computed(() => (decision.value?.targets ?? []).flatMap(id => props.icons.find(icon => icon.id === id) ?? []));
const wanted = computed(() => {
  const { requirement = '', count } = decision.value ?? {};
  const text = requirement.replace(/\s+/g, ' ').trim();
  return `（按「${text.length > 24 ? text.slice(0, 24) + '…' : text}」${count ? `出 ${count} 个` : '来画'}）`;
});
const over = computed(() => (decision.value?.asked ?? 0) > 4);
const counts = computed(() => (over.value ? [4, 2] : [1, 2, 3, 4]));

const draw = computed(() => drawState(props.message, props.icons));
const running = computed(() => props.message.status === 'running');
// 一次画齐时卡带本身就是结果，不再重复显示进度。
const progress = computed(() => draw.value && (running.value || draw.value.missing || draw.value.rejected) ? draw.value : undefined);
const cells = computed(() => Array.from({ length: progress.value?.target ?? 0 }, (_, i) => i < progress.value!.made));
</script>
<template>
  <p v-if="decision?.answer" class="answered"><AppIcon name="check" :size="12" />{{ decision.answer }}</p>
  <div v-else-if="decision?.kind === 'count'" class="card" :class="{ warn: over }" role="group"
    :aria-label="over ? '单轮最多生成 4 个' : '选择数量'" data-testid="ai-decision-count">
    <b>{{ over ? '单轮最多生成 4 个' : '选择数量（1–4 个，或直接输入）' }}</b>
    <div class="options">
      <button v-for="count in counts" :key="count" type="button" class="btn" :disabled="!ready" @click="emit('count', count)">{{ over ? '画 ' : '' }}{{ count }} 个</button>
    </div>
  </div>
  <div v-else-if="decision?.kind === 'source'" class="card warn" role="group" aria-label="选择目标图标" data-testid="ai-decision-source">
    <b>选择目标图标{{ wanted }}</b>
    <div class="targets">
      <button v-for="icon in targets" :key="icon.id" type="button" class="target" :disabled="!ready" @click="emit('source', icon.id)">
        <AiGlyph :svg="icon.svg" :size="24" />
        <span><strong>{{ icon.name }} <code>#{{ icon.code }}</code></strong><small>第 {{ icon.turn }} 轮 · {{ variantLabel(icon) }}</small></span>
      </button>
    </div>
  </div>
  <div v-else-if="decision?.kind === 'missing'" class="card danger" role="group" aria-label="目标不可读" data-testid="ai-decision-missing">
    <b>目标不可读</b>
    <p>输入 @ 重新选择可用图标，或直接描述新需求。</p>
    <div class="options"><button type="button" class="btn" @click="emit('reselect')">重新 @ 选择</button></div>
  </div>
  <div v-else-if="decision?.kind === 'discussion' && decision.options?.length" class="card" role="group" aria-label="回答当前问题">
    <div class="options">
      <button v-for="option in decision.options" :key="option" type="button" class="btn" :disabled="!ready" @click="emit('option', option)">{{ option }}</button>
    </div>
  </div>

  <div v-if="progress" class="card draw" :class="{ warn: !running && progress.missing }" role="group" aria-label="绘制进度" data-testid="ai-draw-progress">
    <div class="draw-head">
      <b>绘制进度：已合格 {{ progress.made }} / 目标 {{ progress.target }} 个</b>
      <span v-if="progress.rejected" class="rejected">{{ progress.rejected }} 个未通过检查</span>
      <span class="cells" aria-hidden="true"><i v-for="(done, i) in cells" :key="i" :class="{ done, active: running && i === progress.made }" /></span>
    </div>
    <p v-if="!running && !progress.missing" class="complete"><AppIcon name="check" :size="12" />已全部补齐并通过检查</p>
    <div v-else-if="working" class="options">
      <button type="button" class="btn btn-danger" @click="emit('stop')">停止绘制{{ progress.made ? `（留住已画好的 ${progress.made} 个）` : '' }}</button>
    </div>
    <div v-else-if="message.resumable" class="options">
      <button type="button" class="btn btn-blue" :disabled="!ready" @click="emit('resume')">按原要求补齐剩下 {{ progress.missing }} 个</button>
    </div>
  </div>
</template>
<style scoped>
.card { display: grid; gap: 9px; width: min(100%, 620px); padding: 10px 12px 11px; border: 1px solid var(--line-strong); background: var(--bg); }
.card > b, .draw-head b { font-size: 12px; font-weight: 600; line-height: 1.55; overflow-wrap: anywhere; }
.card p { margin: 0; font-size: 12px; color: var(--ink-2); }
.warn { border-color: color-mix(in srgb, var(--warn) 60%, var(--line)); background: var(--warn-soft); }
.danger { border-color: color-mix(in srgb, var(--danger) 60%, var(--line)); background: var(--danger-soft); }
.danger > b { color: var(--danger); }
.options { display: flex; flex-wrap: wrap; gap: 6px; }
.options .btn { height: auto; min-height: 28px; padding: 4px 12px; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
.targets { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px; }
.target { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 7px 9px; border: 1px solid var(--line-strong); background: var(--bg); color: var(--ink); text-align: left; }
.target:hover:not(:disabled) { border-color: var(--accent); background: var(--soft); }
.target:disabled { opacity: .5; cursor: not-allowed; }
.target :deep(.svg-glyph) { flex: none; background: var(--specimen-bg, none); color: var(--specimen-ink, inherit); box-shadow: 0 0 0 4px var(--specimen-bg, transparent); }
.target span { min-width: 0; display: grid; }
.target :is(strong, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.target strong { font-size: 12px; font-weight: 600; }
.target small { font-size: 10.5px; color: var(--ink-2); }
code { font: 10.5px var(--mono); color: var(--ink-2); }
.answered, .complete { display: inline-flex; align-items: center; gap: 6px; }
.answered { width: fit-content; max-width: 100%; margin: 0; padding: 3px 9px; border: 1px solid color-mix(in srgb, var(--mint) 45%, var(--line)); background: var(--mint-soft); font-size: 11.5px; line-height: 1.6; color: var(--mint); overflow-wrap: anywhere; }
.answered svg { flex: none; }
.card .complete { color: var(--mint); }
.draw-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-variant-numeric: tabular-nums; }
.rejected { font-size: 11.5px; color: var(--danger); }
.cells { margin-left: auto; display: inline-flex; gap: 3px; }
.cells i { width: 18px; height: 6px; border: 1px solid var(--line-strong); background: var(--bg-well); }
.cells .done { border-color: var(--mint); background: var(--mint); }
.cells .active { border-color: var(--accent); background: var(--accent); animation: cellBeat 1.2s var(--ease) infinite; }
.target:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@keyframes cellBeat { 50% { opacity: .3; } }
@media (hover: none) { .options .btn { min-height: 36px; } }
@media (prefers-reduced-motion: reduce) { .cells .active { animation: none; } }
</style>
