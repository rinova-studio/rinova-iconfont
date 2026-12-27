<script setup lang="ts">
import type { AiConversationIcon } from '@rinova/shared';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';
import { variantLabel } from './ai-timeline';

defineProps<{ icon: AiConversationIcon; focused: boolean; compared: boolean; picked: boolean; locked: boolean }>();
defineEmits<{ focus: []; compare: []; pick: [] }>();
</script>
<template>
  <article class="tl-card" :class="{ 'is-focused': focused, 'is-draft-picked': picked, committed: icon.committedIconId }"
    :data-icon-id="icon.id" data-testid="ai-icon-card">
    <header>
      <span v-if="icon.committedIconId" class="pick done"><i aria-hidden="true"><AppIcon name="check" :size="10" /></i>已入稿</span>
      <button v-else type="button" class="pick" role="checkbox" :aria-checked="picked" :disabled="locked"
        :aria-label="'勾选入稿 ' + icon.name + ' #' + icon.code" @click="$emit('pick')">
        <i aria-hidden="true"><AppIcon v-if="picked" name="check" :size="10" /></i>{{ picked ? '待入稿' : '入稿' }}
      </button>
      <code>#{{ icon.code }}</code>
    </header>
    <button type="button" class="stage" :aria-pressed="focused" :aria-label="'预览 ' + icon.name + ' #' + icon.code" @click="$emit('focus')">
      <span class="stage-reticle" aria-hidden="true"><i /><i /><i /><i /></span>
      <AiGlyph :svg="icon.svg" :size="38" />
      <small v-if="focused" class="viewing">预览中</small>
    </button>
    <footer>
      <span class="names"><b :title="icon.name">{{ icon.name }}</b><small :title="variantLabel(icon)">{{ variantLabel(icon) }}</small></span>
      <button type="button" class="compare" :aria-pressed="compared" :aria-label="(compared ? '移出对比 ' : '加入对比 ') + icon.name + ' #' + icon.code"
        @click="$emit('compare')">{{ compared ? '对比中' : '对比' }}</button>
    </footer>
  </article>
</template>
<style scoped>
.tl-card {
  position: relative; min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--line); background: var(--bg);
  transition: transform 180ms var(--ease), box-shadow 180ms var(--ease), border-color 180ms var(--ease);
}
.tl-card:hover { z-index: 2; transform: translateY(-2px); box-shadow: 0 8px 20px rgba(var(--shadow-rgb), .08); }
.is-draft-picked { background: color-mix(in srgb, var(--mint) 4%, var(--bg)); border-color: color-mix(in srgb, var(--mint) 45%, var(--line)); }
.is-focused { z-index: 3; animation: cardFrameLock 240ms var(--ease); }
/* 舞台有不透明底色，内阴影会被盖住，选中框画在最上层才能四边等宽。 */
.is-focused::after { content: ''; position: absolute; inset: -1px; z-index: 6; border: 2px solid var(--accent); pointer-events: none; }
header, footer { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }
header { padding: 5px 8px; border-bottom: 1px solid var(--line); }
code { font: 10.5px/1.5 var(--mono); font-variant-numeric: tabular-nums; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pick { flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: 18px; font-size: 11px; color: var(--ink-2); }
.pick i { width: 14px; height: 14px; display: grid; place-items: center; border: 1px solid var(--line-strong); background: var(--bg); color: var(--bg); }
button.pick:hover:not(:disabled) { color: var(--mint); }
button.pick:hover:not(:disabled) i { border-color: var(--mint); }
button.pick:disabled { opacity: .5; cursor: not-allowed; }
.pick[aria-checked='true'] { color: var(--mint); font-weight: 600; }
.pick[aria-checked='true'] i { border-color: var(--mint); background: var(--mint); }
.done { color: var(--mint); }
.done i { border-color: var(--mint); background: var(--mint-soft); color: var(--mint); }
/* 右侧切到深底时由工作区给出底色，平时跟随主题。 */
.stage {
  --wire: color-mix(in srgb, var(--specimen-line, var(--line)) 70%, transparent);
  position: relative; display: grid; place-items: center; width: 100%; height: 86px; overflow: hidden; color: var(--specimen-ink, var(--ink));
  background: linear-gradient(var(--wire) 1px, transparent 1px) 0 -1px / 14px 14px, linear-gradient(90deg, var(--wire) 1px, transparent 1px) -1px 0 / 14px 14px, var(--specimen-bg, var(--bg-subtle));
}
.stage :deep(.svg-glyph) { transition: transform 180ms var(--ease); }
.tl-card:hover .stage :deep(.svg-glyph) { transform: scale(1.12); }
.is-focused .stage :deep(.svg-glyph) { transform: scale(1.08); animation: iconSelectPop 260ms var(--ease); }
.stage-reticle { position: absolute; inset: 9px; opacity: 0; pointer-events: none; transition: opacity 180ms var(--ease); }
.tl-card:hover .stage-reticle { opacity: .45; }
.is-focused .stage-reticle { opacity: .85; }
.stage-reticle i {
  position: absolute; width: 7px; height: 7px;
  background: linear-gradient(var(--accent) 0 0) 0 0 / 7px 1.5px no-repeat, linear-gradient(var(--accent) 0 0) 0 0 / 1.5px 7px no-repeat;
}
.stage-reticle i:nth-child(1) { top: 0; left: 0; }
.stage-reticle i:nth-child(2) { top: 0; right: 0; transform: rotate(90deg); }
.stage-reticle i:nth-child(3) { right: 0; bottom: 0; transform: rotate(180deg); }
.stage-reticle i:nth-child(4) { bottom: 0; left: 0; transform: rotate(-90deg); }
.viewing { position: absolute; right: 0; bottom: 0; padding: 1px 6px; background: var(--accent); color: var(--button); font-size: 10px; line-height: 1.6; animation: viewingIn 180ms var(--ease); }
footer { padding: 6px 8px 7px; border-top: 1px solid var(--line); }
.names { min-width: 0; display: grid; }
.names :is(b, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.names b { font-size: 12px; font-weight: 600; line-height: 1.45; }
.names small { font-size: 10.5px; line-height: 1.45; color: var(--ink-2); }
.compare { flex: none; height: 24px; padding: 0 7px; border: 1px solid var(--line-strong); background: var(--bg); font-size: 11px; color: var(--ink-2); }
.compare:hover { color: var(--accent); border-color: var(--accent); }
.compare[aria-pressed='true'] { color: var(--accent); border-color: var(--accent); background: var(--soft); font-weight: 600; }
:is(.pick, .stage, .compare):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@keyframes cardFrameLock { from { transform: scale(1.03); } }
@keyframes iconSelectPop { 0% { transform: scale(.92); } 55% { transform: scale(1.14); } }
@keyframes viewingIn { from { transform: translateX(100%); } }
@media (prefers-reduced-motion: reduce) {
  .tl-card, .stage :deep(.svg-glyph), .stage-reticle { transition-duration: .01ms; }
  .is-focused, .is-focused .stage :deep(.svg-glyph), .viewing { animation-duration: .01ms; }
}
</style>
