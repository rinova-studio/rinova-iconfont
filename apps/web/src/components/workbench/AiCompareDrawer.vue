<script setup lang="ts">
import { AI_COMPARE_MAX, type AiConversationIcon } from '@rinova/shared';
import { ref } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import AiGlyph from './AiGlyph.vue';
import { variantLabel } from './ai-timeline';

// 收起和展开都在同一处。展开时把时间线往上推，不遮挡对话和输入栏。
defineProps<{ icons: readonly AiConversationIcon[]; pickIds: readonly string[]; locked: boolean }>();
const open = defineModel<boolean>('open', { required: true });
defineEmits<{ locate: [id: string]; pick: [id: string]; mention: [icon: AiConversationIcon]; remove: [id: string] }>();
const dark = ref(false);
const size = ref(48);
const sizes = [16, 24, 32, 48];
</script>
<template>
  <section class="tl-compare-drawer" :class="{ open }" role="region" aria-label="图标对比" data-testid="ai-compare-drawer">
    <div class="compare-bar">
      <b><i aria-hidden="true" />正在对比 ({{ icons.length }}/{{ AI_COMPARE_MAX }})</b>
      <div v-if="!open" class="chips">
        <span v-for="icon in icons" :key="icon.id" class="chip">
          <button type="button" class="chip-open" :title="'定位到 ' + icon.name + ' #' + icon.code" @click="$emit('locate', icon.id)">
            <AiGlyph :svg="icon.svg" :size="16" /><code>#{{ icon.code }}</code>
          </button>
          <button type="button" class="chip-remove" :aria-label="'移出对比 #' + icon.code" @click="$emit('remove', icon.id)"><AppIcon name="close" :size="11" /></button>
        </span>
      </div>
      <div v-else class="settings">
        <span class="seg" role="group" aria-label="对比底色">
          <button type="button" :aria-pressed="!dark" @click="dark = false">浅底</button><button type="button" :aria-pressed="dark" @click="dark = true">深底</button>
        </span>
        <span class="seg mono" role="group" aria-label="对比尺寸">
          <button v-for="n in sizes" :key="n" type="button" :aria-pressed="size === n" :aria-label="n + 'px'" @click="size = n">{{ n }}</button>
        </span>
      </div>
      <button type="button" class="btn btn-xs" :aria-expanded="open" aria-controls="ai-compare-panel" data-testid="ai-compare-toggle"
        @click="open = !open">{{ open ? '收起对比' : '展开对比' }}</button>
    </div>
    <div class="compare-shell">
      <div id="ai-compare-panel" class="compare-inner" :inert="!open">
        <div class="columns">
          <article v-for="icon in icons" :key="icon.id" class="column">
            <button type="button" class="canvas" :class="dark ? 'specimen-surface-dark' : 'specimen-surface-light'"
              :aria-label="'定位到 ' + icon.name + ' #' + icon.code" @click="$emit('locate', icon.id)">
              <span class="main"><AiGlyph :svg="icon.svg" :size="size" /></span>
              <span class="small"><AiGlyph :svg="icon.svg" :size="16" /><AiGlyph :svg="icon.svg" :size="24" /></span>
            </button>
            <div class="info">
              <b :title="icon.name">{{ icon.name }}</b>
              <small class="mono">#{{ icon.code }} · 第{{ icon.turn }}轮</small>
              <small :title="variantLabel(icon)">{{ variantLabel(icon) }}</small>
              <div class="actions">
                <span v-if="icon.committedIconId" class="done">已入稿</span>
                <button v-else type="button" :aria-pressed="pickIds.includes(icon.id)" :disabled="locked" @click="$emit('pick', icon.id)">
                  <AppIcon v-if="pickIds.includes(icon.id)" name="check" :size="10" />{{ pickIds.includes(icon.id) ? '待入' : '入稿' }}
                </button>
                <button type="button" @click="$emit('mention', icon)">引用</button>
                <button type="button" @click="$emit('remove', icon.id)">移出</button>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.tl-compare-drawer { flex: none; border-top: 1px solid var(--accent); background: var(--bg); }
