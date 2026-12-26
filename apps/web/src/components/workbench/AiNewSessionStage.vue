<script setup lang="ts">
import type { IconItem, ProjectSummary } from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { formatVersionLabel } from '../../utils/format';
import { getIconPreview } from '../../utils/preview';
import SvgGlyph from '../SvgGlyph.vue';
import AppIcon from '../base/AppIcon.vue';
import BrandPlateIllustration from '../base/BrandPlateIllustration.vue';

const props = defineProps<{ project: ProjectSummary; icons: IconItem[]; disabled: boolean }>();
const style = defineModel<string>('style', { required: true });
const referenceId = defineModel<string>('referenceId', { required: true });
const emit = defineEmits<{ send: [text: string] }>();

const PAGE_SIZE = 12;
const STYLE_MAX = 120;
const page = ref(0);
const pages = computed(() => Math.ceil(props.icons.length / PAGE_SIZE));
const samples = computed(() => props.icons.slice(page.value * PAGE_SIZE, (page.value + 1) * PAGE_SIZE));
watch(pages, count => { page.value = Math.max(0, Math.min(page.value, count - 1)); });
const picked = computed(() => props.icons.find(icon => icon.id === referenceId.value));
const name = (icon: IconItem) => icon.displayName || icon.slug;
const release = computed(() => props.project.latestReleaseVersion
  ? '线上 ' + formatVersionLabel(props.project.latestReleaseVersion) : '尚未发布');

const words = ['线性极简 1.75px', '圆角柔和', '几何切角', '实心面性', '多色层次'];
const chosen = computed(() => style.value.split(/[、，,]/).map(part => part.trim()).filter(Boolean));
function toggleWord(word: string) {
  const next = (chosen.value.includes(word) ? chosen.value.filter(part => part !== word) : [...chosen.value, word]).join('、');
  if (next.length <= STYLE_MAX) style.value = next;
}

const starters = [
  { label: '导航套件', text: '画 3 个侧边栏单色导航图标，16px 下保持清晰' },
  { label: '安全模块', text: '画 2 个简洁单色安全盾牌图标' },
  { label: '多色入口', text: '画 2 个多色风格的数据同步图标' },
  { label: '画风探讨', text: '深色背景里 16px 图标线条多粗比较稳？' },
];
</script>
<template>
  <div class="stage" data-testid="ai-new-session">
    <div class="stage-track">
      <section class="foundry">
        <div class="foundry-copy">
          <h2>为「{{ project.name }}」画新图标</h2>
          <p>可以直接选一个项目已有图标对齐画风，或者直接往下输入想法，单色、彩色和细节调整都在同一段对话里完成。</p>
          <ul><li>基准 24 × 24</li><li>描边 1.75px</li><li>{{ release }}</li></ul>
        </div>
        <div class="foundry-art"><BrandPlateIllustration /></div>
      </section>
      <section class="setup" aria-label="参考与风格">
        <div v-if="icons.length" class="setup-block">
          <div class="setup-head">
            <b>参考项目已有图标（可选）</b>
            <span>{{ picked ? `已选「${name(picked)}」作风格对齐 · 再点取消` : '点击任意样本，新画图标自动对齐它的线条和体量' }}</span>
            <span v-if="pages > 1" class="pager">
              <button type="button" aria-label="上一组样本" :disabled="!page" @click="page--"><AppIcon name="chevron-left" :size="12" /></button>
              <span class="mono">{{ page + 1 }}/{{ pages }}</span>
              <button type="button" aria-label="下一组样本" :disabled="page + 1 >= pages" @click="page++"><AppIcon name="chevron-right" :size="12" /></button>
            </span>
          </div>
          <div class="samples" role="group" aria-label="参考样本">
            <button v-for="icon in samples" :key="icon.id" type="button" class="sample" :aria-pressed="icon.id === referenceId"
              :title="name(icon) + ' · ' + icon.slug" @click="referenceId = icon.id === referenceId ? '' : icon.id">
              <SvgGlyph v-bind="getIconPreview(icon)" :size="26" /><span>{{ name(icon) }}</span>
            </button>
          </div>
        </div>
        <div class="setup-block">
          <div class="setup-head">
            <label for="ai-style"><b>风格偏好（可选）</b></label>
            <span>不填则自由探索，也可以直接用下面的常用风格词</span>
          </div>
          <input id="ai-style" v-model="style" type="text" class="input" :maxlength="STYLE_MAX" autocomplete="off"
            placeholder="如：线性极简、线条 1.75px、2px 安全留白…" />
          <div class="words">
            <button v-for="word in words" :key="word" type="button" class="btn btn-xs" :aria-pressed="chosen.includes(word)" @click="toggleWord(word)">{{ word }}</button>
          </div>
        </div>
      </section>
      <section class="starters" aria-label="快捷起手">
        <button v-for="row in starters" :key="row.label" type="button" :disabled="disabled" @click="emit('send', row.text)">
          <span class="starter-tag">{{ row.label }}</span><span class="starter-text">{{ row.text }}</span>
          <span class="starter-send">发送<AppIcon name="external" :size="12" /></span>
        </button>
      </section>
    </div>
  </div>
