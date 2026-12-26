<script setup lang="ts">
import type { AiRegionSelection } from '@rinova/shared';
import { ref } from 'vue';
import AiGlyph from './AiGlyph.vue';
import { gridPoint, nudgeRegion, regionBetween, type GridPoint } from './ai-region';

// 局部精修的选区画布。拖动重新框选，方向键微调。
defineProps<{ svg: string; dark: boolean }>();
const region = defineModel<AiRegionSelection>({ required: true });
const pad = ref<HTMLElement>();
const drag = ref<{ id: number; from: GridPoint; before: AiRegionSelection }>();

function down(event: PointerEvent) {
  if (event.button !== 0 || drag.value) return;
  pad.value!.focus({ preventScroll: true });
  pad.value!.setPointerCapture(event.pointerId);
  drag.value = { id: event.pointerId, from: gridPoint(event, pad.value!.getBoundingClientRect()), before: region.value };
}
function move(event: PointerEvent) {
  const start = drag.value;
  if (!start || start.id !== event.pointerId) return;
  region.value = regionBetween(start.from, gridPoint(event, pad.value!.getBoundingClientRect())) ?? start.before;
}
// 被系统手势打断时恢复拖动前的选区。
function end(event: PointerEvent) {
  const start = drag.value;
  if (!start || start.id !== event.pointerId) return;
  if (event.type === 'pointercancel') region.value = start.before;
  drag.value = undefined;
}
function nudge(event: KeyboardEvent) {
  const next = nudgeRegion(region.value, event.key, event.shiftKey);
  if (!next) return;
  event.preventDefault();
  region.value = next;
}
const percent = (value: number) => (value / 24) * 100 + '%';
defineExpose({ focus: () => pad.value?.focus({ preventScroll: true }) });
</script>
<template>
  <div ref="pad" class="pad" :class="dark ? 'specimen-surface-dark' : 'specimen-surface-light'" tabindex="0" role="group"
    aria-label="框选要精修的部分。方向键移动选区，按住 Shift 调整大小" data-testid="ai-refine-pad"
    @pointerdown="down" @pointermove="move" @pointerup="end" @pointercancel="end" @keydown="nudge">
    <AiGlyph :svg="svg" />
    <span class="region" :style="{ left: percent(region.x), top: percent(region.y), width: percent(region.width), height: percent(region.height) }" />
  </div>
</template>
<style scoped>
.pad {
  --wire: color-mix(in srgb, var(--specimen-line) 70%, transparent);
  position: relative; width: 100%; max-width: 304px; aspect-ratio: 1; margin: 0 auto; cursor: crosshair; touch-action: none; user-select: none;
  border: 1px solid var(--line-strong); color: var(--specimen-ink);
  background: linear-gradient(to right, var(--wire) 1px, transparent 1px) 0 0 / calc(100% / 24) 100%,
    linear-gradient(to bottom, var(--wire) 1px, transparent 1px) 0 0 / 100% calc(100% / 24), var(--specimen-bg);
}
.pad:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pad :deep(.svg-glyph) { pointer-events: none; }
.region { position: absolute; border: 2px dashed var(--accent); background: rgba(var(--accent-rgb), .12); pointer-events: none; }
</style>
