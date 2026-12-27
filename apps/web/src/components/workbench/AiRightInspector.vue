<script setup lang="ts">
import {
  AI_PROMPT_MAX, TUNE_STROKE_MAX, dominantStroke, flipTune, rotateTune,
  type AiConversationIcon, type AiRegionSelection, type IconItem, type ProjectSummary,
} from '@rinova/shared';
import { computed, nextTick, ref, watch } from 'vue';
import { saveBlob } from '../../utils/download';
import { formatVersionLabel } from '../../utils/format';
import { getIconPreview } from '../../utils/preview';
import SvgGlyph from '../SvgGlyph.vue';
import AppIcon from '../base/AppIcon.vue';
import RSlider from '../base/RSlider.vue';
import AiDebugPanel from './AiDebugPanel.vue';
import AiGlyph from './AiGlyph.vue';
import AiRefinePad from './AiRefinePad.vue';
import type { ContextMeter } from './ai-context';
import { DEFAULT_REGION, regionLabel } from './ai-region';
import { branch, variantLabel } from './ai-timeline';
import type { AiStudio } from './use-ai-studio';

const props = defineProps<{
  studio: AiStudio;
  project: ProjectSummary;
  // 新对话里选中的项目参考图标。
  reference?: IconItem;
  meter: ContextMeter;
  effort: string;
}>();
const tab = defineModel<'detail' | 'debug'>('tab', { required: true });
const emit = defineEmits<{
  close: [];
  compare: [id: string];
  mention: [icon: AiConversationIcon];
  locate: [id: string];
  commit: [icon: AiConversationIcon];
  refine: [];
}>();

const icon = computed(() => props.studio.focused);
const tuning = computed(() => props.studio.tuning);
const request = computed(() => props.studio.request);
const logCount = computed(() => (request.value.debug ? request.value.logs.length : 0));
const debugAllowed = computed(() => request.value.status?.debugEnabled === true);
watch(debugAllowed, allowed => {
  if (!allowed) tab.value = 'detail';
}, { immediate: true });
function switchTab() {
  if (!debugAllowed.value) return;
  tab.value = tab.value === 'detail' ? 'debug' : 'detail';
  void nextTick(() => document.getElementById('ai-tab-' + tab.value)?.focus());
}

const grid = ref(true);
const surface = computed(() => [props.studio.dark ? 'specimen-surface-dark' : 'specimen-surface-light', { grid: grid.value }]);
const sizes = [16, 24, 32, 48];
const compared = computed(() => !!icon.value && props.studio.view.compareIds.includes(icon.value.id));
function download() {
  const target = icon.value;
  if (target) saveBlob(new Blob([tuning.value.svg], { type: 'image/svg+xml;charset=utf-8' }), `${target.slug}-${target.code}.svg`);
}

const tuneOpen = ref(false);
const branchOpen = ref(false);
const readonly = computed(() => props.studio.archived);
// 已被引用、衍生或入稿的图形不再改动，接着调会另存一份。
const copies = computed(() => !!icon.value && (icon.value.kind !== 'tuned' || icon.value.locked));
const nodes = computed(() => (icon.value ? branch(props.studio.icons, icon.value.id) : []));
const count = (side: 'from' | 'to') => nodes.value.filter(node => node.side === side).length;
const sides = computed(() => ({ from: '来源 ' + count('from'), self: '', to: '去向 ' + count('to') }));
const branchSummary = computed(() => {
  const parent = nodes.value.filter(node => node.side === 'from').at(-1);
  return (parent ? '来自 #' + parent.icon.code : '原图') + (count('to') ? ' · ' + sides.value.to : '');
});

