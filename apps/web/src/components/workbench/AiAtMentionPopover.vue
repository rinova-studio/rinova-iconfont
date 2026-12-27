<script setup lang="ts">
import type { AiConversationIcon } from '@rinova/shared';
import { nextTick, ref, watch } from 'vue';
import AiGlyph from './AiGlyph.vue';
import { variantLabel } from './ai-timeline';

// 焦点始终留在输入框，这里只显示结果和当前高亮项。
const props = defineProps<{ icons: readonly AiConversationIcon[]; query: string; active: number; through: number }>();
const emit = defineEmits<{ pick: [icon: AiConversationIcon]; hover: [index: number] }>();
const list = ref<HTMLElement>();
watch(() => [props.active, props.query], () => void nextTick(() => {
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}));
</script>
<template>
  <div class="at-popover" data-testid="ai-mention-popover">
    <p class="at-head">{{ query ? `搜索「${query}」` : '继续打字可搜索 · ↑↓ 选择 · Enter 插入' }}</p>
    <ul id="ai-mention-list" ref="list" role="listbox" aria-label="引用历史图标">
      <!-- 按下时保住输入框的焦点和光标，松开再插入。 -->
      <li v-for="(icon, i) in icons" :id="'ai-mention-' + i" :key="icon.id" role="option" :aria-selected="i === active"
        :class="{ active: i === active }" @mousedown.prevent @mousemove="emit('hover', i)" @click="emit('pick', icon)">
        <span class="thumb"><AiGlyph :svg="icon.svg" :size="24" /></span>
        <span class="info">
          <b>{{ icon.name }} <code>#{{ icon.code }}</code></b>
          <small>{{ variantLabel(icon) }}<template v-if="icon.topic"> · {{ icon.topic }}</template></small>
        </span>
        <span class="marks">
          <i v-if="icon.kind === 'tuned'" class="tuned">手调</i><i v-if="icon.turn <= through" class="old">早期</i><i>第{{ icon.turn }}轮</i>
        </span>
      </li>
    </ul>
    <p v-if="!icons.length" class="none" role="status">没有匹配的图标</p>
  </div>
</template>
<style scoped>
.at-popover {
  position: absolute; z-index: 65; left: 0; right: 0; bottom: calc(100% + 4px); display: flex; flex-direction: column; max-height: 236px;
  border: 1px solid var(--line-strong); background: var(--bg); box-shadow: 0 10px 28px rgba(var(--shadow-rgb), .14);
}
.at-head { flex: none; margin: 0; padding: 5px 10px; border-bottom: 1px solid var(--line); background: var(--bg-subtle); font-size: 11px; line-height: 1.6; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
ul { flex: 1; min-height: 0; margin: 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; list-style: none; }
li { display: flex; align-items: center; gap: 10px; padding: 5px 10px; border-bottom: 1px solid var(--line); cursor: pointer; }
li:last-child { border-bottom: 0; }
li.active { background: var(--soft); }
.thumb { flex: none; width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid var(--line); background: var(--specimen-bg, var(--bg)); color: var(--specimen-ink, var(--ink)); }
.active .thumb { border-color: var(--accent); }
.info { flex: 1; min-width: 0; display: grid; }
.info :is(b, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info b { font-size: 12.5px; font-weight: 600; }
.info small { font-size: 11px; color: var(--ink-2); }
code { font: 11px var(--mono); color: var(--accent); }
.marks { flex: none; display: inline-flex; gap: 4px; }
.marks i { padding: 0 5px; border: 1px solid var(--line-strong); font: normal 10.5px/1.6 var(--mono); color: var(--ink-2); white-space: nowrap; }
.marks .tuned { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); color: var(--accent); }
.marks .old { border-color: color-mix(in srgb, var(--warn) 55%, var(--line)); color: var(--warn); }
.none { margin: 0; padding: 12px 10px; font-size: 12px; color: var(--ink-2); }
</style>
