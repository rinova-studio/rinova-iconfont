<script setup lang="ts">
import type { AiConversationIcon, AiConversationMessage } from '@rinova/shared';
import { computed } from 'vue';
import { formatClock, formatDateTime } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';
import AiIconPeek from './AiIconPeek.vue';
import AiProcessItem from './AiProcessItem.vue';
import AiReplyText from './AiReplyText.vue';
import AiTimelineIconCard from './AiTimelineIconCard.vue';
import AiTurnDecision from './AiTurnDecision.vue';
import { drawNote, drawState, failureText, textParts, turnBlocks } from './ai-timeline';
import type { AiStudio } from './use-ai-studio';

// 时间线上的一条消息：用户靠右，AI 靠左，入稿记录居中。
const props = defineProps<{
  studio: AiStudio;
  message: AiConversationMessage;
  // 这条回复画出的图标，包括由它们得到的手调副本。
  strip: readonly AiConversationIcon[];
  // 正由本页处理，过程和正文随数据流更新。
  live: boolean;
  flash: boolean;
  locked: boolean;
  opened: Set<string>;
}>();
const emit = defineEmits<{
  focus: [id: string];
  locate: [id: string];
  compare: [id: string];
  toggle: [id: string];
  reselect: [];
}>();

const find = (id: string | null) => props.studio.icons.find(icon => icon.id === id);
const parts = computed(() => textParts(props.message.content, props.message.refs)
  .map(part => (part.type === 'text' ? { text: part.text } : { mention: '@' + part.name + '#' + part.code, icon: find(part.iconId) })));
const early = (icon: AiConversationIcon) => icon.turn <= props.studio.memory.through;

const blocks = computed(() => turnBlocks(props.message, props.live ? props.studio.live : []));
const draw = computed(() => drawState(props.message, props.studio.icons));
const refining = computed(() => props.studio.messages.some(item => item.turn === props.message.turn && item.region));
const outcome = computed(() => drawNote(props.message, props.studio.icons, refining.value));
// 数量不足在进度卡里说明，其余原因单独写出来。
const failure = computed(() => {
  const { status, error, blocks: saved } = props.message;
  if (status === 'failed' && !(draw.value && error === 'incomplete')) return failureText(props.message);
  if (status !== 'stopped' || draw.value) return '';
  return saved?.length ? '已停止，后面的内容没有写完。' : '已停止，没有生成内容。';
});
</script>
<template>
  <p v-if="message.role === 'system'" class="tl-node is-system" data-testid="ai-system-message">
    <AppIcon name="check" :size="12" /><span>{{ message.content }}</span><time>{{ formatClock(message.createdAt) }}</time>
  </p>
  <article v-else-if="message.role === 'user'" class="tl-node is-user" data-testid="ai-user-message">
    <p class="meta"><span>第 {{ message.turn }} 轮</span><time :title="formatDateTime(message.createdAt)">{{ formatClock(message.createdAt) }}</time><b>你</b></p>
    <div class="tl-bubble">
      <p v-if="message.region" class="context">局部精修 {{ message.refs?.map(item => '#' + item.code).join('、') }} · 选区 {{ message.region.width }} × {{ message.region.height }}</p>
      <template v-for="(part, i) in parts" :key="i">
        <AiIconPeek v-if="part.icon" :icon="part.icon" :dark="studio.dark" hint="点击定位到这个图标">
          <button type="button" class="inline-ref" :class="{ early: early(part.icon) }" data-testid="ai-inline-ref"
            @click="emit('locate', part.icon.id)"><AiGlyph :svg="part.icon.svg" :size="13" />{{ part.mention }}</button>
        </AiIconPeek>
        <span v-else-if="part.mention" class="inline-ref lost" title="这个图标暂时无法读取">{{ part.mention }}</span>
        <template v-else>{{ part.text }}</template>
      </template>
      <p v-if="message.style || message.reference" class="context extra">
        <span v-if="message.reference">参考 · {{ message.reference.name }}</span><span v-if="message.style">风格 · {{ message.style }}</span>
      </p>
    </div>
  </article>
  <article v-else class="tl-node is-ai" :class="{ 'is-flash': flash }" data-testid="ai-reply">
    <p class="meta"><b>AI 设计师</b><time :title="formatDateTime(message.createdAt)">{{ formatClock(message.createdAt) }}</time></p>
    <template v-for="(block, i) in blocks" :key="block.id">
      <AiProcessItem v-if="block.type === 'process'" :id="block.id" :process="block.process" :since="block.since"
        :open="opened.has(block.id)" @toggle="emit('toggle', block.id)" />
      <AiReplyText v-else class="tl-bubble" :text="block.text" :streaming="live && i === blocks.length - 1" />
    </template>
    <p v-if="outcome" class="tl-bubble">{{ outcome }}</p>
    <div v-if="failure" class="failure" :class="{ stopped: message.status === 'stopped' }">
      <span>{{ failure }}</span>
      <button v-if="message.resumable && !draw" type="button" class="btn btn-xs" :disabled="!studio.ready" @click="studio.resume(message.id)">重试</button>
    </div>
    <AiTurnDecision :message="message" :icons="studio.icons" :working="live" :ready="studio.ready"
      @count="studio.answer({ kind: 'count', messageId: message.id, count: $event })"
      @source="studio.answer({ kind: 'source', messageId: message.id, iconId: $event })"
      @option="studio.answer({ kind: 'option', messageId: message.id, option: $event })"
      @resume="studio.resume(message.id)" @stop="studio.stop()" @reselect="emit('reselect')" />
    <div v-if="strip.length" class="tl-strip">
      <AiTimelineIconCard v-for="icon in strip" :key="icon.id" :icon="icon" :locked="locked" :focused="icon.id === studio.view.focusId"
        :compared="studio.view.compareIds.includes(icon.id)" :picked="studio.view.pickIds.includes(icon.id)"
        @focus="emit('focus', icon.id)" @compare="emit('compare', icon.id)" @pick="studio.togglePick(icon.id)" />
    </div>
    <p v-if="live" class="phase"><i aria-hidden="true" />{{ studio.request.phase }}<span class="mono">{{ studio.request.elapsed }}s</span></p>
    <p v-else-if="message.status === 'running'" class="phase"><i aria-hidden="true" />正在其他页面处理，内容会自动更新</p>
  </article>
