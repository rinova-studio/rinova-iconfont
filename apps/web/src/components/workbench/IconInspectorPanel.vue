<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import { saveBlob } from '../../utils/download';
import AppIcon from '../base/AppIcon.vue';
import RSlider from '../base/RSlider.vue';
import ManualCopyModal from '../base/ManualCopyModal.vue';
import SvgGlyph from '../SvgGlyph.vue';

export interface InspectorIconData {
  id: string;
  slug: string;
  displayName: string;
  svg: string;
  originalSvg: string;
  preserveColor: boolean;
  mode: 'font' | 'svg-only';
  unicodeText: string;
  baseClass: string;
  prefix: string;
  groupName?: string | null;
  groupId?: string | null;
  keywords: string[];
  scale: number;
  offsetX: number;
  offsetY: number;
  license?: string | null;
  sourceLabel?: string;
}

export interface InspectorDraftPatch {
  displayName: string;
  keywords: string[];
  scale: number;
  offsetX: number;
  offsetY: number;
}

const props = withDefaults(
  defineProps<{
    icon: InspectorIconData | null;
    editable?: boolean;
    specimenBg?: 'light' | 'dark';
    saveState?: 'saved' | 'dirty' | 'saving' | 'error';
    saveError?: string;
    inBasket?: boolean;
    aiEnabled?: boolean;
  }>(),
  {
    editable: false,
    specimenBg: 'light',
    saveState: 'saved',
    saveError: '',
    inBasket: false,
    aiEnabled: false,
  },
);

const emit = defineEmits<{
  close: [];
  'update:specimenBg': [val: 'light' | 'dark'];
  save: [patch: InspectorDraftPatch];
  dirtyChange: [dirty: boolean];
  toggleBasket: [];
  openAiAdjust: [];
  openManualAdjust: [];
}>();

const toast = useToastStore();

const showGuides = ref(true);
const manualCopyTitle = ref('');
const manualCopyText = ref('');

// Draft edit local fields
const draftName = ref('');
const draftKeywords = ref('');
const draftScale = ref(100);
const draftOffsetX = ref(0);
const draftOffsetY = ref(0);

function syncFromIcon(icon: InspectorIconData | null): void {
  if (!icon) {
    return;
  }
  draftName.value = icon.displayName;
  draftKeywords.value = icon.keywords.join(', ');
  draftScale.value = icon.scale;
  draftOffsetX.value = icon.offsetX;
  draftOffsetY.value = icon.offsetY;
}

watch(
  () => props.icon?.id,
  () => {
    syncFromIcon(props.icon);
  },
  { immediate: true },
);

watch(
  () => [
    props.icon?.displayName,
    props.icon?.keywords.join(','),
    props.icon?.scale,
    props.icon?.offsetX,
    props.icon?.offsetY,
  ],
  () => {
    if (props.saveState === 'saved') {
      syncFromIcon(props.icon);
    }
  },
);

const parsedKeywords = computed(() =>
  draftKeywords.value
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean),
);

const isDirty = computed(() => {
  if (!props.editable || !props.icon) {
    return false;
  }
  return (
    draftName.value.trim() !== props.icon.displayName ||
    parsedKeywords.value.join(',') !== props.icon.keywords.join(',') ||
    Math.abs(draftScale.value - props.icon.scale) > 0.001 ||
    Math.abs(draftOffsetX.value - props.icon.offsetX) > 0.01 ||
    Math.abs(draftOffsetY.value - props.icon.offsetY) > 0.01
  );
});

watch(isDirty, (val) => {
  emit('dirtyChange', val);
});

const fullClassName = computed(() =>
  props.icon ? `${props.icon.prefix}${props.icon.slug}` : '',
);

const htmlSnippet = computed(() => {
  if (!props.icon) {
    return '';
  }
  if (props.icon.mode === 'svg-only') {
    return `<img src="./svg/${props.icon.slug}.svg" width="20" height="20" alt="${props.icon.displayName}" />`;
  }
  return `<i class="${props.icon.baseClass} ${fullClassName.value}" aria-hidden="true"></i>`;
});

const svgPathData = computed(() => {
  if (!props.icon) {
    return '';
  }
  const matches = [...props.icon.svg.matchAll(/\bd="([^"]+)"/g)].map((m) => m[1]);
  return matches.length > 0 ? matches.join('\n') : props.icon.svg;
});

const previewScale = computed(() => (props.editable ? draftScale.value : 100));
const previewOffsetX = computed(() => (props.editable ? draftOffsetX.value : 0));
const previewOffsetY = computed(() => (props.editable ? draftOffsetY.value : 0));

