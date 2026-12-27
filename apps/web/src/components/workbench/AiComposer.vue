<script setup lang="ts">
import { AI_PROMPT_MAX, type AiConversationIcon } from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import RSelect from '../base/RSelect.vue';
import AiModelPicker from '../AiModelPicker.vue';
import AiAtMentionPopover from './AiAtMentionPopover.vue';
import AiIconPeek from './AiIconPeek.vue';
import { sendsMessage } from './ai-canvas';
import { appendMention, insertMention, mentionQuery, mentionRefs, searchIcons, textParts } from './ai-timeline';
import { effortOptions } from './reasoning-effort';
import type { AiStudio } from './use-ai-studio';

// over 表示发送前就能确定放不下，此时只展开上下文说明。
const props = defineProps<{ studio: AiStudio; over: boolean }>();
const emit = defineEmits<{ blocked: [] }>();
const field = ref<HTMLTextAreaElement>();
const request = computed(() => props.studio.request);

const sendable = computed(() => props.studio.ready && !!props.studio.draft.trim());
function submit() {
  if (props.over) emit('blocked');
  else if (sendable.value) void props.studio.send();
}

// @ 检索跟随光标。按 Esc 收起后，同一处引用不再弹出。
const caret = ref(0);
const focused = ref(false);
const active = ref(0);
const dismissed = ref(false);
const query = computed(() => (focused.value ? mentionQuery(props.studio.draft, caret.value, props.studio.icons) : undefined));
const found = computed(() => (query.value === undefined ? [] : searchIcons(props.studio.icons, query.value, props.studio.memory.through)));
const mentioning = computed(() => query.value !== undefined && !dismissed.value && !props.studio.archived);
watch(query, (value, last) => {
  active.value = 0;
  if (value === undefined || last === undefined) dismissed.value = false;
});
function track() {
  caret.value = field.value?.selectionStart ?? 0;
  shown.value = field.value?.value ?? '';
}
function place(text: string, at: number) {
  props.studio.draft = text;
  void nextTick(() => {
    field.value?.focus({ preventScroll: true });
    field.value?.setSelectionRange(at, at);
    track();
  });
}
function pick(icon: AiConversationIcon) {
  const next = insertMention(props.studio.draft, caret.value, icon);
  place(next.text, next.caret);
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  if (mentioning.value) {
    if (event.key === 'Escape') {
      dismissed.value = true;
      event.preventDefault();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && found.value.length) {
      active.value = (active.value + step + found.value.length) % found.value.length;
      event.preventDefault();
      return;
    }
    const icon = found.value[active.value];
    if (icon && !event.shiftKey && (event.key === 'Enter' || event.key === 'Tab')) {
      pick(icon);
      event.preventDefault();
      return;
    }
  }
  if (!sendsMessage(event)) return;
  event.preventDefault();
  if (!event.repeat) submit();
}

// 输入框不能单独给一段文字上色，由排版相同的一层盖在上面染色。组字时 v-model 不更新，所以按框里实际显示的文字排版。
const shown = ref('');
const tint = ref<HTMLElement>();
// 只给对话里找得到的引用上色。
const parts = computed(() => textParts(shown.value, mentionRefs(shown.value, props.studio.icons).filter(ref => ref.iconId)));
const marked = computed(() => parts.value.some(part => part.type === 'mention'));
function align() {
  if (tint.value && field.value) tint.value.scrollTop = field.value.scrollTop;
  aim();
}
watch(parts, align, { flush: 'post' });

