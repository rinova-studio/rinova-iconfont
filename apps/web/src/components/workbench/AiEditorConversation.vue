<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { PopoverRoot, PopoverContent, PopoverPortal, PopoverTrigger } from 'reka-ui';
import type { AiChoice } from '@rinova/shared';
import type { TurnBlock } from '../../api/ai';
import type { ContextMeter } from './ai-context';
import AiContextDock from './AiContextDock.vue';
import AiTurnBody from './AiTurnBody.vue';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';
import {
  conversationScroll,
  revisionTitle,
  render,
  sendsMessage,
  type ChatTurn,
  type Revision,
  type TimelineEntry,
  type Workspace,
} from './ai-canvas';

const props = withDefaults(
  defineProps<{
    subject?: Workspace;
    subjectName?: string;
    preTurns?: ChatTurn[];
    meter: ContextMeter;
    model?: AiChoice;
    effort: string;
    compressed: boolean;
    // 发送前就能确定放不下。此时只展开说明，不发出请求。
    overLimit: boolean;
    pendingTopic?: string;
    pendingReference?: string;
    decision?: { id: string; options: string[] };
    activePrompt?: string;
    activeChoice?: boolean;
    liveBlocks?: TurnBlock[];
    liveInSubject?: boolean;
    hasProposal?: boolean;
    previewVersion?: number;
    editing: boolean;
    version: number;
    comparing?: number;
    busy: boolean;
    blocked: boolean;
    // 正在看历史对比或原图。只暂停输入，历史操作照常可用。
    paused: boolean;
    canSend: boolean;
    region: boolean;
    elapsed: number;
    sendLabel: string;
    stopLabel: string;
    concept: string;
  }>(),
  {
    preTurns: () => [],
    activePrompt: '',
    liveBlocks: () => [],
    liveInSubject: false,
    hasProposal: false,
  },
);
const draft = defineModel<string>({ required: true });
const emit = defineEmits<{
  send: [];
  answer: [id: string, value: string];
  stop: [];
  compare: [id: number];
  restore: [id: number];
}>();
const resolvedSubjectName = computed(
  () =>
    props.subjectName?.trim() ||
    props.subject?.candidate.name.trim() ||
    props.subject?.initialName ||
    props.subject?.candidate.suggestedSlug ||
    '',
);
const topic = computed(() =>
  props.subject
    ? (props.editing ? '编辑 · ' : '创作 · ') + resolvedSubjectName.value
    : '图标创作',
);
// 手机输入框只有一行，提示语要能完整显示。
const narrow = ref(false);
const placeholder = computed(() => {
  if (!props.subject) return narrow.value ? '描述图标，或直接聊天…' : '自由聊天交流，或描述要生成的单色/彩色图标…';
  if (props.hasProposal) {
    return narrow.value ? '继续讨论或修改 V' + props.previewVersion + '…'
      : '继续讨论，或基于待确认的 V' + props.previewVersion + ' 修改…';
  }
  if (props.region) return '描述选区内要修改的内容';
  return narrow.value ? '继续聊，或描述怎么改 V' + props.version + '…'
    : '自由聊天交流，或基于 V' + props.version + ' 继续修改、上色…';
});
const suggestions = computed(() =>
  props.region
    ? ['圆润选中轮廓', '调整选区配色']
    : props.subject
      ? ['简化轮廓', '加粗线条', '改为彩色配色']
      : ['线性图标', '彩色图标', '聊聊配色建议'],
);
type ResolvedTimelineEntry =
  | ChatTurn
  | {
      id: string;
      kind: 'revision';
      rev: Revision;
    };

const subjectEntries = computed<ResolvedTimelineEntry[]>(() => {
  if (!props.subject) return [];
  const raw: TimelineEntry[] = props.subject.entries?.length
    ? props.subject.entries
    : props.subject.versions.map((v) => ({
        id: `rev-${v.id}`,
        kind: 'revision' as const,
        versionId: v.id,
      }));
  const resolved: ResolvedTimelineEntry[] = [];
  for (const entry of raw) {
    if (entry.kind === 'chat') {
      resolved.push(entry);
    } else {
      const rev = props.subject.versions[entry.versionId - 1];
      if (rev) {
        resolved.push({ id: entry.id, kind: 'revision', rev });
      }
    }
  }
  return resolved;
});
function revisionText(v: Revision) {
  if (v.id === 1 && !props.editing) return v.reply || props.concept || '可以切换方案，或接着修改当前图标。';
  return v.reply || v.summary;
}
const showLiveTurn = computed(() => !props.liveInSubject &&
  Boolean(props.activePrompt && (props.busy || props.liveBlocks.length)));