async function copyText(title: string, text: string): Promise<void> {
  const ok = await writeClipboardText(text);
  if (ok) {
    toast.show(`已${title}`);
  } else {
    manualCopyTitle.value = title;
    manualCopyText.value = text;
  }
}

function downloadSingleSvg(): void {
  if (!props.icon) {
    return;
  }
  const blob = new Blob([props.icon.svg], { type: 'image/svg+xml;charset=utf-8' });
  saveBlob(blob, `${props.icon.slug}.svg`);
  toast.show(`已下载 ${props.icon.slug}.svg`);
}

function resetOptical(): void {
  draftScale.value = 100;
  draftOffsetX.value = 0;
  draftOffsetY.value = 0;
}

function submitSave(): void {
  if (!props.icon || !props.editable) {
    return;
  }
  emit('save', {
    displayName: draftName.value.trim() || props.icon.displayName,
    keywords: parsedKeywords.value,
    scale: Math.round(draftScale.value),
    offsetX: Math.round(draftOffsetX.value),
    offsetY: Math.round(draftOffsetY.value),
  });
}

function getCurrentPatch(): InspectorDraftPatch | null {
  if (!props.icon) {
    return null;
  }
  return {
    displayName: draftName.value.trim() || props.icon.displayName,
    keywords: parsedKeywords.value,
    scale: Number(draftScale.value.toFixed(2)),
    offsetX: Math.round(draftOffsetX.value),
    offsetY: Math.round(draftOffsetY.value),
  };
}

function discardDraft(): void {
  syncFromIcon(props.icon);
  emit('dirtyChange', false);
}

defineExpose({
  isDirty,
  getCurrentPatch,
  discardDraft,
});
</script>

