<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AiChoice } from '@rinova/shared';
import { meterSegments, percentLabel, remainingLabel, tokenLabel, type ContextMeter } from './ai-context';

const props = defineProps<{
  meter: ContextMeter;
  model?: string;
  effort: string;
  configured: boolean;
  reference?: AiChoice['contextReference'];
  compressed: boolean;
  // 确实会被发送前预检拦下。仅超过目录参考容量时不拦，也不提示。
  blocked: boolean;
  // 已有对话，开始新创作能腾出空间。
  restartable: boolean;
}>();
const open = defineModel<boolean>('open', { required: true });
const trigger = ref<HTMLButtonElement>();
const active = ref('');
// 展开时面板会移到静止的指针下方，只有真正移动鼠标才高亮。
function point(e: MouseEvent, key: string) {
  if (e.movementX || e.movementY) active.value = key;
}
defineExpose({ focus: () => trigger.value?.focus({ preventScroll: true }) });

const over = computed(() => props.meter.tone === 'overflow');
const alert = computed(() => over.value || props.meter.tone === 'warning');
const segments = computed(() => meterSegments(props.meter));
const badge = computed(() => over.value
  ? '超限 ' + Math.max(101, Math.round(100 * props.meter.load!)) + '%' : percentLabel(props.meter.ratio));
const share = computed(() => props.meter.ratio == null ? '占比未知'
  : props.meter.ratio > 0 && props.meter.ratio < .01 ? '不足 1%' : percentLabel(props.meter.ratio));