function turnNote(turn: ChatTurn) {
  if (turn.reply) return turn.incomplete ? '（未完成）' : undefined;
  return turn.outcome === 'stopped' ? '已停止，未生效' : turn.outcome ? '未生效' : undefined;
}
// 按条目编号记住用户的展开选择，流式更新和换到历史记录后仍然有效。
const opened = ref(new Set<string>());
function toggleProcess(id: string) {
  if (!opened.value.delete(id)) opened.value.add(id);
}
const flow = ref<HTMLElement>(),
  content = ref<HTMLElement>(),
  composer = ref<HTMLElement>();
const field = ref<HTMLTextAreaElement>(),
  latest = ref<HTMLButtonElement>();
const reading = ref(false);
const scroll = conversationScroll();
const started = computed(() => !!props.subject || props.preTurns.length > 0 || showLiveTurn.value);
function layout(latestRequested = false) {
  const el = flow.value;
  reading.value = scroll.update(el, latestRequested, started.value);
  if (!reading.value && document.activeElement === latest.value) el?.focus({ preventScroll: true });
}
function toEnd() {
  layout(true);
}
watch(() => props.busy, busy => layout(busy), { flush: 'post' });
watch(
  () => props.subject?.candidate.id,
  (id, last) => {
    if (last || !id) void nextTick(toEnd);
  },
);
watch(
  [
    () => props.liveBlocks,
    () => props.activePrompt,
    () => props.decision?.id,
    () => props.preTurns.length,
    () => props.subject?.entries.length,
  ],
  () => layout(),
  { flush: 'post' },
);
function suggest(s: string) {
  const text = draft.value.trimEnd();
  draft.value = (text ? text + '，' : '') + s;
  field.value?.focus({ preventScroll: true });
}
function keydown(e: KeyboardEvent) {
  if (!sendsMessage(e)) return;
  e.preventDefault();
  if (!e.repeat) submit();
}
function submit() {
  if (props.busy) return;
  if (props.overLimit) contextOpen.value = true;
  else if (props.canSend) emit('send');
}
const contextOpen = ref(false);
const dock = ref<InstanceType<typeof AiContextDock>>();
defineExpose({
  showContext() { contextOpen.value = true; },
  // 供 Esc 逐层关闭。收起后焦点回到触发条。
  closeContext() {
    if (!contextOpen.value) return false;
    contextOpen.value = false;
    dock.value?.focus();
    return true;
  },
});
function viewport() {
  const v = window.visualViewport;
  const gap = v ? Math.max(0, window.innerHeight - v.height - v.offsetTop) : 0;
  const el = composer.value;
  if (!el) return;
  // 桌面输入栏在正常文档流中，手机按可视视口补偿软键盘。
  el.style.bottom = gap + 'px';
  inset.value = el.offsetHeight + gap;
}
const inset = defineModel<number>('inset', { required: true });
let observer: ResizeObserver;
let media: MediaQueryList;
function fit() { narrow.value = media.matches; }
onMounted(() => {
  media = window.matchMedia('(max-width: 760px)');
  media.addEventListener('change', fit);
  fit();
  observer = new ResizeObserver(() => {
    layout();
    viewport();
  });
  for (const node of [flow.value, content.value, composer.value]) if (node) observer.observe(node);
  window.visualViewport?.addEventListener('resize', viewport);
  window.visualViewport?.addEventListener('scroll', viewport);
  layout();
  viewport();
});
onBeforeUnmount(() => {
  observer.disconnect();
  media.removeEventListener('change', fit);
  window.visualViewport?.removeEventListener('resize', viewport);
  window.visualViewport?.removeEventListener('scroll', viewport);
});
const hintsOpen = ref(false);
</script>
<template>
  <aside class="talk">
    <div class="head">
      <div class="topic">
        <AppIcon name="sparkle" :size="19" /><b :title="topic">{{ topic }}</b>
        <button
          ref="latest"
          class="link"
          :class="{ hidden: !reading }"
          :disabled="!reading"
          @click="toEnd"
        >
          <AppIcon name="chevron-down" :size="14" />最新消息
        </button>
        <slot name="actions" />
      </div>
      <slot name="identity" />
    </div>
    <div
      ref="flow" class="flow" tabindex="0" aria-label="对话历史"
      @wheel.passive="scroll.interact" @touchmove.passive="scroll.interact"
      @pointerdown="scroll.interact" @keydown="scroll.interact" @focusin="scroll.interact"
      @scroll.passive="layout()" @scrollend="scroll.endInteraction"
    >
      <div ref="content" class="messages">
        <slot name="intro" />
        <article v-for="turn in preTurns" :key="turn.id" data-testid="ai-chat-turn">
          <p class="mine"><span v-if="turn.choice" class="picked">已选</span>{{ turn.prompt }}</p>
          <AiTurnBody :blocks="turn.blocks" :text="turn.reply" :note="turnNote(turn)" :opened="opened" @toggle="toggleProcess" />
        </article>
        <template v-for="entry in subjectEntries" :key="entry.id">
          <article v-if="entry.kind === 'chat'" data-testid="ai-chat-turn">
            <p class="mine"><span v-if="entry.choice" class="picked">已选</span>{{ entry.prompt }}</p>
            <AiTurnBody :blocks="entry.blocks" :text="entry.reply" :note="turnNote(entry)" :opened="opened" @toggle="toggleProcess" />
          </article>
          <article v-else>
            <p v-if="entry.rev.prompt" class="mine"><span v-if="entry.rev.choice" class="picked">已选</span>{{ entry.rev.prompt }}</p>
            <AiTurnBody :blocks="entry.rev.blocks" :text="revisionText(entry.rev)"
              :concept="entry.rev.id === 1 && !editing ? concept : undefined"
              :streaming="busy && liveInSubject" :opened="opened" @toggle="toggleProcess" />
            <div
              class="ver"
              :class="{ marked: entry.rev.id === version || entry.rev.id === comparing }"
            >
              <button
                class="snapshot"
                :disabled="entry.rev.id === version || busy || blocked || hasProposal"
                :aria-label="
                  'V' + entry.rev.id + ' ' + (entry.rev.id === version ? '当前版本' : '与当前对比')
                "
                @click="emit('compare', entry.rev.id)"
              >
                <AiGlyph :svg="render(entry.rev.working)" :size="36" />
                <span
                  ><b :title="revisionTitle(entry.rev)"
                    >V{{ entry.rev.id }}　{{
                      entry.rev.id === 1
                        ? editing
                          ? '草稿副本'
                          : resolvedSubjectName + ' · 初稿'
                        : revisionTitle(entry.rev)
                    }}</b
                  >
                  <small
                    >{{ entry.rev.parent ? '基于 V' + entry.rev.parent : '起始版本'
                    }}{{
                      entry.rev.id === version
                        ? ' · 当前版本'
                        : entry.rev.id === comparing
                          ? ' · 对照中'
                          : ''
                    }}</small
                  >
                </span>
              </button>
              <AppIcon v-if="entry.rev.id === version" name="check" />
              <template v-else>
                <button
                  class="link"
                  :disabled="busy || blocked || hasProposal"
                  @click="emit('compare', entry.rev.id)"
                >
                  {{ entry.rev.id === comparing ? '收起' : '对比' }}
                </button>
                <button
                  class="link"
                  :disabled="busy || blocked || hasProposal"
                  @click="emit('restore', entry.rev.id)"
                >
                  回退
                </button>
              </template>
            </div>
          </article>
        </template>
        <article v-if="showLiveTurn" data-testid="ai-live-turn">
          <p class="mine"><span v-if="activeChoice" class="picked">已选</span>{{ activePrompt }}</p>
          <AiTurnBody :blocks="liveBlocks" :concept="subject ? undefined : concept" :streaming="busy" :opened="opened" @toggle="toggleProcess" />
        </article>
        <p v-if="decision && pendingTopic" class="pending-topic">待画 · {{ pendingTopic }}</p>
        <p v-if="decision && pendingReference" class="pending-topic">参考 · {{ pendingReference.slice(0, 100) }}{{ pendingReference.length > 100 ? '…' : '' }}</p>
        <div v-if="decision" :key="decision.id" role="group" aria-label="回答当前问题" class="decision">
          <button
            v-for="option in decision.options"
            :key="option"
            type="button"
            class="btn"
            :disabled="busy || blocked || paused"
            @click="emit('answer', decision.id, option)"
          >{{ option }}</button>
        </div>
        <slot name="feedback" />
      </div>
    </div>
    <slot name="diagnostics" />
    <div class="composer" ref="composer">
      <AiContextDock ref="dock" v-model:open="contextOpen" :meter="meter" :model="model?.displayName || model?.model"
        :effort="effort" :configured="!!model?.contextLimit" :reference="model?.contextReference"
        :compressed="compressed" :blocked="overLimit" :restartable="!editing && !!(subject || preTurns.length)" />
      <div class="write" :class="{ over: overLimit }">
        <textarea
          ref="field"
          v-model="draft"
          maxlength="400"
          :aria-label="subject ? '修改描述' : '图标描述'"
          :placeholder="placeholder"
          :readonly="blocked || paused"
          @keydown="keydown"
        />
        <div v-if="$slots.hints" class="hints"><slot name="hints" /></div>
        <div class="options">
          <PopoverRoot v-if="!$slots.hints" v-model:open="hintsOpen">
            <PopoverTrigger class="quick" aria-label="快捷建议" title="快捷建议">＋</PopoverTrigger>
            <PopoverPortal>
              <PopoverContent style="z-index: 140" side="top" align="start" :collision-padding="10" :side-offset="6"
                aria-label="快捷建议" @close-auto-focus.prevent>
                <div class="suggestions">
                  <button v-for="s in suggestions" :key="s"
                    :disabled="busy || blocked || paused || draft.length + s.length >= 400"
                    @click="hintsOpen = false; suggest(s)">{{ s }}</button>
                </div>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
          <slot name="options" />
          <button v-if="busy" class="send stopping" :aria-label="stopLabel" @click="emit('stop')">
            <span aria-hidden="true">■ {{ elapsed }}s</span> 停止
          </button>
          <button
            v-else
            class="send"
            :class="{ over: overLimit }"
            :aria-label="overLimit ? '超出模型容量，查看原因' : sendLabel"
            :title="overLimit ? '超出模型容量，暂不能发送' : sendLabel + ' · Enter 发送，Shift + Enter 换行'"
            :disabled="!canSend && !overLimit"
            @click="submit"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20V4M5 11l7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>