.compare-bar { display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 4px 14px; background: var(--soft); }
.compare-bar > b { flex: none; display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; color: var(--accent); font-variant-numeric: tabular-nums; }
.compare-bar > b i { width: 7px; height: 7px; background: currentColor; }
.compare-bar > .btn { flex: none; }
.chips { flex: 1; min-width: 0; display: flex; gap: 5px; overflow-x: auto; scrollbar-width: none; }
.chip { flex: none; display: inline-flex; align-items: stretch; border: 1px solid color-mix(in srgb, var(--accent) 34%, var(--line)); background: var(--bg); }
.chip-open { display: inline-flex; align-items: center; gap: 5px; padding: 2px 2px 2px 6px; color: var(--ink); }
.chip-remove { width: 22px; display: grid; place-items: center; color: var(--ink-3); }
.chip-remove:hover { color: var(--danger); }
code { font: 10.5px var(--mono); color: var(--ink-2); }
.settings { flex: 1; display: flex; justify-content: flex-end; gap: 6px; min-width: 0; }
.seg { display: inline-flex; border: 1px solid var(--line-strong); background: var(--bg); }
.seg button { height: 24px; padding: 0 8px; font-size: 11px; color: var(--ink-2); }
.seg button + button { border-left: 1px solid var(--line); }
.seg button:hover { color: var(--accent); }
.seg button[aria-pressed='true'] { background: var(--accent); color: var(--button); }
.compare-shell { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 220ms cubic-bezier(.16, 1, .3, 1); }
.open .compare-shell { grid-template-rows: 1fr; }
.compare-inner { min-height: 0; overflow: hidden; }
.open .compare-inner { max-height: 244px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 1px; background: var(--line); border-top: 1px solid var(--line); }
.column { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 11px; min-width: 0; padding: 11px 12px; background: var(--bg); }
.canvas {
  --wire: color-mix(in srgb, var(--specimen-line) 60%, transparent);
  display: grid; grid-template-rows: 1fr auto; height: 118px; border: 1px solid var(--line-strong); color: var(--specimen-ink);
  background: linear-gradient(var(--wire) 1px, transparent 1px) 0 -1px / 12px 12px, linear-gradient(90deg, var(--wire) 1px, transparent 1px) -1px 0 / 12px 12px, var(--specimen-bg);
}
.canvas:hover { border-color: var(--accent); }
.main { display: grid; place-items: center; min-height: 0; }
.small { display: flex; align-items: center; justify-content: center; gap: 12px; height: 34px; border-top: 1px solid var(--specimen-line); background: var(--specimen-subtle); }
.info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.info :is(b, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info b { font-size: 12.5px; font-weight: 600; }
.info small { font-size: 11px; color: var(--ink-2); }
.actions { margin-top: auto; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.actions > * { display: inline-flex; align-items: center; justify-content: center; gap: 3px; height: 26px; min-width: 0; border: 1px solid var(--line-strong); background: var(--bg); font-size: 11px; color: var(--ink-2); white-space: nowrap; }
.actions button:hover:not(:disabled) { color: var(--accent); border-color: var(--accent); }
.actions button[aria-pressed='true'], .actions .done { border-color: var(--mint); background: var(--mint-soft); color: var(--mint); }
.actions button:disabled { opacity: .5; cursor: not-allowed; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (max-width: 820px) {
  .compare-bar { flex-wrap: wrap; padding-inline: 10px; gap: 6px 8px; }
  .compare-bar > b { flex: 1; }
  .chips, .settings { order: 3; flex-basis: 100%; }
  .settings { justify-content: space-between; }
  .columns { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) { .compare-shell { transition-duration: .01ms; } }
</style>