function exact(value?: number) {
  return value == null ? '未知' : value.toLocaleString('zh-CN') + ' tokens';
}
const capacityTitle = computed(() => {
  const ref = props.reference;
  const source = props.configured ? '部署配置' : ref ? ['models.dev', ref.provider,
    ref.match === 'endpoint' ? '端点与模型 ID 匹配' : '原厂同名 ID 参考',
    ref.updated, ref.version, '标称容量，渠道实际上限未知'].filter(Boolean).join(' · ') : '容量未知';
  return exact(props.meter.total) + ' · ' + source;
});
const rows = computed(() => {
  const m = props.meter;
  const part = (value?: number) => m.total && value != null ? percentLabel(value / m.total) : '未知';
  return [
    { key: 'instructions', name: '指令与工具', value: tokenLabel(m.instructions), title: exact(m.instructions), share: part(m.instructions) },
    { key: 'conversation', name: '当前对话', value: tokenLabel(m.conversation), title: exact(m.conversation), share: part(m.conversation) },
    { key: 'reserve', name: '输出预留（' + props.effort + '）', value: tokenLabel(m.reserve), title: exact(m.reserve), share: part(m.reserve) },
    over.value
      ? { key: 'free', name: '超出额度', value: tokenLabel(-m.remaining!), title: exact(-m.remaining!), share: part(-m.remaining!) }
      : { key: 'free', name: '预计剩余', value: remainingLabel(m.remaining, m.total), title: exact(m.remaining), share: part(m.remaining) },
  ];
});
</script>
<template>
  <section class="inline-ruler-dock" :class="{ 'is-open': open, warning: meter.tone === 'warning', overflow: over }"
    role="region" aria-label="上下文窗口">
    <button ref="trigger" type="button" class="dock-trigger" :aria-expanded="open" aria-controls="ai-context-panel"
      title="展开或收起上下文窗口" data-testid="ai-context-trigger" @click="open = !open">
      <span class="mini-vernier" aria-hidden="true">
        <i v-for="part in segments" :key="part.key" :class="part.key" :style="{ width: part.width + '%' }" />
      </span>
      <span class="dock-main">
        <span class="dock-title">上下文</span>
        <span class="dock-ratio">{{ tokenLabel(meter.used) }} / {{ tokenLabel(meter.total) }}</span>
      </span>
      <span class="dock-badge">{{ badge }}</span>
      <span class="dock-toggle">{{ open ? '收起' : '展开' }}<svg width="12" height="12" viewBox="0 0 16 16" fill="none"
        stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m3.5 6 4.5 4.5L12.5 6" /></svg></span>
    </button>
    <div class="dock-shell">
      <div id="ai-context-panel" class="dock-inner" :inert="!open" @mouseleave="active = ''" @focusout="active = ''">
        <div class="dock-content" data-testid="ai-context-panel">
          <dl class="kpis">
            <div><dt>预计已用</dt><dd class="accent" :title="exact(meter.used)">{{ tokenLabel(meter.used) }}<small>{{ share }}</small></dd></div>
            <div><dt>总容量</dt><dd :title="capacityTitle">{{ tokenLabel(meter.total) }}<small :title="model">{{ model || 'tokens' }}</small></dd></div>
            <div><dt>{{ over ? '预计剩余（超限）' : '预计剩余' }}</dt>
              <dd :class="{ alert }" :title="exact(meter.remaining)">{{ remainingLabel(meter.remaining, meter.total) }}<small>tokens</small></dd></div>
          </dl>
          <div class="ruler">
            <div class="scale" aria-hidden="true"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>{{ over ? '>100%' : '100%' }}</span></div>
            <div class="track" :class="{ alert, focused: active }" role="img" aria-label="上下文精密标尺">
              <i v-for="part in segments" :key="part.key" class="segment" :class="[part.key, { on: active === part.key, spill: over && part.key === 'free' }]"
                :data-hl="part.key" :style="{ width: part.width + '%' }" @mousemove="point($event, part.key)" />
              <template v-if="!over"><i class="tick" style="left: 25%" /><i class="tick" style="left: 50%" /><i class="tick" style="left: 75%" /></template>
            </div>
          </div>
          <div class="breakdown" role="list" aria-label="占用明细">
            <div v-for="row in rows" :key="row.key" class="row" :class="{ on: active === row.key, alert: alert && row.key === 'free' }"
              role="listitem" tabindex="0" :data-hl="row.key" @mousemove="point($event, row.key)" @focus="active = row.key">
              <i class="swatch" :class="[row.key, { spill: over && row.key === 'free' }]" aria-hidden="true" />
              <span>{{ row.name }}</span><b :title="row.title">{{ row.value }}</b><small>{{ row.share }}</small>
            </div>
          </div>
          <p v-if="compressed" class="compressed">部分历史对话已压缩</p>
          <p v-if="blocked" class="blocked" role="status">
            <span>预计需要 {{ tokenLabel(meter.need) }}，超出容量 {{ tokenLabel(meter.total) }}，发送前已拦截，未降档或删减需求。</span>
            <span>可换用容量更大的模型{{ restartable ? '、降低推理强度，或开始新创作。' : '，或降低推理强度。' }}</span>
          </p>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.inline-ruler-dock {
  --tone: var(--accent);
  --tone-soft: var(--soft);
  --conversation: var(--seg-conv);
  border-top: 1px solid var(--line-strong);
  background: var(--bg-subtle);
  font-variant-numeric: tabular-nums;
}
.warning, .overflow { --tone: var(--danger); --tone-soft: var(--danger-soft); --conversation: var(--danger); }
.warning { border-top-color: color-mix(in srgb, var(--danger) 55%, var(--line-strong)); }
.overflow { border-top-color: var(--danger); }
.dock-trigger {
  width: 100%; min-height: 34px; padding: 5px 14px; display: flex; align-items: center; gap: 9px;
  border-bottom: 1px solid transparent; text-align: left; transition: background .12s var(--ease);
}
.dock-trigger:hover { background: var(--bg-well); }
.dock-trigger:focus-visible, .row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.is-open .dock-trigger { background: var(--bg); border-bottom-color: var(--line); }
.mini-vernier { flex: none; display: flex; width: 48px; height: 6px; overflow: hidden; border: 1px solid var(--line-strong); background: var(--bg-well); }
.mini-vernier i { height: 100%; }
.dock-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; overflow: hidden; font-size: 12px; white-space: nowrap; }
.dock-title { font-weight: 600; color: var(--ink); }
.dock-ratio { font-family: var(--mono); color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; }
.dock-badge {
  flex: none; padding: 1px 6px; border: 1px solid var(--tone); color: var(--tone); background: var(--tone-soft);
  font: 600 11px/1.5 var(--mono); white-space: nowrap;
}
.dock-toggle { flex: none; display: inline-flex; align-items: center; gap: 3px; font-size: 11.5px; color: var(--accent); }
.dock-toggle svg { transform: rotate(180deg); transition: transform .16s var(--ease); }
.is-open .dock-toggle svg { transform: none; }
.dock-shell { display: grid; grid-template-rows: 0fr; background: var(--bg); transition: grid-template-rows 220ms cubic-bezier(.16, 1, .3, 1); }
.is-open .dock-shell { grid-template-rows: 1fr; }
.dock-inner { min-height: 0; overflow: hidden; }
.is-open .dock-inner { max-height: 48dvh; overflow-y: auto; overscroll-behavior: contain; }
.dock-content { display: grid; gap: 10px; padding: 12px 14px 13px; }
.kpis { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--line); background: var(--bg-subtle); }
.kpis div { min-width: 0; padding: 7px 10px; }
.kpis div + div { border-left: 1px solid var(--line); }
.kpis dt { margin-bottom: 2px; font-size: 11px; color: var(--ink-3); }
.kpis dd { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 5px; font: 700 14px/1.25 var(--mono); color: var(--ink); }
.kpis dd.accent { color: var(--accent); }
.kpis dd.alert { color: var(--danger); }
.kpis small { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; font-weight: 500; color: var(--ink-2); }
.ruler { display: grid; gap: 5px; }
.scale { display: flex; justify-content: space-between; padding: 0 1px; font: 10px var(--mono); color: var(--ink-3); }
.track { position: relative; display: flex; height: 14px; overflow: hidden; border: 1px solid var(--line-strong); background: var(--bg-well); }
.track.alert { border-color: var(--danger); }
.segment { height: 100%; transition: width 220ms var(--ease), opacity .14s var(--ease); }
.instructions { background: var(--seg-inst); }
.conversation { background: var(--conversation); }
.reserve { background: repeating-linear-gradient(-45deg, var(--seg-reserve) 0 3px, var(--bg) 3px 6px); }
.segment.reserve { border-left: 1px solid var(--bg); }
.free.spill { background: var(--danger); }
.segment.spill { border-left: 2px solid var(--bg); }
.tick { position: absolute; inset-block: 0; width: 1px; pointer-events: none; background: color-mix(in srgb, var(--ink) 18%, transparent); }
.track.focused .segment:not(.on) { opacity: .32; }
.segment.on { outline: 2px solid var(--ink); outline-offset: -2px; }
.breakdown { display: grid; border-top: 1px solid var(--line); }
.row { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto auto; align-items: center; gap: 8px; padding: 6px; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--ink); }
.row.on { background: var(--soft); }
.row b { font: 600 12px var(--mono); }
.row small { min-width: 42px; text-align: right; font: 11px var(--mono); color: var(--ink-3); }
.row.alert :is(b, small) { color: var(--danger); }
.swatch { width: 10px; height: 10px; }
.swatch.reserve, .swatch.free:not(.spill) { border: 1px solid var(--line-strong); }
.swatch.free:not(.spill) { background: var(--bg-well); }
.compressed, .blocked { margin: 0; padding: 6px 8px; border: 1px solid var(--line); background: var(--bg-subtle); font-size: 11.5px; line-height: 1.45; color: var(--ink-2); }
.blocked { border-color: var(--danger); background: var(--danger-soft); color: var(--ink); }
/* 原因和做法各占一行。窄屏放不下时均匀折行，不留单字。 */
.blocked span { display: block; text-wrap: balance; }
@media (max-width: 760px) {
  .dock-trigger { padding-inline: 12px; }
  .dock-content { padding-inline: 12px; }
  .kpis div { padding-inline: 7px; }
}
@media (prefers-reduced-motion: reduce) {
  .dock-shell, .segment, .dock-toggle svg { transition-duration: .01ms; }
}
</style>