<template>
  <aside
    v-if="icon"
    class="inspector-panel"
    aria-label="图标检查器"
    data-testid="icon-inspector"
  >
    <div class="inspector-head">
      <div class="inspector-title-group">
        <h3>{{ icon.displayName }}</h3>
        <span class="mono inspector-slug">{{ icon.slug }} · {{ icon.unicodeText }}</span>
      </div>
      <div class="inspector-head-actions">
        <button
          type="button"
          class="btn btn-sm"
          :class="{ 'btn-blue': inBasket }"
          :title="inBasket ? '已在图标篮中' : '加入图标篮'"
          @click="emit('toggleBasket')"
        >
          <AppIcon name="cart" :size="13" />
          <span>{{ inBasket ? '已在篮中' : '加图标篮' }}</span>
        </button>
        <button
          type="button"
          class="btn btn-sm btn-icon"
          aria-label="关闭检查器"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </div>
    </div>

    <div class="inspector-body">
      <!-- 24x24 optical stage -->
      <section class="inspector-stage-wrap">
        <div class="stage-toolbar">
          <div class="seg-filter seg-compact">
            <button
              type="button"
              class="seg-btn"
              :class="{ active: specimenBg === 'light' }"
              @click="emit('update:specimenBg', 'light')"
            >
              浅底
            </button>
            <button
              type="button"
              class="seg-btn"
              :class="{ active: specimenBg === 'dark' }"
              @click="emit('update:specimenBg', 'dark')"
            >
              深底
            </button>
          </div>
          <button
            type="button"
            class="btn btn-xs"
            :class="{ 'btn-ink': showGuides }"
            @click="showGuides = !showGuides"
          >
            {{ showGuides ? '隐藏基准线' : '显示基准线' }}
          </button>
        </div>

        <div
          class="optical-stage"
          :class="specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light'"
        >
          <div class="optical-box">
            <svg
              v-if="showGuides"
              class="optical-guides"
              viewBox="0 0 120 120"
              aria-hidden="true"
            >
              <rect x="12" y="12" width="96" height="96" fill="none" stroke="var(--accent)" stroke-dasharray="3 3" opacity="0.55" />
              <line x1="60" y1="0" x2="60" y2="120" stroke="var(--accent)" stroke-dasharray="2 3" opacity="0.4" />
              <line x1="0" y1="60" x2="120" y2="60" stroke="var(--accent)" stroke-dasharray="2 3" opacity="0.4" />
            </svg>
            <SvgGlyph
              :svg="icon.svg"
              :size="76"
              :preserve-color="icon.preserveColor"
              :scale="previewScale"
              :offset-x="previewOffsetX"
              :offset-y="previewOffsetY"
            />
          </div>
          <div class="size-strip">
            <div v-for="sz in [16, 20, 24, 32]" :key="sz" class="size-item">
              <span class="size-glyph">
                <SvgGlyph
                  :svg="icon.svg"
                  :size="sz"
                  :preserve-color="icon.preserveColor"
                  :scale="previewScale"
                  :offset-x="previewOffsetX"
                  :offset-y="previewOffsetY"
                />
              </span>
              <span class="mono">{{ sz }}px</span>
            </div>
          </div>
        </div>
      </section>

      <!-- Real component previews -->
      <section class="inspector-section">
        <div class="section-label">真实界面预览</div>
        <div
          class="context-previews"
          :class="specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light'"
        >
          <div class="ctx-btn-sample">
            <SvgGlyph
              :svg="icon.svg"
              :size="15"
              :preserve-color="icon.preserveColor"
              :scale="previewScale"
              :offset-x="previewOffsetX"
              :offset-y="previewOffsetY"
            />
            <span>{{ icon.displayName }}</span>
          </div>
          <div class="ctx-list-sample">
            <SvgGlyph
              :svg="icon.svg"
              :size="16"
              :preserve-color="icon.preserveColor"
              :scale="previewScale"
              :offset-x="previewOffsetX"
              :offset-y="previewOffsetY"
            />
            <span>导航菜单项 · {{ icon.slug }}</span>
          </div>
        </div>
      </section>

      <!-- Copy actions (R06 explicit labels) -->
      <section class="inspector-section">
        <div class="section-label">快速复制与下载</div>
        <div class="copy-actions-grid">
          <button type="button" class="btn btn-blue" @click="copyText('复制 HTML', htmlSnippet)">
            <AppIcon name="copy" :size="14" />
            <span>复制 HTML</span>
          </button>
          <button
            v-if="icon.mode === 'font'"
            type="button"
            class="btn"
            @click="copyText('复制类名', fullClassName)"
          >
            <AppIcon name="copy" :size="14" />
            <span>复制类名</span>
          </button>
          <button
            type="button"
            class="btn"
            @click="copyText('复制 SVG 路径', svgPathData)"
          >
            <AppIcon name="copy" :size="14" />
            <span>复制 SVG 路径</span>
          </button>
          <button type="button" class="btn" @click="downloadSingleSvg">
            <AppIcon name="download" :size="14" />
            <span>下载 SVG</span>
          </button>
        </div>
        <pre class="code inspector-code">{{ htmlSnippet }}</pre>
      </section>

      <!-- Draft edit section (editable mode only) -->
      <section v-if="editable" class="inspector-section inspector-edit">
        <div class="section-head-row">
          <div class="section-label">草稿图标调整</div>
          <span
            class="tag"
            :class="{
              'tag-mint': !isDirty && saveState === 'saved',
              'tag-warn': isDirty || saveState === 'dirty',
              'tag-accent': saveState === 'saving',
              'tag-danger': saveState === 'error',
            }"
            data-testid="inspector-save-state"
          >
            {{
              saveState === 'saving'
                ? '保存中...'
                : saveState === 'error'
                  ? '保存失败'
                  : isDirty
                    ? '有未保存修改'
                    : '已保存'
            }}
          </span>
        </div>

        <div class="edit-launch-row">
          <button
            type="button"
            class="btn btn-ai"
            @click="emit('openAiAdjust')"
          >
            <AppIcon name="sparkle" :size="14" />
            <span>✦ AI 调整</span>
          </button>
          <button
            type="button"
            class="btn"
            @click="emit('openManualAdjust')"
          >
            <AppIcon name="crop" :size="14" />
            <span>手动微调</span>
          </button>
        </div>

        <div class="field">
          <label class="field-label">显示名称</label>
          <input v-model="draftName" type="text" class="input" placeholder="如：搜索" />
        </div>

        <div class="field">
          <label class="field-label">检索关键词（逗号分隔）</label>
          <input
            v-model="draftKeywords"
            type="text"
            class="input"
            placeholder="如：查询, 放大镜, search"
          />
        </div>

        <div class="optical-sliders">
          <div class="slider-row">
            <div class="slider-label">
              <span>光学缩放</span>
              <span class="mono">{{ Math.round(draftScale) }}%</span>
            </div>
            <RSlider
              v-model="draftScale"
              :min="50"
              :max="150"
              :step="2"
              width="100%"
              aria-label="光学缩放"
            />
          </div>

          <div class="slider-row">
            <div class="slider-label">
              <span>水平位移 X</span>
              <span class="mono">{{ draftOffsetX }}%</span>
            </div>
            <RSlider
              v-model="draftOffsetX"
              :min="-30"
              :max="30"
              :step="1"
              width="100%"
              aria-label="水平位移 X"
            />
          </div>

          <div class="slider-row">
            <div class="slider-label">
              <span>垂直位移 Y</span>
              <span class="mono">{{ draftOffsetY }}%</span>
            </div>
            <RSlider
              v-model="draftOffsetY"
              :min="-30"
              :max="30"
              :step="1"
              width="100%"
              aria-label="垂直位移 Y"
            />
          </div>
        </div>

        <div v-if="saveError" class="form-error" role="alert">{{ saveError }}</div>

        <div class="edit-save-bar">
          <button type="button" class="btn btn-sm" @click="resetOptical">
            <AppIcon name="undo" :size="13" />
            <span>重置光学参数</span>
          </button>
          <button
            type="button"
            class="btn btn-sm btn-blue"
            :disabled="!isDirty || saveState === 'saving'"
            @click="submitSave"
          >
            {{ saveState === 'saving' ? '保存中...' : saveState === 'error' ? '重试保存' : '保存修改' }}
          </button>
        </div>
      </section>

      <!-- Metadata -->
      <section class="inspector-section inspector-meta-list">
        <div class="meta-kv">
          <span>输出模式</span>
          <span class="mono">{{ icon.mode === 'font' ? '字体 + SVG' : '纯 SVG' }}</span>
        </div>
        <div class="meta-kv">
          <span>所属分组</span>
          <span>{{ icon.groupName || '未分组' }}</span>
        </div>
        <div v-if="icon.sourceLabel" class="meta-kv">
          <span>来源</span>
          <span>{{ icon.sourceLabel }}</span>
        </div>
        <div class="meta-kv">
          <span>许可证</span>
          <span class="mono">{{ icon.license || '未标注' }}</span>
        </div>
      </section>
    </div>

    <ManualCopyModal
      :open="Boolean(manualCopyText)"
      :title="manualCopyTitle"
      :content="manualCopyText"
      @close="manualCopyText = ''"
    />
  </aside>
