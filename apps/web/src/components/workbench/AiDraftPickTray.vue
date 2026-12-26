<script setup lang="ts">
import type { AiConversationIcon } from '@rinova/shared';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';

defineProps<{ icons: readonly AiConversationIcon[]; locked: boolean }>();
defineEmits<{ locate: [id: string]; remove: [id: string]; clear: []; commit: [] }>();
</script>
<template>
  <section class="draft-tray-bar" aria-label="待入草稿" data-testid="ai-draft-tray">
    <b><i aria-hidden="true" />待入草稿 ({{ icons.length }})</b>
    <div class="chips">
      <span v-for="icon in icons" :key="icon.id" class="chip">
        <button type="button" class="chip-open" :title="'定位到 ' + icon.name + ' #' + icon.code" @click="$emit('locate', icon.id)">
          <AiGlyph :svg="icon.svg" :size="16" /><code>#{{ icon.code }}</code>
        </button>
        <button type="button" class="chip-remove" :aria-label="'移出待入草稿 #' + icon.code" @click="$emit('remove', icon.id)"><AppIcon name="close" :size="11" /></button>
      </span>
    </div>
    <button type="button" class="btn btn-xs" @click="$emit('clear')">清空</button>
    <button type="button" class="btn btn-xs confirm" :disabled="locked" data-testid="ai-draft-commit" @click="$emit('commit')">确认入稿 ({{ icons.length }})</button>
  </section>
</template>
<style scoped>
.draft-tray-bar {
  flex: none; display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 4px 14px;
  border-top: 1px solid var(--mint); background: var(--mint-soft);
}
.draft-tray-bar > b { flex: none; display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; color: var(--mint); font-variant-numeric: tabular-nums; }
.draft-tray-bar > b i { width: 7px; height: 7px; background: currentColor; }
.chips { flex: 1; min-width: 0; display: flex; gap: 5px; overflow-x: auto; scrollbar-width: none; }
.chip { flex: none; display: inline-flex; align-items: stretch; border: 1px solid color-mix(in srgb, var(--mint) 40%, var(--line)); background: var(--bg); }
.chip-open { display: inline-flex; align-items: center; gap: 5px; padding: 2px 2px 2px 6px; color: var(--ink); }
.chip-remove { width: 22px; display: grid; place-items: center; color: var(--ink-3); }
.chip-remove:hover { color: var(--danger); }
code { font: 10.5px var(--mono); color: var(--ink-2); }
.draft-tray-bar .btn { flex: none; }
.confirm { border-color: var(--mint); background: var(--mint); color: var(--button); font-weight: 600; }
.confirm:hover:not(:disabled) { border-color: var(--mint); background: color-mix(in srgb, var(--mint) 84%, var(--ink)); color: var(--button); }
:is(.chip-open, .chip-remove):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (max-width: 820px) {
  .draft-tray-bar { flex-wrap: wrap; padding-inline: 10px; }
  .chips { order: 3; flex-basis: 100%; }
  .draft-tray-bar > b { flex: 1; }
}
</style>
