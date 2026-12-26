<script setup lang="ts">
import type { AiConversationIcon } from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import AiTimelineNode from './AiTimelineNode.vue';
import { conversationScroll } from './ai-canvas';
import type { AiStudio } from './use-ai-studio';

const props = defineProps<{ studio: AiStudio; locked: boolean }>();
const emit = defineEmits<{
  focus: [id: string];
  compare: [id: string];
  reselect: [];
}>();

const strips = computed(() => {
  const groups = new Map<string, AiConversationIcon[]>();
  for (const icon of props.studio.icons) groups.set(icon.messageId, [...groups.get(icon.messageId) ?? [], icon]);
  return groups;
});
// 已整理进摘要的轮次默认折叠。图标不受影响，仍可引用和修改。
const through = computed(() => props.studio.memory.through);
const early = computed(() => props.studio.messages.filter(message => message.turn <= through.value));
const recent = computed(() => props.studio.messages.filter(message => message.turn > through.value));
const earlyLabel = computed(() => `更早 ${new Set(early.value.map(message => message.turn)).size} 段对话（${
  props.studio.icons.filter(icon => icon.turn <= through.value).length} 个图标）`);
const groups = computed(() => [
  { key: 'early', messages: props.studio.view.earlyOpen ? early.value : [] },
  { key: 'recent', messages: recent.value },
]);
const liveId = computed(() => (props.studio.working
  ? props.studio.messages.filter(message => message.status === 'running').at(-1)?.id : undefined));

// 用户手动展开的过程记录。流式更新和写入结果都不会替用户收起。
const opened = ref(new Set<string>());
function toggleProcess(id: string) {
  if (!opened.value.delete(id)) opened.value.add(id);
}

const flow = ref<HTMLElement>();
const content = ref<HTMLElement>();
const latest = ref<HTMLButtonElement>();
const reading = ref(false);
const scroll = conversationScroll();
function layout(toLatest = false) {
  reading.value = scroll.update(flow.value, toLatest);
  if (!reading.value && document.activeElement === latest.value) flow.value?.focus({ preventScroll: true });
}
watch(() => props.studio.working, busy => { if (busy) layout(true); }, { flush: 'post' });
watch(() => props.studio.openId, () => {
  opened.value.clear();
  layout(true);
}, { flush: 'post' });
let observer: ResizeObserver;
onMounted(() => {
  observer = new ResizeObserver(() => layout());
  observer.observe(flow.value!);
  observer.observe(content.value!);
  layout(true);
});

const flash = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
// 定位到图标所在的那一轮。折叠在更早历史里的先展开，只滚动时间线本身。
async function reveal(id: string) {
  const icon = props.studio.icons.find(item => item.id === id);
  if (!icon) return;
  if (icon.turn <= through.value) props.studio.view.earlyOpen = true;
  flash.value = '';
  await nextTick();
  const el = flow.value;
  const card = el?.querySelector<HTMLElement>(`[data-icon-id="${CSS.escape(id)}"]`);
  if (!el || !card) return;
  const box = card.getBoundingClientRect();
  scroll.interact();
  el.scrollTo({
    top: el.scrollTop + box.top - el.getBoundingClientRect().top - (el.clientHeight - box.height) / 2,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
  flash.value = icon.messageId;
  clearTimeout(timer);
  timer = setTimeout(() => { flash.value = ''; }, 850);
}
function locate(id: string) {
  emit('focus', id);
  void reveal(id);
}
onBeforeUnmount(() => {
  observer.disconnect();
  clearTimeout(timer);
});
defineExpose({ reveal });
</script>
<template>
  <div class="stream-shell">
    <div ref="flow" class="tl-stream" tabindex="0" aria-label="对话历史" data-testid="ai-timeline"
      @wheel.passive="scroll.interact" @touchmove.passive="scroll.interact" @pointerdown="scroll.interact"
      @keydown="scroll.interact" @focusin="scroll.interact" @scroll.passive="layout()" @scrollend="scroll.endInteraction">
      <div ref="content" class="tl-track">
        <template v-for="group in groups" :key="group.key">
          <AiTimelineNode v-for="message in group.messages" :key="message.id" :studio="studio" :message="message"
            :strip="strips.get(message.id) ?? []" :live="message.id === liveId" :flash="message.id === flash" :locked="locked" :opened="opened"
            @focus="emit('focus', $event)" @locate="locate" @compare="emit('compare', $event)" @toggle="toggleProcess" @reselect="emit('reselect')" />
          <button v-if="group.key === 'early' && early.length" type="button" class="early-bar" :aria-expanded="studio.view.earlyOpen"
            data-testid="ai-early-toggle" @click="studio.view.earlyOpen = !studio.view.earlyOpen">
            <span>{{ studio.view.earlyOpen ? '以上为更早对话' : earlyLabel }}</span><b>{{ studio.view.earlyOpen ? '收起' : '展开' }}</b>
          </button>
        </template>
        <!-- 服务端确认之前先显示用户的话，等待期间说明进行到哪一步。 -->
        <AiTimelineNode v-if="studio.working && studio.outgoing" :studio="studio" :message="studio.outgoing" :strip="[]"
          :live="false" :flash="false" :locked="locked" :opened="opened" @locate="locate" />
        <p v-if="studio.working && !liveId" class="waiting"><i aria-hidden="true" />{{ studio.request.phase || '正在发送请求' }}<span class="mono">{{ studio.request.elapsed }}s</span></p>
      </div>
    </div>
    <button v-show="reading" ref="latest" type="button" class="btn btn-xs to-latest" @click="layout(true)"><AppIcon name="chevron-down" :size="12" />回到最新</button>
  </div>
</template>
<style scoped>
.stream-shell { position: relative; flex: 1; min-height: 150px; display: flex; }
.tl-stream { flex: 1; min-width: 0; overflow: hidden auto; overscroll-behavior: contain; overflow-anchor: none; scrollbar-width: thin; }
.tl-track { display: flex; flex-direction: column; gap: 20px; max-width: 840px; margin: 0 auto; padding: 18px clamp(16px, 3vw, 36px) 22px; }
.early-bar {
  width: 100%; display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 34px; padding: 5px 12px;
  border: 1px dashed var(--line-strong); background: var(--bg-subtle); font-size: 11.5px; color: var(--ink-2);
}
.early-bar b { font-weight: 600; color: var(--accent); }
.early-bar:hover { border-color: var(--accent); background: var(--soft); }
.waiting { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 12px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
.waiting i { width: 7px; height: 7px; background: var(--accent); animation: waitingBeat 1.2s var(--ease) infinite; }
.waiting .mono { font-size: 11px; color: var(--ink-3); }
.to-latest { position: absolute; right: 16px; bottom: 12px; border-color: var(--line-strong); box-shadow: 0 4px 14px rgba(var(--shadow-rgb), .1); }
:is(.tl-stream, .early-bar):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@keyframes waitingBeat { 50% { opacity: .3; } }
@media (max-width: 820px) { .tl-track { gap: 16px; padding: 14px 12px 18px; } }
@media (prefers-reduced-motion: reduce) { .waiting i { animation: none; } }
</style>