</template>

<style scoped>
/* Non-modal right inspector (32vw, 356–480px) per R22 */
.inspector-panel {
  width: clamp(356px, 32vw, 480px);
  flex-shrink: 0;
  border-left: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.inspector-head {
  padding: 14px 18px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.inspector-title-group {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.inspector-title-group h3 {
  font-size: 15px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspector-slug {
  font-size: 11px;
  color: var(--ink-3);
}

.inspector-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.inspector-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 18px 28px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.inspector-stage-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.stage-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.seg-compact {
  height: 28px;
}

.seg-compact .seg-btn {
  padding: 0 10px;
  font-size: 11.5px;
}

.optical-stage {
  border: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
  color: var(--specimen-ink);
  display: flex;
  flex-direction: column;
}

.optical-box {
  position: relative;
  height: 136px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 1px solid var(--specimen-line);
}

.optical-guides {
  position: absolute;
  width: 112px;
  height: 112px;
  pointer-events: none;
}

.size-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
}

.size-item {
  padding: 10px 6px;
  border-right: 1px solid var(--specimen-line);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.size-item:last-child {
  border-right: none;
}

.size-glyph {
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.size-item .mono {
  font-size: 10px;
  color: var(--specimen-ink-2);
}

.inspector-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--ink-2);
  letter-spacing: 0.03em;
}

.context-previews {
  border: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
  color: var(--specimen-ink);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ctx-btn-sample {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  align-self: flex-start;
  padding: 6px 12px;
  background: var(--accent);
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
}

.ctx-list-sample {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--specimen-line);
  background: var(--specimen-subtle);
  font-size: 12px;
}

.copy-actions-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.inspector-code {
  font-size: 11px;
  padding: 9px 11px;
}

.inspector-edit {
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.edit-launch-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.optical-sliders {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.slider-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.slider-label {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--ink-2);
}

.range-input {
  width: 100%;
  accent-color: var(--accent);
}

.edit-save-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.inspector-meta-list {
  padding-top: 12px;
  border-top: 1px solid var(--line);
  gap: 6px;
}

.meta-kv {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--ink-2);
}

@media (max-width: 960px) {
  .inspector-panel {
    width: 100%;
    height: 52dvh;
    border-left: none;
    border-top: 1px solid var(--line-strong);
  }
}
</style>
