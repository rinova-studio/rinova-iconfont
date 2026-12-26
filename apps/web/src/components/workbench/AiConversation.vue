<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { PopoverRoot, PopoverContent, PopoverPortal, PopoverTrigger } from 'reka-ui';
import type { AiChoice, AiMemory } from '@rinova/shared';
import { tokenLabel, remainingLabel, usageLabel, contextMeter, type estimateContext } from './ai-context';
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

const AiMarkdown = defineAsyncComponent(() => import('./ai-markdown'));
const props = withDefaults(
  defineProps<{
    subject?: Workspace;
    subjectName?: string;
    preTurns?: ChatTurn[];
    contextMemory?: AiMemory;
    contextEstimate?: ReturnType<typeof estimateContext>;
    contextLimit?: number;
    contextReference?: AiChoice['contextReference'];
    pendingTopic?: string;
    pendingReference?: string;
    decision?: { id: string; options: string[] };
    activePrompt?: string;
    liveReasoning?: string;
    liveReply?: string;
    liveInSubject?: boolean;
    hasProposal?: boolean;
    previewVersion?: number;
    editing: boolean;
    version: number;
    comparing?: number;
    busy: boolean;
    blocked: boolean;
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
    liveReasoning: '',
    liveReply: '',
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
const placeholder = computed(() =>
  !props.subject
    ? '自由聊天交流，或描述要生成的单色/彩色图标…'
    : props.hasProposal
      ? '继续讨论，或基于待确认的 V' + props.previewVersion + ' 修改…'
    : props.region
      ? '描述选区内要修改的内容'
      : '自由聊天交流，或基于 V' + props.version + ' 继续修改、上色…',
);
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
function revisionBodyText(v: Revision): string {
  if (v.id === 1 && !props.editing) {
    if (v.reply) return v.reply;
    if (props.concept) return props.concept;
    return '可以切换方案，或接着修改当前图标。';
  }
  return v.reply || v.summary;
}
const showLiveTurn = computed(
  () =>
    !props.liveInSubject &&
    Boolean(
      props.activePrompt &&
        (props.busy || props.liveReasoning || props.liveReply),
    ),
);
const liveAnswerText = computed(() => props.liveReply || (!props.subject ? props.concept : ''));
const collapsedReasoning = ref(new Set<string>());
function isCollapsed(key: string): boolean {
  return collapsedReasoning.value.has(key);
}
function toggleReasoning(key: string) {
  const next = new Set(collapsedReasoning.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsedReasoning.value = next;
}
const flow = ref<HTMLElement>(),
  content = ref<HTMLElement>(),
  composer = ref<HTMLElement>();
const field = ref<HTMLTextAreaElement>(),
  latest = ref<HTMLButtonElement>();
const reading = ref(false);
const scroll = conversationScroll();
function layout(latestRequested = false) {
  const el = flow.value;
  reading.value = scroll.update(el, latestRequested);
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
    () => props.liveReasoning,
    () => props.liveReply,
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
  if (!e.repeat && props.canSend) emit('send');
}
function viewport() {
  const v = window.visualViewport;
  const gap = v ? Math.max(0, window.innerHeight - v.height - v.offsetTop) : 0;
  const el = composer.value;
  if (!el) return;
  // 桌面输入栏在正常文档流中，手机按可视视口补偿软键盘。
  el.style.bottom = gap + 'px';
  inset.value = el.offsetHeight + gap;
  const ring = el.querySelector('.context-ring');
  const box = field.value?.parentElement;
  if (ring && box) contextOffset.value = ring.getBoundingClientRect().top - box.getBoundingClientRect().top + 8;
}
const inset = defineModel<number>('inset', { required: true });
let observer: ResizeObserver;
onMounted(() => {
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
  window.visualViewport?.removeEventListener('resize', viewport);
  window.visualViewport?.removeEventListener('scroll', viewport);
});
const contextOpen = ref(false);
const contextOffset = ref(8);
function exact(value?: number) {
  return value == null ? '未知' : value.toLocaleString('zh-CN') + ' tokens';
}
const hintsOpen = ref(false);
const reference = computed(() => props.contextLimit ? undefined : props.contextReference);
const meter = computed(() => contextMeter(props.contextEstimate, props.contextLimit ?? reference.value?.context));
const capacityTitle = computed(() => {
  const ref = reference.value;
  const source = ref ? ['models.dev', ref.provider, ref.match === 'endpoint' ? '端点与模型 ID 匹配' : '原厂同名 ID 参考',
    ref.updated, ref.version, '标称容量，渠道实际上限未知'].filter(Boolean).join(' · ')
    : meter.value.total ? '部署配置' : '容量未知';
  return '预计已用 ' + exact(meter.value.used) + ' / ' + exact(meter.value.total) + ' · ' + source;
});
const breakdown = computed(() => [
  { name: '指令与工具', value: meter.value.instructions },
  { name: '对话', value: meter.value.conversation },
  { name: '预计剩余', value: meter.value.remaining },
]);
</script>
<template>
  <aside class="talk">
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
    <div
      ref="flow" class="flow" tabindex="0" aria-label="对话历史"
      @wheel.passive="scroll.interact" @touchmove.passive="scroll.interact"
      @pointerdown="scroll.interact" @keydown="scroll.interact" @focusin="scroll.interact"
      @scroll.passive="layout()" @scrollend="scroll.endInteraction"
    >
      <div ref="content" class="messages">
        <slot name="intro" />
        <article v-for="turn in preTurns" :key="turn.id" data-testid="ai-chat-turn">
          <p class="mine">{{ turn.prompt }}</p>
          <div
            v-if="turn.reasoning"
            class="reasoning-box"
            data-testid="ai-reasoning-summary"
          >
            <button
              type="button"
              class="reasoning-head"
              :aria-expanded="!isCollapsed(turn.id)"
              @click="toggleReasoning(turn.id)"
            >
              <span
                class="reasoning-chevron"
                :class="{ folded: isCollapsed(turn.id) }"
                aria-hidden="true"
                >▾</span
              >
              <span>推理摘要</span>
            </button>
            <div v-show="!isCollapsed(turn.id)" class="reasoning-content">{{ turn.reasoning }}</div>
          </div>
          <div class="answer">
            <AppIcon name="sparkle" :size="16" />
            <div class="answer-text"><AiMarkdown :text="turn.reply" /><small v-if="turn.incomplete">（未完成）</small></div>
          </div>
        </article>
        <template v-for="entry in subjectEntries" :key="entry.id">
          <article v-if="entry.kind === 'chat'" data-testid="ai-chat-turn">
            <p class="mine">{{ entry.prompt }}</p>
            <div
              v-if="entry.reasoning"
              class="reasoning-box"
              data-testid="ai-reasoning-summary"
            >
              <button
                type="button"
                class="reasoning-head"
                :aria-expanded="!isCollapsed(entry.id)"
                @click="toggleReasoning(entry.id)"
              >
                <span
                  class="reasoning-chevron"
                  :class="{ folded: isCollapsed(entry.id) }"
                  aria-hidden="true"
                  >▾</span
                >
                <span>推理摘要</span>
              </button>
              <div v-show="!isCollapsed(entry.id)" class="reasoning-content">
                {{ entry.reasoning }}
              </div>
            </div>
            <div class="answer">
              <AppIcon name="sparkle" :size="16" />
              <div class="answer-text"><AiMarkdown :text="entry.reply" /><small v-if="entry.incomplete">（未完成）</small></div>
            </div>
          </article>
          <article v-else>
            <p v-if="entry.rev.prompt" class="mine">{{ entry.rev.prompt }}</p>
            <div
              v-if="entry.rev.reasoning"
              class="reasoning-box"
              data-testid="ai-reasoning-summary"
            >
              <button
                type="button"
                class="reasoning-head"
                :aria-expanded="!isCollapsed(entry.id)"
                @click="toggleReasoning(entry.id)"
              >
                <span
                  class="reasoning-chevron"
                  :class="{ folded: isCollapsed(entry.id) }"
                  aria-hidden="true"
                  >▾</span
                >
                <span>推理摘要</span>
              </button>
              <div v-show="!isCollapsed(entry.id)" class="reasoning-content">
                {{ entry.rev.reasoning }}
              </div>
            </div>
            <div class="answer">
              <AppIcon name="sparkle" :size="16" />
              <div class="answer-text">
                <AiMarkdown
                  v-if="
                    entry.rev.id === 1 &&
                    !editing &&
                    entry.rev.reply &&
                    concept &&
                    concept !== entry.rev.reply
                  "
                  :text="concept"
                />
                <AiMarkdown :text="revisionBodyText(entry.rev)" :streaming="busy && liveInSubject" />
              </div>
            </div>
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
          <p class="mine">{{ activePrompt }}</p>
          <div
            v-if="liveReasoning"
            class="reasoning-box streaming"
            data-testid="ai-reasoning-summary"
          >
            <button
              type="button"
              class="reasoning-head"
              :aria-expanded="!isCollapsed('__live__')"
              @click="toggleReasoning('__live__')"
            >
              <span
                class="reasoning-chevron"
                :class="{ folded: isCollapsed('__live__') }"
                aria-hidden="true"
                >▾</span
              >
              <span>推理摘要</span>
            </button>
            <div v-show="!isCollapsed('__live__')" class="reasoning-content">
              {{ liveReasoning }}
            </div>
          </div>
          <div v-if="liveAnswerText" class="answer">
            <AppIcon name="sparkle" :size="16" />
            <div class="answer-text"><AiMarkdown :text="liveAnswerText" :streaming="busy" /></div>
          </div>
        </article>
        <p v-if="decision && pendingTopic" class="pending-topic">待画 · {{ pendingTopic }}</p>
        <p v-if="decision && pendingReference" class="pending-topic">参考 · {{ pendingReference.slice(0, 100) }}{{ pendingReference.length > 100 ? '…' : '' }}</p>
        <div v-if="decision" :key="decision.id" role="group" aria-label="回答当前问题" class="decision">
          <button
            v-for="option in decision.options"
            :key="option"
            type="button"
            class="btn"
            :disabled="busy || blocked || !!comparing"
            @click="emit('answer', decision.id, option)"
          >{{ option }}</button>
        </div>
        <slot name="feedback" />
      </div>
    </div>
    <slot name="diagnostics" />
    <div class="composer" ref="composer">
      <div class="write">
        <textarea
          ref="field"
          v-model="draft"
          maxlength="400"
          :aria-label="subject ? '修改描述' : '图标描述'"
          :placeholder="placeholder"
          :readonly="blocked || !!comparing"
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
                    :disabled="busy || blocked || !!comparing || draft.length + s.length >= 400"
                    @click="hintsOpen = false; suggest(s)">{{ s }}</button>
                </div>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
          <PopoverRoot v-model:open="contextOpen">
            <PopoverTrigger as-child>
              <button class="context-ring" type="button" aria-label="查看上下文用量和摘要"
                :title="meter.total == null ? '上下文容量未知，查看详情' : '上下文用量和摘要'" :data-tone="meter.tone">
                <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke-width="3">
                  <circle cx="12" cy="12" r="9.5" stroke="var(--line-strong)" />
                  <circle v-if="meter.ratio != null && meter.ratio > 0" class="context-arc" cx="12" cy="12" r="9.5"
                    stroke="currentColor" stroke-linecap="round" transform="rotate(-90 12 12)" pathLength="100"
                    stroke-dasharray="100" :stroke-dashoffset="100 * (1 - Math.min(1, meter.ratio))" />
                </svg>
              </button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent style="z-index: 140" side="top" :side-offset="contextOffset" :collision-padding="10"
                aria-label="上下文窗口">
                <section class="context-info">
                  <b>上下文窗口</b>
                  <div class="usage-line">
                    <strong>{{ usageLabel(meter.ratio) }}</strong>
                    <span :title="capacityTitle">{{ meter.used == null ? '未知' : '约 ' + tokenLabel(meter.used) }} / {{ tokenLabel(meter.total) }} tokens</span>
                  </div>
                  <div class="segments" aria-hidden="true">
                    <template v-if="meter.ratio != null">
                      <i v-for="row in breakdown" :key="row.name" :style="{ flexGrow: row.value }" />
                    </template>
                  </div>
                  <div v-for="row in breakdown" :key="row.name" class="legend">
                    <i aria-hidden="true" />{{ row.name }}<span :title="exact(row.value)">{{ row.name === '预计剩余' ? remainingLabel(row.value, meter.total) : tokenLabel(row.value) }}</span>
                  </div>
                  <footer v-if="contextMemory?.summary || contextMemory?.pins.length">
                    <details>
                      <summary>查看压缩摘要</summary>
                      <b>早期对话 · 第 1–{{ contextMemory.through }} 轮</b>
                      <p v-if="contextMemory.limited">部分历史未能完整概括，原始聊天仍可回看。</p>
                      <p v-if="contextMemory.fallback">本次摘要失败，已尽量保留用户原话。</p>
                      <p v-if="contextMemory.summary">{{ contextMemory.summary }}</p>
                      <p v-for="pin in contextMemory.pins" :key="pin.turn">第 {{ pin.turn }} 轮原话 · {{ pin.text }}</p>
                    </details>
                  </footer>
                </section>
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
            :aria-label="sendLabel"
            :title="sendLabel + ' · Enter 发送，Shift + Enter 换行'"
            :disabled="!canSend"
            @click="emit('send')"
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
.topic, .composer { grid-column: 1 / 3; min-width: 0; }
.topic { grid-row: 1; }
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
.answer,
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
  border-bottom: 1px solid var(--line);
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
.answer svg,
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
.answer {
  align-items: flex-start;
  margin-bottom: 9px;
}
.answer svg {
  margin-top: 3px;
}
.answer-text {
  white-space: pre-wrap;
  min-width: 0;
}
.answer-text :deep(.reply-markdown) {
  white-space: normal;
  overflow-wrap: anywhere;
}
.answer-text :deep(.reply-markdown :is(p, ul, ol, pre, blockquote)) {
  margin: 0 0 .55em;
}
.answer-text :deep(.reply-markdown :is(p, li)) { white-space: pre-wrap; }
.answer-text :deep(.reply-markdown :is(ul, ol)) { padding-left: 1.4em; }
.answer-text :deep(.reply-markdown ul) { list-style: disc; }
.answer-text :deep(.reply-markdown ol) { list-style: decimal; }
.answer-text :deep(.reply-markdown li > p) { margin: 0; }
.answer-text :deep(.reply-markdown code) { background: var(--soft); font-size: .92em; }
.answer-text :deep(.reply-markdown pre) {
  white-space: pre-wrap;
  background: var(--soft);
  padding: 10px;
}
.reasoning-box {
  margin: 0 0 10px 22px;
  border-left: 2px solid color-mix(in srgb, var(--accent) 45%, var(--line-strong));
  background: var(--bg-subtle);
  padding: 6px 10px 7px;
}
.reasoning-head {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
}
.reasoning-chevron {
  display: inline-block;
  font-size: 11px;
  line-height: 1;
  transition: transform 0.14s ease;
}
.reasoning-chevron.folded {
  transform: rotate(-90deg);
}
.reasoning-content {
  margin-top: 4px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-2);
  white-space: pre-wrap;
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
  flex: none;
  padding: 12px 17px 14px;
  box-shadow: 0 -5px 16px rgba(var(--shadow-rgb), 0.035);
  border-top: 1px solid var(--line);
  background: var(--bg);
}
.hints {
  font-size: 12px;
  min-height: 26px;
  flex-wrap: wrap;
}
.hints { padding: 0 10px 5px; }
.hints :slotted(button) { color: var(--accent); }
.context-ring, .quick {
  flex: 0 0 28px; height: 32px; padding: 0; color: var(--ink-2);
  display: grid; place-items: center; border-radius: 9px;
}
.quick { font-size: 21px; }
.context-ring { margin-left: auto; }
.context-ring[data-tone=normal] { color: var(--accent); }
.context-ring[data-tone=yellow] { color: #d4a420; }
.context-ring[data-tone=warning] { color: #d77770; }
.context-arc { transition: stroke-dashoffset 180ms ease-out; }
@media (prefers-reduced-motion: reduce) { .context-arc { transition: none; } }
:is(.context-ring,.quick):is(:hover,[aria-expanded=true]), .suggestions button:hover { background: var(--bg-subtle); }
.context-info, .suggestions {
  box-sizing: border-box; max-height: min(70dvh, var(--reka-popover-content-available-height, 70dvh));
  overflow: auto; overscroll-behavior: contain; color: var(--ink, #171c26); background-color: var(--bg, #fff);
  border: 1px solid var(--line); border-radius: 14px; padding: 14px;
  box-shadow: 0 8px 30px rgba(var(--shadow-rgb), .16);
  font-size: 13px; line-height: 1.6; overflow-wrap: anywhere;
}
.suggestions { display: grid; padding: 5px; }
.suggestions button { padding: 8px 12px; text-align: left; border-radius: 9px; }
.context-info { width: min(318px, 100vw - 24px, var(--reka-popover-content-available-width, 318px)); font-variant-numeric: tabular-nums; }
.context-info b, .usage-line span, .context-info footer { color: var(--ink-2); }
.usage-line, .legend, .segments { display: flex; align-items: center; gap: 8px; }
.usage-line { margin: 10px 0 7px; flex-wrap: wrap; }
.usage-line span, .legend span { margin-left: auto; }
.segments { height: 6px; gap: 0; border-radius: 6px; overflow: hidden; margin-bottom: 8px; background: var(--bg-subtle); }
.segments i { height: 100%; flex-basis: 0; }
.legend i { width: 8px; height: 8px; border-radius: 50%; }
.segments i:first-child, .legend:nth-of-type(3) i { background: var(--ink-2); }
.segments i:nth-child(2), .legend:nth-of-type(4) i { background: color-mix(in srgb, var(--ink-2) 55%, var(--bg)); }
.legend:nth-of-type(5) i { border: 1px solid var(--line-strong); }
.context-info footer { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 6px; font-size: 12px; }
.context-info p { margin: 3px 0; white-space: pre-wrap; }
.context-info summary { cursor: pointer; color: var(--accent); }
.write { border: 1px solid var(--line-strong); border-radius: 18px; background: var(--bg); }
.write:focus-within { border-color: var(--accent); }
textarea {
  outline: none; display: block; width: 100%; min-width: 0; height: 76px; padding: 11px 13px 6px;
  border: 0; border-radius: 18px; background: transparent; color: var(--ink);
  resize: none; font: inherit; font-size: 14px; line-height: 1.55;
}
.send {
  flex: none; display: grid; place-items: center; min-width: 32px; height: 32px;
  background: var(--accent); color: var(--button); border-radius: 20px; font-weight: 600;
}
.stopping { display: flex; gap: 5px; padding-inline: 8px; font-size: 12px; white-space: nowrap; }
.options { container: ai-options / inline-size; gap: 3px; min-width: 0; padding: 3px 7px 7px; }
@container ai-options (max-width: 320px) {
  .stopping span { display: none; }
  .context-ring, .quick { flex-basis: 24px; }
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
    padding: 9px 13px;
  }
  textarea {
    height: 58px;
  }
}
@media (max-width: 1150px) {
  .ver,
  .reasoning-box {
    margin-left: 0;
  }
  .topic {
    padding-right: 12px;
  }
  .messages,
  .composer {
    padding-inline: 12px;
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
    padding: 8px 12px calc(8px + env(safe-area-inset-bottom));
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
  .composer,
  .messages {
    padding-inline: 8px;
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