</template>
<style scoped>
.stage { flex: 1; min-height: 150px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.stage-track { display: grid; gap: 22px; max-width: 780px; margin: 0 auto; padding: 22px clamp(14px, 3vw, 32px) 26px; }
.foundry {
  position: relative; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr); align-items: center; gap: 18px;
  padding: 22px 24px; border: 1px solid var(--line-strong);
  background: radial-gradient(circle, var(--dot-color) 1px, transparent 1px) 0 0 / 18px 18px, var(--bg-vellum);
}
.foundry-copy { display: grid; gap: 10px; min-width: 0; }
h2 { font-size: 20px; font-weight: 700; line-height: 1.4; overflow-wrap: anywhere; }
.foundry p { margin: 0; font-size: 13px; line-height: 1.7; color: var(--ink-2); }
.foundry ul { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.foundry li { padding: 2px 8px; border: 1px solid var(--line-strong); background: var(--bg); font: 11px/1.7 var(--mono); color: var(--ink-2); }
.foundry-art { min-width: 0; }
.setup { display: grid; border: 1px solid var(--line); background: var(--bg); }
.setup-block { display: grid; gap: 9px; padding: 13px 14px 14px; }
.setup-block + .setup-block { border-top: 1px solid var(--line); }
.setup-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
.setup-head b { font-size: 12px; font-weight: 600; }
.setup-head > span:not(.pager) { flex: 1; min-width: 12em; font-size: 11.5px; color: var(--ink-2); }
.pager { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--ink-2); }
.pager button { width: 24px; height: 24px; display: grid; place-items: center; border: 1px solid var(--line); background: var(--bg); }
.pager button:hover:not(:disabled) { color: var(--accent); border-color: var(--accent); }
.pager button:disabled { opacity: .4; }
.samples { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.sample {
  position: relative; display: grid; justify-items: center; gap: 6px; min-width: 0; padding: 11px 6px 8px;
  border: 1px solid var(--line); background: var(--bg-subtle); color: var(--ink); transition: background .14s var(--ease), border-color .14s var(--ease);
}
.sample span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--ink-2); }
.sample:hover { border-color: var(--line-strong); background: var(--bg-well); }
.sample[aria-pressed='true'] { background: var(--soft); }
.sample[aria-pressed='true']::after { content: ''; position: absolute; inset: -1px; border: 2px solid var(--accent); pointer-events: none; }
.input { height: 32px; min-height: 32px; font-size: 12.5px; }
.words { display: flex; flex-wrap: wrap; gap: 6px; }
.words .btn[aria-pressed='true'] { color: var(--accent); border-color: var(--accent); background: var(--soft); }
.starters { border-top: 1px solid var(--line-strong); }
.starters button {
  width: 100%; display: grid; grid-template-columns: 76px minmax(0, 1fr) auto; align-items: center; gap: 12px;
  padding: 11px 6px; border-bottom: 1px solid var(--line); text-align: left; font-size: 13px; transition: background .14s var(--ease);
}
.starters button:hover:not(:disabled) { background: var(--soft); }
.starters button:disabled { opacity: .5; cursor: not-allowed; }
.starter-tag { font: 11px var(--mono); color: var(--ink-3); }
.starter-text { min-width: 0; color: var(--ink); }
.starter-send { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--accent); white-space: nowrap; }
:is(.sample, .starters button, .pager button):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (max-width: 720px) {
  .foundry { grid-template-columns: minmax(0, 1fr); padding: 18px 16px; }
  .foundry-art { display: none; }
  .samples { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stage-track { gap: 16px; padding-block: 14px 18px; }
  .starters button { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; }
  .starter-tag { grid-column: 1 / -1; }
}
</style>