<style scoped>
.pending-topic { overflow-wrap: anywhere; color: var(--ink-2); margin-top: 8px; font-size: 12px; }
.decision {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 0 8px 25px;
}
.decision button {
  min-height: 40px;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--line);
}
.decision button:is(:hover, :focus-visible, :active) {
  border-color: var(--accent);
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.talk {
  --rail: 42px;
  --panel: 0px;
  grid-row: 1/-1;
  display: grid;
  width: calc(var(--side) + var(--rail) + var(--panel));
  grid-template-columns: minmax(0, 1fr) var(--rail) var(--panel);
  grid-template-rows: auto minmax(0, 1fr) 0 auto;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--line);
  background: var(--bg);
}
/* 消息、侧边按钮、诊断和输入分别占有网格轨道，展开时不覆盖交互区。 */
.head, .composer { grid-column: 1 / 3; min-width: 0; }
.head { grid-row: 1; border-bottom: 1px solid var(--line); }
.flow { grid-area: 2 / 1; min-width: 0; }
.composer { grid-row: 4; }
:slotted(.debug-toggle) { grid-area: 2 / 2 / 4 / 3; }
:slotted(.debug-panel) { grid-area: 3 / 1 / 4 / 2; }
.talk:has(.debug-panel) { grid-template-rows: auto minmax(0, 1fr) min(29%, 260px) auto; }
@container ai-studio (min-width: 1160px) {
  .talk:has(.debug-panel) {
    --panel: clamp(300px, 26cqi, 440px);
    grid-template-rows: auto minmax(0, 1fr) 0 auto;
  }
  :slotted(.debug-panel) { grid-area: 1 / 3 / -1 / 4; }
}
.topic,
.ver,
.snapshot,
.hints,
.options,
.link {
  display: flex;
  align-items: center;
  gap: 9px;
}
.topic {
  flex: none;
  padding: 14px 17px;
  font-size: 16px;
  background: linear-gradient(105deg, var(--accent-soft), var(--bg));
}
.topic b,
.snapshot b {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.topic b {
  flex: 1;
}
.topic svg,
.link,
.hints button {
  color: var(--accent);
  flex: none;
}
.link {
  padding: 4px;
  font-size: 12px;
  gap: 2px;
}
.hidden {
  visibility: hidden;
}
.flow {
  min-height: 0;
  overflow: auto;
  flex: 1;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  overflow-anchor: none;
}
.messages {
  padding: 0 18px 15px;
  overflow-wrap: anywhere;
  line-height: 1.65;
}
article {
  padding-top: 18px;
}
.mine,
.messages :deep(.mine) {
  background: var(--soft);
  border: 1px solid color-mix(in srgb, var(--accent) 26%, var(--line));
  margin: 0 0 10px auto;
  padding: 8px 13px;
  border-radius: 0;
  width: fit-content;
  white-space: pre-wrap;
  max-width: 90%;
  color: var(--ink);
  font-size: 14px;
}
.picked {
  margin-right: 7px; padding: 0 5px; border: 1px solid var(--line-strong); background: var(--bg);
  color: var(--ink-2); font-size: 11px;
}
.ver {
  border: 1px solid var(--line);
  border-radius: 0;
  padding: 7px 9px;
  margin-left: 22px;
  gap: 4px;
}
.marked {
  background: color-mix(in srgb, var(--soft) 68%, var(--bg));
  border-color: var(--accent);
  color: var(--accent);
}
.snapshot {
  flex: 1;
  text-align: left;
  min-width: 0;
}
.snapshot span {
  min-width: 0;
}
.snapshot b,
.snapshot small {
  display: block;
}
.snapshot small {
  font-size: 11px;
  color: var(--ink-2);
}
.snapshot:disabled {
  opacity: 1;
  cursor: default;
}
.snapshot :deep(.svg-glyph) {
  flex: none;
}
.composer {
  --pad: 12px 17px 14px;
  flex: none;
  box-shadow: 0 -5px 16px rgba(var(--shadow-rgb), 0.035);
  background: var(--bg);
}
.hints {
  font-size: 12px;
  min-height: 26px;
  flex-wrap: wrap;
}
.hints { padding: 0 10px 5px; }
.hints :slotted(button) { color: var(--accent); }
.quick {
  flex: 0 0 28px; height: 32px; padding: 0; color: var(--ink-2);
  display: grid; place-items: center; font-size: 21px;
}
.quick:is(:hover, [aria-expanded=true]), .suggestions button:hover { background: var(--bg-subtle); }
.suggestions {
  display: grid; padding: 5px;
  box-sizing: border-box; max-height: min(70dvh, var(--reka-popover-content-available-height, 70dvh));
  overflow: auto; overscroll-behavior: contain; color: var(--ink, #171c26); background-color: var(--bg, #fff);
  border: 1px solid var(--line);
  box-shadow: 0 8px 30px rgba(var(--shadow-rgb), .16);
  font-size: 13px; line-height: 1.6; overflow-wrap: anywhere;
}
.suggestions button { padding: 8px 12px; text-align: left; }
.write { margin: var(--pad); border: 1px solid var(--line-strong); background: var(--bg); }
.write:focus-within { border-color: var(--accent); }
.write.over { border-color: var(--danger); }
textarea {
  outline: none; display: block; width: 100%; min-width: 0; height: 76px; padding: 11px 13px 6px;
  border: 0; background: transparent; color: var(--ink);
  resize: none; font: inherit; font-size: 14px; line-height: 1.55;
}
.send {
  flex: none; display: grid; place-items: center; min-width: 32px; height: 32px;
  background: var(--accent); color: var(--button); font-weight: 600; margin-left: auto;
}
.send.over { background: var(--danger); }
.stopping { display: flex; gap: 5px; padding-inline: 8px; font-size: 12px; white-space: nowrap; }
.options { container: ai-options / inline-size; gap: 3px; min-width: 0; padding: 3px 7px 7px; }
@container ai-options (max-width: 320px) {
  .stopping span { display: none; }
  .quick { flex-basis: 24px; }
}
button:disabled {
  opacity: 0.48;
}
button:focus-visible,
.flow:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
@media (max-height: 870px) {
  .topic {
    padding: 9px 13px 9px 15px;
  }
  article {
    padding-top: 12px;
  }
  .composer {
    --pad: 9px 13px;
  }
  textarea {
    height: 58px;
  }
}
@media (max-width: 1150px) {
  .ver {
    margin-left: 0;
  }
  .topic {
    padding-right: 12px;
  }
  .messages {
    padding-inline: 12px;
  }
  .write {
    margin-inline: 12px;
  }
}
@media (max-width: 760px) {
  .talk {
    width: 100%;
    flex: 1;
    min-height: 0;
    border-right: 0;
  }
  .flow {
    flex: 1;
    min-height: 0;
    border-bottom: 0;
  }
  .composer {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 12;
    --pad: 8px 12px calc(8px + env(safe-area-inset-bottom));
  }
  .topic {
    padding: 8px 12px;
    font-size: 14px;
  }
  textarea {
    height: 44px;
    min-height: 44px;
    padding: 10px 12px 8px;
    font-size: 16px;
    line-height: 1.4;
  }
}
@media (max-width: 360px) {
  .messages {
    padding-inline: 8px;
  }
  .write {
    margin-inline: 8px;
  }
  .ver {
    padding: 5px;
  }
  .snapshot {
    gap: 6px;
  }
  .topic {
    padding-right: 8px;
    gap: 4px;
  }
}
</style>