const refining = ref(false);
const region = ref<AiRegionSelection>({ ...DEFAULT_REGION });
const wish = ref('');
const pad = ref<InstanceType<typeof AiRefinePad>>();
const refineTrigger = ref<HTMLButtonElement>();
watch(() => icon.value?.id, () => { refining.value = false; });
function openRefine() {
  region.value = { ...DEFAULT_REGION };
  refining.value = true;
  void nextTick(() => pad.value?.focus());
}
function closeRefine() {
  refining.value = false;
  void nextTick(() => refineTrigger.value?.focus({ preventScroll: true }));
}
// 没有受理时保留写好的要求，重新打开即可继续。
async function startRefine() {
  const target = icon.value;
  const text = wish.value.trim();
  if (!target || !text || !props.studio.ready) return;
  refining.value = false;
  emit('refine');
  await props.studio.refine(target.id, { ...region.value }, text);
  if (!props.studio.problem) wish.value = '';
}

const release = computed(() => props.project.latestReleaseVersion ? formatVersionLabel(props.project.latestReleaseVersion) : '尚未发布');
const title = computed(() => (props.reference ? props.reference.displayName || props.reference.slug : ''));
const referenceStroke = computed(() => {
  const width = props.reference && dominantStroke(getIconPreview(props.reference).svg);
  return width ? Math.round(width * 100) / 100 + 'px' : '填充图形';
});
</script>
<template>
  <div class="inspector">
    <div class="insp-mode-bar">
      <div class="tabs" role="tablist" aria-label="右侧面板切换" @keydown.left.prevent="switchTab" @keydown.right.prevent="switchTab">
        <button id="ai-tab-detail" type="button" role="tab" :aria-selected="tab === 'detail'" :tabindex="tab === 'detail' ? 0 : -1"
          aria-controls="ai-panel-detail" @click="tab = 'detail'">详情</button>
        <button v-if="debugAllowed" id="ai-tab-debug" type="button" role="tab" :aria-selected="tab === 'debug'" :tabindex="tab === 'debug' ? 0 : -1"
          aria-controls="ai-panel-debug" title="查看请求链路与诊断信息" data-testid="ai-tab-debug" @click="tab = 'debug'">
          <i :class="{ on: request.debug }" aria-hidden="true" />Debug<span v-if="logCount" class="mono">{{ logCount }}</span>
        </button>
      </div>
      <button type="button" class="collapse" aria-label="收起右侧面板" title="收起右侧面板" @click="emit('close')"><AppIcon name="chevron-right" :size="14" /></button>
    </div>
    <div v-if="tab === 'debug'" id="ai-panel-debug" class="debug" role="tabpanel" aria-labelledby="ai-tab-debug">
      <AiDebugPanel v-model="request.debug" :logs="request.logs" :submitted="request.submitted" :model="request.model?.displayName"
        :effort="effort" :meter="meter" @clear="request.clearLogs" />
    </div>
    <div v-else id="ai-panel-detail" class="detail" role="tabpanel" aria-labelledby="ai-tab-detail" data-testid="ai-inspector-detail">
      <template v-if="icon">
        <div class="insp-head">
          <h3><span :title="icon.name">{{ icon.name }}</span><code>#{{ icon.code }}</code></h3>
          <div class="insp-tools">
            <button type="button" class="btn btn-xs" :aria-pressed="grid" title="显示或隐藏参考网格" @click="grid = !grid">{{ grid ? '网格开' : '网格关' }}</button>
            <button type="button" class="btn btn-xs" title="切换浅底或深底" @click="studio.dark = !studio.dark">{{ studio.dark ? '浅底' : '深底' }}</button>
            <button type="button" class="btn btn-xs" title="下载 SVG" aria-label="下载 SVG" @click="download">SVG</button>
          </div>
        </div>
        <div v-if="refining" class="insp-scroll refine" @keydown.esc.prevent.stop="closeRefine">
          <AiRefinePad ref="pad" v-model="region" :svg="tuning.svg" :dark="studio.dark" />
          <p class="readout"><span class="mono">{{ regionLabel(region) }}</span>拖动框选要改的部分，建议外扩 1–2 格</p>
          <label class="wish">这一块要怎么改
            <textarea v-model="wish" rows="3" :maxlength="AI_PROMPT_MAX" placeholder="如：把勾改粗一点，末端改成圆头" data-testid="ai-refine-prompt" />
          </label>
          <div class="pair">
            <button type="button" class="btn btn-xs" @click="closeRefine">取消</button>
            <button type="button" class="btn btn-xs btn-blue" :disabled="!wish.trim() || !studio.ready" data-testid="ai-refine-start" @click="startRefine">开始精修</button>
          </div>
          <p class="note">精修结果会另存为新版本，#{{ icon.code }} 保持不变。</p>
        </div>
        <div v-else class="insp-scroll">
          <div class="insp-stage" :class="surface"><AiGlyph :svg="tuning.svg" :size="88" /></div>
          <div class="insp-sizes-row" :class="surface[0]">
            <div v-for="size in sizes" :key="size"><div class="insp-size-box"><AiGlyph :svg="tuning.svg" :size="size" /></div><span>{{ size }}px</span></div>
          </div>
          <div class="pair">
            <button type="button" class="btn btn-xs" :class="{ on: compared }" data-testid="ai-inspector-compare" @click="emit('compare', icon.id)">{{ compared ? '移出对比' : '加入对比' }}</button>
            <button type="button" class="btn btn-xs" :disabled="readonly" data-testid="ai-inspector-mention" @click="emit('mention', icon)">引用到对话</button>
          </div>
          <section class="fold">
            <button type="button" class="fold-trigger" :aria-expanded="tuneOpen" aria-controls="ai-tune-body" data-testid="ai-tune-toggle" @click="tuneOpen = !tuneOpen">
              <span>手动微调</span><small>{{ tuneOpen ? '收起' : '展开' }}</small>
            </button>
            <div v-if="tuning.tune" v-show="tuneOpen" id="ai-tune-body" class="fold-body">
              <div class="tune-row"><span>线条粗细</span>
                <RSlider :model-value="tuning.tune.stroke" :min="tuning.minStroke" :max="TUNE_STROKE_MAX" :step="0.05" :disabled="readonly"
                  aria-label="线条粗细" @update:model-value="tuning.adjust({ stroke: $event })" />
                <output>{{ tuning.tune.stroke.toFixed(2) }}</output></div>
              <div class="tune-row"><span>边角圆润</span>
                <RSlider :model-value="tuning.tune.radius" :min="0" :max="3" :step="0.1" :disabled="readonly"
                  aria-label="边角圆润" @update:model-value="tuning.adjust({ radius: $event })" />
                <output>{{ tuning.tune.radius.toFixed(1) }}</output></div>
              <div class="tune-row"><span>整体大小</span>
                <RSlider :model-value="tuning.tune.scale" :min="85" :max="115" :step="1" :disabled="readonly"
                  aria-label="整体大小" @update:model-value="tuning.adjust({ scale: $event })" />
                <output>{{ tuning.tune.scale }}%</output></div>
              <div class="trio">
                <button type="button" class="btn btn-xs" :disabled="readonly" @click="tuning.adjust(rotateTune(tuning.tune))">旋转 90°</button>
                <button type="button" class="btn btn-xs" :disabled="readonly" @click="tuning.adjust(flipTune(tuning.tune))">水平翻转</button>
                <button ref="refineTrigger" type="button" class="btn btn-xs" :disabled="!studio.ready" data-testid="ai-refine-open"
                  :title="studio.ready ? '框选一部分，让 AI 只改这里' : '当前不能发起精修，等正在处理的内容完成后再试'" @click="openRefine">局部精修</button>
              </div>
              <div class="pair">
                <button type="button" class="btn btn-xs" :disabled="readonly || !tuning.undoCount" data-testid="ai-tune-undo" @click="tuning.undo()">撤销 ({{ tuning.undoCount }})</button>
                <button type="button" class="btn btn-xs" :disabled="readonly || !tuning.redoCount" data-testid="ai-tune-redo" @click="tuning.redo()">重做 ({{ tuning.redoCount }})</button>
              </div>
              <p v-if="tuning.error" class="error" role="alert">{{ tuning.error }}</p>
              <p v-else class="note">{{ tuning.saving ? '正在保存…' : copies ? `调整后另存为手调副本，#${icon.code} 保持不变。` : '调整会自动保存到这份副本。' }}</p>
            </div>
          </section>
          <section class="fold">
            <button type="button" class="fold-trigger" :aria-expanded="branchOpen" aria-controls="ai-branch-body" data-testid="ai-branch-toggle" @click="branchOpen = !branchOpen">
              <span>分支</span><small><span :title="branchSummary">{{ branchSummary }}</span><AppIcon :name="branchOpen ? 'chevron-down' : 'chevron-right'" :size="11" /></small>
            </button>
            <div v-show="branchOpen" id="ai-branch-body" class="branch" :class="surface[0]">
              <!-- 分组标题放在各组第一行里。点开任意一项后其余行不移动，键盘焦点留在原处。 -->
              <ol>
                <li v-for="(node, i) in nodes" :key="node.icon.id" :class="[node.side, { stem: node.side === 'from' || (nodes[i + 1]?.depth ?? 0) > node.depth }]" :style="{ '--depth': Math.min(node.depth, 5) }">
                  <b v-if="sides[node.side] && node.side !== nodes[i - 1]?.side" class="side">{{ sides[node.side] }}</b>
                  <button type="button" :aria-current="node.side === 'self' || undefined" :title="'定位到 #' + node.icon.code" @click="emit('locate', node.icon.id)">
                    <span class="thumb"><AiGlyph :svg="node.icon.svg" :size="20" /></span>
                    <span class="names"><b><span>{{ node.icon.name }}</span> <code>#{{ node.icon.code }}</code></b><small>第 {{ node.icon.turn }} 轮 · {{ variantLabel(node.icon) }}</small></span>
                    <i v-if="node.side === 'self'">当前</i><i v-if="node.icon.committedIconId" class="done">已入稿</i>
                  </button>
                </li>
              </ol>
              <p v-if="!count('to')" class="note">还没有去向，继续修改得到的图标会列在这里。</p>
            </div>
          </section>
        </div>
        <div v-if="!refining" class="insp-footer">
          <button v-if="icon.committedIconId" type="button" class="btn" disabled>已加入草稿</button>
          <button v-else type="button" class="btn btn-blue" :disabled="readonly" data-testid="ai-inspector-commit" @click="emit('commit', icon)">加入草稿</button>
        </div>
      </template>
      <template v-else>
        <div class="insp-head">
          <h3><span>{{ reference ? '参考 · ' + title : '项目打样基准' }}</span></h3>
          <div v-if="reference" class="insp-tools"><button type="button" class="btn btn-xs" title="切换浅底或深底" @click="studio.dark = !studio.dark">{{ studio.dark ? '浅底' : '深底' }}</button></div>
        </div>
        <div class="insp-scroll">
          <template v-if="reference">
            <div class="insp-stage grid" :class="surface[0]"><SvgGlyph v-bind="getIconPreview(reference)" :size="88" /></div>
            <div class="insp-sizes-row" :class="surface[0]">
              <div v-for="size in sizes" :key="size"><div class="insp-size-box"><SvgGlyph v-bind="getIconPreview(reference)" :size="size" /></div><span>{{ size }}px</span></div>
            </div>
            <dl><dt>参考标识</dt><dd>{{ reference.slug }}</dd><dt>基准尺寸</dt><dd>24 × 24</dd><dt>默认描边</dt><dd>{{ referenceStroke }}</dd></dl>
          </template>
          <template v-else>
            <div class="blueprint" aria-hidden="true"><div><span>24 × 24</span></div></div>
            <dl><dt>目标项目</dt><dd>{{ project.name }}</dd><dt>线上版本</dt><dd>{{ release }}</dd>
              <dt>默认网格</dt><dd>24 × 24 · 2px 留白</dd><dt>推荐描边</dt><dd>1.75px</dd></dl>
            <p v-if="studio.icons.length" class="note">点一下对话里的图标，就能在这里看大图、微调或加入草稿。</p>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.inspector, .detail, .debug { display: flex; flex-direction: column; min-height: 0; }
