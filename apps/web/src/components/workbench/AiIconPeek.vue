<script setup lang="ts">
import type { AiConversationIcon } from '@rinova/shared';
import { TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui';
import { onBeforeUnmount, ref } from 'vue';
import AiGlyph from './AiGlyph.vue';
import { variantLabel } from './ai-timeline';

// 悬停或聚焦 @ 引用时预览图标，只看不点。
const props = defineProps<{
  icon: AiConversationIcon;
  dark: boolean;
  hint?: string;
  // 输入框里的文字不是独立元素，由外部给出位置并直接打开。
  anchor?: { getBoundingClientRect: () => DOMRect };
}>();
const emit = defineEmits<{ close: [] }>();

const open = ref(!!props.anchor);
let frame = 0;
// 用键盘走到屏幕外的引用会带动滚动，而滚动会收起预览，所以等这次滚动过去再打开。
function change(value: boolean) {
  cancelAnimationFrame(frame);
  if (value) frame = requestAnimationFrame(() => { open.value = true; });
  else {
    open.value = false;
    emit('close');
  }
}
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>
<template>
  <TooltipProvider :delay-duration="150" disable-hoverable-content ignore-non-keyboard-focus>
    <TooltipRoot :open="open" @update:open="change">
      <TooltipTrigger as-child :reference="anchor"><slot><span hidden /></slot></TooltipTrigger>
      <TooltipPortal>
        <TooltipContent class="ai-peek" :side-offset="6" :collision-padding="8" data-testid="ai-icon-peek"
          :aria-label="[icon.name + ' #' + icon.code, '第 ' + icon.turn + ' 轮 · ' + variantLabel(icon), hint].filter(Boolean).join('，')">
          <div class="ai-peek-stage" :class="{ 'specimen-surface-dark': dark }"><AiGlyph :svg="icon.svg" :size="56" /></div>
          <div class="ai-peek-info">
            <b>{{ icon.name }}</b><code>#{{ icon.code }}</code>
            <small>第 {{ icon.turn }} 轮 · {{ variantLabel(icon) }}</small>
            <small v-if="hint" class="ai-peek-hint">{{ hint }}</small>
          </div>
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
<!-- 浮层挂在 body 下，拿不到局部样式。 -->
<style>
.ai-peek {
  z-index: 130; width: 148px; border: 1px solid var(--line-strong); background: var(--bg); color: var(--ink);
  box-shadow: 0 10px 28px rgba(var(--shadow-rgb), .14); pointer-events: none;
}
.ai-peek-stage {
  --wire: color-mix(in srgb, var(--specimen-line, var(--line)) 70%, transparent);
  display: grid; place-items: center; height: 92px; border-bottom: 1px solid var(--line); color: var(--specimen-ink, var(--ink));
  background: linear-gradient(var(--wire) 1px, transparent 1px) 0 -1px / 14px 14px, linear-gradient(90deg, var(--wire) 1px, transparent 1px) -1px 0 / 14px 14px, var(--specimen-bg, var(--bg-subtle));
}
.ai-peek-info { display: grid; gap: 1px; padding: 6px 9px 7px; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.ai-peek-info b { font-weight: 600; }
.ai-peek-info code { font: 11px/1.5 var(--mono); color: var(--accent); }
.ai-peek-info small { font-size: 10.5px; color: var(--ink-2); }
.ai-peek-info .ai-peek-hint { color: var(--ink-3); }
</style>