</template>
<style scoped>
.tl-node { display: flex; flex-direction: column; gap: 9px; min-width: 0; margin: 0; }
.tl-node > * { min-width: 0; max-width: 100%; }
.is-user { align-items: flex-end; }
.is-ai { align-items: flex-start; }
.is-flash { animation: nodeFlash 850ms var(--ease); }
.is-system {
  flex-direction: row; align-items: center; align-self: center; gap: 7px; max-width: min(100%, 620px); padding: 5px 12px;
  border: 1px solid color-mix(in srgb, var(--mint) 45%, var(--line)); background: var(--mint-soft); font-size: 11.5px; line-height: 1.6; color: var(--mint);
}
.is-system svg, .is-system time { flex: none; }
.is-system span { overflow-wrap: anywhere; }
time { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.is-system time { font-size: 10.5px; }
.meta { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 11px; line-height: 1.4; color: var(--ink-2); font-variant-numeric: tabular-nums; }
.meta b { font-weight: 600; color: var(--ink); }
.tl-bubble { margin: 0; padding: 10px 14px; border: 1px solid var(--line); background: var(--bg-subtle); font-size: 13.5px; line-height: 1.65; color: var(--ink); overflow-wrap: anywhere; }
.is-ai .tl-bubble { max-width: min(88%, 68ch); }
.is-user .tl-bubble { max-width: min(76%, 600px); border-color: color-mix(in srgb, var(--accent) 34%, var(--line)); background: var(--soft); line-height: 1.62; white-space: pre-wrap; }
.context { margin: 0; display: flex; flex-wrap: wrap; gap: 0 12px; font-size: 11.5px; color: var(--ink-2); white-space: normal; }
.extra { margin-top: 6px; padding-top: 5px; border-top: 1px solid color-mix(in srgb, var(--accent) 20%, var(--line)); }
.inline-ref {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%; margin: 0 1px; padding: 0 5px; vertical-align: baseline; text-align: left;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); background: var(--bg); color: var(--accent); font: 12px/1.6 var(--mono); overflow-wrap: anywhere;
}
.inline-ref :deep(.svg-glyph) { flex: none; background: var(--specimen-bg, none); color: var(--specimen-ink, var(--ink)); box-shadow: 0 0 0 2px var(--specimen-bg, transparent); }
button.inline-ref:hover { border-color: var(--accent); background: var(--bg-well); }
.inline-ref.early { border-color: var(--warn); }
.inline-ref.lost { border-color: var(--danger); color: var(--danger); }
.inline-ref:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.is-ai :deep(.process) { width: min(100%, 620px); margin: 0; }
.failure {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 10px; border-left: 3px solid var(--danger);
  background: var(--danger-soft); font-size: 12px; line-height: 1.6; color: var(--ink);
}
.failure.stopped { border-color: var(--warn); background: var(--warn-soft); }
.tl-strip { width: 100%; display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 10px; }
.phase { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 12px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
.phase i { width: 7px; height: 7px; background: var(--accent); animation: phaseBeat 1.2s var(--ease) infinite; }
.phase .mono { font-size: 11px; color: var(--ink-3); }
@keyframes phaseBeat { 50% { opacity: .3; } }
@keyframes nodeFlash { 0%, 55% { background: var(--soft); box-shadow: 0 0 0 8px var(--soft); } }
@media (max-width: 820px) {
  .is-user .tl-bubble { max-width: 88%; }
  .is-ai .tl-bubble { max-width: 94%; }
  .tl-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .phase i { animation: none; }
  .is-flash { animation-duration: .01ms; }
}
</style>