// 引用在输入框里不是独立元素，悬停时按染色层里的位置判断指着哪一个。
const peek = shallowRef<{ icon: AiConversationIcon; anchor: { getBoundingClientRect: () => DOMRect } }>();
let aimed: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
function markAt({ clientX: x, clientY: y }: PointerEvent) {
  for (const mark of tint.value?.querySelectorAll('mark') ?? []) {
    const box = [...mark.getClientRects()].find(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
    if (box) return { mark, box };
  }
}
function aim(event?: PointerEvent) {
  const hit = event && event.pointerType !== 'touch' && !event.buttons && !mentioning.value ? markAt(event) : undefined;
  if (hit?.mark === aimed) return;
  aimed = hit?.mark;
  clearTimeout(timer);
  peek.value = undefined;
  const icon = hit && props.studio.icons.find(item => item.id === hit.mark.dataset.icon);
  if (icon) timer = setTimeout(() => { peek.value = { icon, anchor: { getBoundingClientRect: () => hit.box } }; }, 150);
}
onBeforeUnmount(() => clearTimeout(timer));

// 随内容增高，超过上限后在框内滚动。
function grow() {
  const el = field.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}
watch(() => props.studio.draft, draft => {
  shown.value = draft;
  void nextTick(() => {
    grow();
    if (document.activeElement === field.value) track();
  });
}, { immediate: true });

const placeholder = computed(() => (props.studio.archived ? '这段对话已归档，恢复后可以继续' : '描述想画的图标，输入 @ 引用历史图标…'));
const full = computed(() => props.studio.draft.length >= AI_PROMPT_MAX - 40);
defineExpose({
  focus: () => field.value?.focus({ preventScroll: true }),
  // 引用追加在末尾，不打断用户正在写的位置。
  mention(icon: AiConversationIcon) {
    const text = appendMention(props.studio.draft, icon);
    if (text === props.studio.draft) return false;
    place(text, text.length);
    return true;
  },
  // 直接打开检索，等用户选一个图标。
  search() {
    const text = props.studio.draft + (/(^|\s)$/.test(props.studio.draft) ? '@' : ' @');
    if (text.length <= AI_PROMPT_MAX) place(text, text.length);
  },
});
</script>
<template>
  <div class="composer-box" data-testid="ai-composer">
    <AiAtMentionPopover v-if="mentioning" :icons="found" :query="query ?? ''" :active="active" :through="studio.memory.through"
      @pick="pick" @hover="active = $event" />
    <div class="composer-input-wrap" :class="{ 'is-over': over }">
      <div class="composer-field">
        <textarea ref="field" v-model="studio.draft" rows="2" :maxlength="AI_PROMPT_MAX" :placeholder="placeholder" :readonly="studio.archived"
          aria-label="对话内容" aria-autocomplete="list" :aria-controls="mentioning ? 'ai-mention-list' : undefined"
          :aria-activedescendant="mentioning && found.length ? 'ai-mention-' + active : undefined" data-testid="ai-composer-input"
          @keydown="keydown" @input="track" @click="track" @keyup="track" @focus="focused = true; track()" @blur="focused = false"
          @scroll="align" @pointermove="aim" @pointerleave="aim()" />
        <!-- 末尾的零宽空格让结尾的换行也占一行，与输入框一致。 -->
        <div v-if="marked" ref="tint" class="tint" aria-hidden="true"><template v-for="(part, i) in parts" :key="i"><mark v-if="part.type === 'mention'" :data-icon="part.iconId">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template>&#8203;</div>
      </div>
      <AiIconPeek v-if="peek" :icon="peek.icon" :dark="studio.dark" :anchor="peek.anchor" @close="peek = undefined" />
      <div class="composer-toolbar">
        <span v-if="full" class="count mono">{{ studio.draft.length }}/{{ AI_PROMPT_MAX }}</span>
        <div class="model">
          <AiModelPicker :model-value="request.key" :models="request.models" :default-key="request.status?.defaultKey"
            :disabled="!!studio.turnId || request.loading" @update:model-value="request.choose" />
        </div>
        <div class="effort" title="推理强度。请按模型文档选择，服务商可能忽略设置，平台无法确认是否生效。">
          <RSelect :model-value="request.effort" :options="effortOptions()" size="sm" aria-label="推理强度"
            :disabled="!!studio.turnId || request.loading || !request.model" @change="request.setEffort" />
        </div>
        <button v-if="studio.working" type="button" class="send stop" aria-label="停止" data-testid="ai-stop" @click="studio.stop()"><i aria-hidden="true" />停止</button>
        <button v-else type="button" class="send" :class="{ over }" :disabled="!over && !sendable" data-testid="ai-send"
          :title="over ? '超出模型容量，查看原因' : '发送 · Enter 发送，Shift + Enter 换行'" @click="submit">{{ over ? '已阻断' : '发送' }}</button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.composer-box { position: relative; flex: none; padding: 10px 14px calc(12px + env(safe-area-inset-bottom)); background: var(--bg); }
.composer-input-wrap { position: relative; border: 1px solid var(--line-strong); background: var(--bg); transition: border-color .14s var(--ease); }
.composer-input-wrap:focus-within { border-color: var(--accent); }
.composer-input-wrap.is-over { border-color: var(--danger); }
.composer-field { position: relative; isolation: isolate; background: var(--bg); }
textarea, .tint { padding: 9px 12px 4px; overflow: hidden auto; font: inherit; font-size: 13.5px; line-height: 1.6; scrollbar-width: thin; }
textarea { display: block; width: 100%; min-height: 52px; max-height: 168px; border: 0; outline: none; resize: none; background: transparent; color: var(--ink); }
textarea::placeholder { color: var(--ink-3); }
/* 只给下面的深色字换颜色，底色、光标、选区和输入法下划线都照常显示。夜间是浅色字，反过来混合。 */
.tint { position: absolute; inset: 0; pointer-events: none; user-select: none; white-space: pre-wrap; overflow-wrap: break-word; color: transparent; scrollbar-color: transparent transparent; mix-blend-mode: lighten; }
.invert .tint { mix-blend-mode: darken; }
mark { background: var(--accent); color: inherit; }
.composer-toolbar { display: flex; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; padding: 4px 6px 6px; }
.count { margin-right: auto; padding-left: 6px; font-size: 11px; color: var(--ink-3); }
.model { min-width: 0; max-width: 220px; }
.effort { flex: none; width: 74px; }
.model :deep(.single), .composer-toolbar :deep(.r-select-trigger) {
  height: 28px; min-height: 28px; padding: 0 7px; border-color: var(--line); background: var(--bg); font-size: 11.5px; color: var(--ink-2);
}
.model :deep(.single) { line-height: 26px; }
.composer-toolbar :deep(.r-select-trigger) { gap: 4px; }
.send { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; min-width: 56px; padding: 0 12px; background: var(--accent); color: var(--button); font-size: 12px; font-weight: 600; white-space: nowrap; }
.send:hover:not(:disabled) { background: var(--accent-hover); }
.send:disabled { opacity: .4; cursor: not-allowed; }
.send:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.stop, .stop:hover:not(:disabled) { border: 1px solid var(--danger); background: var(--danger-soft); color: var(--danger); }
.stop i { width: 8px; height: 8px; background: currentColor; }
.over, .over:hover:not(:disabled) { background: var(--danger); }
@media (max-width: 820px) {
  .composer-box { padding-inline: 10px; }
  textarea, .tint { font-size: 16px; line-height: 1.5; }
  textarea { min-height: 46px; max-height: 132px; }
  .model { max-width: 46vw; }
}
@media (forced-colors: active) { .tint { display: none; } }
</style>
