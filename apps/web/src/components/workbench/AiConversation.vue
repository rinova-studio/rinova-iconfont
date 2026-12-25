<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';
import { atLatest, render, sendsMessage, type Workspace } from './ai-canvas';

const props = defineProps<{
  subject?: Workspace;
  subjectName?: string;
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
}>();
const draft = defineModel<string>({ required: true });
const emit = defineEmits<{
  send: [];
  stop: [];
  compare: [id: number];
  restore: [id: number];
}>();
const resolvedSubjectName = computed(
  () => props.subjectName?.trim() || props.subject?.candidate.name.trim() || props.subject?.initialName || props.subject?.candidate.suggestedSlug || '',
);
const topic = computed(() =>
  props.subject
    ? (props.editing ? '编辑 · ' : '创作 · ') + resolvedSubjectName.value
    : '图标创作',
);
const placeholder = computed(() =>
  !props.subject
    ? '描述用途、轮廓和希望保留的细节'
    : props.region
      ? '描述选区内要修改的内容'
      : '基于 V' + props.version + ' 继续修改…',
);
const suggestions = computed(() =>
  props.region
    ? ['圆润选中轮廓', '简化选区细节']
    : props.subject
      ? ['简化轮廓', '加粗线条']
      : ['线性图标', '实心剪影'],
);
const flow = ref<HTMLElement>(),
  content = ref<HTMLElement>(),
  composer = ref<HTMLElement>();
const field = ref<HTMLTextAreaElement>(),
  latest = ref<HTMLButtonElement>();
const reading = ref(false);
function onScroll() {
  const el = flow.value;
  if (!el?.clientHeight) return;
  reading.value = !atLatest(el);
  if (!reading.value && document.activeElement === latest.value) el.focus({ preventScroll: true });
}
function layout() {
  const el = flow.value;
  if (!el?.clientHeight) return;
  if (!reading.value) el.scrollTop = el.scrollHeight;
  onScroll();
}
function toEnd() {
  reading.value = false;
  layout();
}
watch(
  () => props.subject?.candidate.id,
  (id, last) => {
    if (last || !id) void nextTick(toEnd);
  },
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
    <div ref="flow" class="flow" tabindex="0" aria-label="对话历史" @scroll.passive="onScroll">
      <div ref="content" class="messages">
        <slot name="intro" />
        <article v-for="v in subject?.versions" :key="v.id">
          <p v-if="v.prompt" class="mine">{{ v.prompt }}</p>
          <div class="answer">
            <AppIcon name="sparkle" :size="16" />
            <div>
              <p v-if="v.id === 1 && concept">{{ concept }}</p>
              {{ v.id === 1 && !editing ? '可以切换方案，或接着修改当前图标。' : v.summary }}
            </div>
          </div>
          <div class="ver" :class="{ marked: v.id === version || v.id === comparing }">
            <button
              class="snapshot"
              :disabled="v.id === version || busy || blocked"
              :aria-label="'V' + v.id + ' ' + (v.id === version ? '当前版本' : '与当前对比')"
              @click="emit('compare', v.id)"
            >
              <AiGlyph :svg="render(v.working)" :size="36" />
              <span
                ><b
                  >V{{ v.id }}　{{
                    v.id === 1
                      ? editing
                        ? '草稿副本'
                        : resolvedSubjectName + ' · 初稿'
                      : v.prompt
                  }}</b
                >
                <small
                  >{{ v.parent ? '基于 V' + v.parent : '起始版本'
                  }}{{
                    v.id === version ? ' · 当前版本' : v.id === comparing ? ' · 对照中' : ''
                  }}</small
                >
              </span>
            </button>
            <AppIcon v-if="v.id === version" name="check" />
            <template v-else>
              <button class="link" :disabled="busy || blocked" @click="emit('compare', v.id)">
                {{ v.id === comparing ? '收起' : '对比' }}
              </button>
              <button class="link" :disabled="busy || blocked" @click="emit('restore', v.id)">
                回退
              </button>
            </template>
          </div>
        </article>
        <slot name="feedback" />
      </div>
    </div>
    <div class="composer" ref="composer">
      <slot name="quantity" />
      <div class="hints">
        <slot name="hints">
          <button
            v-for="s in suggestions"
            :key="s"
            :disabled="busy || blocked || !!comparing || draft.length + s.length >= 400"
            @click="suggest(s)"
          >
            ＋ {{ s }}
          </button>
        </slot>
      </div>
      <div class="write">
        <textarea
          ref="field"
          v-model="draft"
          maxlength="400"
          :aria-label="subject ? '修改描述' : '图标描述'"
          :placeholder="placeholder"
          :readonly="busy || blocked || !!comparing"
          @keydown="keydown"
        />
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
      <div class="options"><slot name="options" /></div>
    </div>
  </aside>
</template>
<style scoped>
.talk {
  grid-row: 1/-1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--line);
  background: var(--bg);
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
}
.hints button {
  padding: 4px 10px;
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: 0;
}
.write {
  position: relative;
  display: flex;
  margin: 9px 0;
}
textarea {
  width: 100%;
  height: 76px;
  padding: 10px 50px 9px 11px;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--bg);
  color: var(--ink);
  resize: none;
  font: inherit;
  font-size: 14px;
  line-height: 1.55;
}
textarea:focus {
  border-color: var(--accent);
}
textarea:read-only {
  padding-right: 100px;
}
.send {
  display: grid;
  place-items: center;
  position: absolute;
  right: 8px;
  bottom: 8px;
  min-width: 32px;
  height: 32px;
  background: var(--accent);
  color: var(--button);
  border-radius: 0;
  font-weight: 600;
}
.stopping {
  display: flex;
  gap: 6px;
  padding-inline: 8px;
  font-size: 12px;
}
.options {
  justify-content: space-between;
}
button:disabled {
  opacity: 0.48;
}
button:focus-visible,
textarea:focus-visible,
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
  .write {
    margin: 7px 0;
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
  .messages,
  .composer {
    padding-inline: 12px;
  }
}
@media (max-width: 760px) {
  .talk {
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
  .write {
    margin: 6px 0;
  }
  textarea {
    height: 44px;
    min-height: 44px;
    padding: 10px 46px 8px 10px;
    font-size: 16px;
    line-height: 1.4;
  }
  .send {
    right: 6px;
    bottom: 6px;
    min-width: 32px;
    height: 32px;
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