.inspector { height: 100%; }
.detail, .debug { flex: 1; }
.debug > * { flex: 1; }
.insp-mode-bar { flex: none; display: flex; align-items: stretch; justify-content: space-between; height: 36px; padding: 0 8px 0 14px; border-bottom: 1px solid var(--line); background: var(--bg); }
.tabs { display: flex; gap: 18px; }
.tabs button { position: relative; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--ink-2); }
.tabs button:hover { color: var(--ink); }
.tabs button[aria-selected='true'] { color: var(--accent); }
.tabs button[aria-selected='true']::after { content: ''; position: absolute; inset: auto 0 -1px; height: 2px; background: var(--accent); }
.tabs i { width: 6px; height: 6px; background: var(--line-strong); }
.tabs i.on { background: var(--mint); }
.tabs .mono { font-size: 10.5px; font-variant-numeric: tabular-nums; color: inherit; }
.collapse { align-self: center; width: 24px; height: 24px; display: grid; place-items: center; color: var(--ink-3); }
.collapse:hover { background: var(--accent-soft); color: var(--accent); }
.insp-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; border-bottom: 1px solid var(--line); background: var(--bg-subtle); }
h3 { min-width: 0; display: flex; align-items: baseline; gap: 6px; font-size: 13.5px; font-weight: 600; }
h3 span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
h3 code { flex: none; font: 600 12px var(--mono); color: var(--accent); }
.insp-tools { flex: none; display: inline-flex; gap: 4px; }
.insp-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; display: flex; flex-direction: column; gap: 12px; padding: 14px; }
.insp-scroll > * { flex: none; }
.insp-stage { display: grid; place-items: center; height: 176px; border: 1px solid var(--line-strong); background: var(--specimen-bg); color: var(--specimen-ink); }
.insp-stage.grid, .blueprint {
  --wire: color-mix(in srgb, var(--specimen-line, var(--line)) 62%, transparent);
  background: linear-gradient(to right, var(--wire) 1px, transparent 1px) 0 0 / 16px 16px, linear-gradient(to bottom, var(--wire) 1px, transparent 1px) 0 0 / 16px 16px, var(--specimen-bg, var(--bg));
}
/* 四列必须撑满等宽，否则图形和文字会偏向一侧。 */
.insp-sizes-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); place-items: stretch; border: 1px solid var(--specimen-line); background: var(--specimen-bg); color: var(--specimen-ink); }
.insp-sizes-row > div { min-width: 0; padding: 10px 4px 8px; }
.insp-sizes-row > div + div { border-left: 1px solid var(--specimen-line); }
.insp-size-box { display: flex; align-items: center; justify-content: center; width: 100%; height: 50px; }
.insp-sizes-row > div > span { display: block; width: 100%; margin-top: 6px; text-align: center; font: 10px var(--mono); color: var(--specimen-ink-2); }
.insp-size-box :deep(.svg-glyph) { flex: none; }
.pair, .trio { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.trio { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.pair .on { color: var(--accent); border-color: var(--accent); background: var(--soft); }
.fold { border: 1px solid var(--line); background: var(--bg); }
.fold-trigger { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; font-size: 12px; font-weight: 600; text-align: left; }
.fold-trigger:hover { background: var(--bg-subtle); }
.fold-trigger > span { flex: none; }
.fold-trigger small { min-width: 0; display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 400; color: var(--ink-2); }
.fold-trigger small span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fold-trigger svg { flex: none; }
.fold-body { display: flex; flex-direction: column; gap: 9px; margin: 0; padding: 10px 12px 12px; border-top: 1px solid var(--line); font-size: 12px; }
.tune-row { display: grid; grid-template-columns: 52px minmax(0, 1fr) 40px; align-items: center; gap: 10px; min-height: 24px; }
.tune-row output { text-align: right; font: 11.5px var(--mono); font-variant-numeric: tabular-nums; }
.branch { padding: 5px 0; border-top: 1px solid var(--line); }
.branch ol { margin: 0; padding: 0; list-style: none; }
.branch li { position: relative; }
.side { display: block; padding: 6px 12px 2px; font-size: 10.5px; font-weight: 400; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.branch button { position: relative; width: 100%; display: flex; align-items: flex-start; gap: 9px; padding: 5px 12px 5px calc(12px + var(--depth) * 18px); text-align: left; }
.branch button:hover { background: var(--bg-subtle); }
.branch button[aria-current] { background: var(--soft); }
/* 来源连成一条线，直到当前图标。去向按层级缩进，竖线接着上一层的图往下。 */
.stem button::after { content: ''; position: absolute; left: calc(26px + var(--depth) * 18px); top: 36px; bottom: 0; width: 1px; background: var(--line-strong); }
.from { z-index: 1; }
.from button::after { bottom: -8px; }
.to::before {
  content: ''; position: absolute; z-index: 1; inset: 0 auto 0 26px; width: calc(var(--depth) * 18px); pointer-events: none;
  background: repeating-linear-gradient(90deg, var(--line-strong) 0 1px, transparent 1px 18px);
}
.thumb { flex: none; width: 28px; height: 28px; margin-top: 3px; display: grid; place-items: center; border: 1px solid var(--line-strong); background: var(--specimen-bg); color: var(--specimen-ink); }
[aria-current] .thumb { border-color: var(--accent); }
.names { flex: 1; min-width: 0; display: grid; }
.names :is(b span, small) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 同一分支里名称多半相同，靠编号区分，所以放不下时编号换行，不截断。 */
.names b { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 4px; font-size: 12px; font-weight: 600; line-height: 1.5; }
.names code { font: 11px var(--mono); color: var(--accent); overflow-wrap: anywhere; }
.names small { font-size: 10.5px; line-height: 1.45; color: var(--ink-2); }
.branch i { flex: none; align-self: center; padding: 0 5px; border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); font: normal 10.5px/1.6 var(--sans); color: var(--accent); }
.branch .done { border-color: color-mix(in srgb, var(--mint) 45%, var(--line)); color: var(--mint); }
.branch .note { padding: 6px 12px 3px; }
.note, .readout, .error { margin: 0; font-size: 11.5px; line-height: 1.6; color: var(--ink-2); }
.error { padding: 5px 8px; border: 1px solid var(--danger); background: var(--danger-soft); color: var(--danger); }
.readout { display: grid; gap: 1px; }
.readout .mono { font-size: 11px; color: var(--ink); font-variant-numeric: tabular-nums; }
.wish { display: grid; gap: 5px; font-size: 12px; font-weight: 600; }
.wish textarea { width: 100%; padding: 7px 9px; border: 1px solid var(--line-strong); background: var(--bg); color: var(--ink); font: 400 12.5px/1.6 var(--sans); resize: vertical; }
.wish textarea:focus { outline: none; border-color: var(--accent); }
.blueprint { display: grid; place-items: center; height: 176px; border: 1px solid var(--line-strong); }
.blueprint > div { position: relative; display: grid; place-items: center; width: 108px; height: 108px; border: 1px dashed color-mix(in srgb, var(--accent) 48%, var(--line)); }
.blueprint > div::before, .blueprint > div::after { content: ''; position: absolute; background: color-mix(in srgb, var(--accent) 26%, transparent); }
.blueprint > div::before { inset: 50% 0 auto; height: 1px; }
.blueprint > div::after { inset: 0 auto 0 50%; width: 1px; }
.blueprint span { position: relative; z-index: 1; padding: 2px 6px; border: 1px solid var(--line); background: var(--bg); font: 11px var(--mono); color: var(--ink-2); }
dl { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: 6px 8px; margin: 0; padding: 10px 12px; border: 1px solid var(--line); background: var(--bg); font-size: 11.5px; }
dt { color: var(--ink-3); }
dd { margin: 0; font-family: var(--mono); overflow-wrap: anywhere; }
.insp-footer { flex: none; display: grid; padding: 12px 14px calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: var(--bg); }
:is(.tabs button, .collapse, .fold-trigger, .branch button):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (max-width: 820px) { .wish textarea { font-size: 16px; } }
</style>
