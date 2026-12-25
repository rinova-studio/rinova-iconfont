<script setup lang="ts">
import type { SlugHistoryInfo } from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import { saveBlob } from '../../utils/download';
import AppIcon from '../base/AppIcon.vue';
import { hasActiveModalLayer, hasActivePopperLayer } from '../base/escape-guard';
import ManualCopyModal from '../base/ManualCopyModal.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RSlider from '../base/RSlider.vue';
import SvgGlyph from '../SvgGlyph.vue';
import IconRenameControl from './IconRenameControl.vue';
import {
  ICON_SLUG_MAX_LENGTH,
  buildIndependentRenamePayload,
  isDisplayNameChanged,
  isIconSlugChanged,
  normalizeIconSlug,
  resolveIconDisplayName,
  validateIconSlugEdit,
} from './icon-rename';
import {
  INSPECTOR_SCALE_MAX,
  INSPECTOR_SCALE_MIN,
  normalizeInspectorRotate,
  normalizeInspectorScale,
  pctToPx,
  pxToPct,
  resolveInspectorOffsetBound,
  type InspectorRotate,
} from './inspector-optical';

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
  rotate?: 0 | 90 | 180 | 270;
  license?: string | null;
  sourceLabel?: string;
}

export interface InspectorDraftPatch {
  slug?: string;
  displayName?: string;
  confirmHistoryReuse?: boolean;
  keywords: string[];
  scale: number;
  offsetX: number;
  offsetY: number;
  rotate: 0 | 90 | 180 | 270;
}

const props = withDefaults(
  defineProps<{
    icon: InspectorIconData | null;
    editable?: boolean;
    existingSlugs?: string[];
    specimenBg?: 'light' | 'dark';
    saveState?: 'saved' | 'dirty' | 'saving' | 'error';
    saveError?: string;
    slugSaveError?: string;
    slugHistoryReuse?: SlugHistoryInfo | null;
    inBasket?: boolean;
    aiEnabled?: boolean;
    canPrev?: boolean;
    canNext?: boolean;
  }>(),
  {
    editable: false,
    existingSlugs: () => [],
    specimenBg: 'light',
    saveState: 'saved',
    saveError: '',
    slugSaveError: '',
    slugHistoryReuse: null,
    inBasket: false,
    aiEnabled: false,
    canPrev: false,
    canNext: false,
  },
);

const emit = defineEmits<{
  close: [];
  prev: [];
  next: [];
  'update:specimenBg': [val: 'light' | 'dark'];
  save: [patch: InspectorDraftPatch];
  dirtyChange: [dirty: boolean];
  clearSlugFeedback: [];
  toggleBasket: [];
  openAiAdjust: [];
  openManualAdjust: [];
}>();

const toast = useToastStore();
const manualCopyTitle = ref('');
const manualCopyText = ref('');

// Draft edit local fields
const draftName = ref('');
const draftSlug = ref('');
const confirmHistoryReuse = ref(false);
const draftKeywords = ref('');
const draftScale = ref(100);
const draftOffsetXPx = ref(0);
const draftOffsetYPx = ref(0);
const draftRotate = ref<InspectorRotate>(0);
const renameControlRef = ref<InstanceType<typeof IconRenameControl> | null>(null);
const slugRenameControlRef = ref<InstanceType<typeof IconRenameControl> | null>(null);
const renameOpen = ref(false);
const slugRenameOpen = ref(false);

const liveDisplayName = computed(() => {
  if (!props.icon) {
    return '';
  }
  return props.editable
    ? resolveIconDisplayName(draftName.value, props.icon.slug)
    : resolveIconDisplayName(props.icon.displayName, props.icon.slug);
});

const slugChanged = computed(() =>
  Boolean(props.editable && props.icon && isIconSlugChanged(draftSlug.value, props.icon.slug)),
);

const slugValidation = computed(() => {
  if (!props.editable || !props.icon || !slugChanged.value) {
    return { ok: true as const, slug: props.icon?.slug ?? '' };
  }
  return validateIconSlugEdit(draftSlug.value, {
    currentSlug: props.icon.slug,
    existingSlugs: props.existingSlugs,
  });
});

const slugClientError = computed(() =>
  slugValidation.value.ok ? '' : slugValidation.value.error,
);

const effectiveSlugError = computed(
  () => slugClientError.value || props.slugSaveError || '',
);

function toggleHeaderRename(): void {
  if (!props.editable || props.saveState === 'saving') {
    return;
  }
  renameControlRef.value?.toggleAndFocus();
}

function openSlugRename(): void {
  if (!props.editable || props.saveState === 'saving') {
    return;
  }
  slugRenameControlRef.value?.openAndFocus(true);
}

function onSlugModelUpdate(value: string): void {
  draftSlug.value = value;
  confirmHistoryReuse.value = false;
  emit('clearSlugFeedback');
}

function onRenameEnter(): void {
  if (props.editable && isDirty.value && props.saveState !== 'saving') {
    submitSave();
  }
}

function syncFromIcon(icon: InspectorIconData | null): void {
  if (!icon) {
    return;
  }
  draftName.value = icon.displayName;
  draftSlug.value = icon.slug;
  confirmHistoryReuse.value = false;
  draftKeywords.value = icon.keywords.join(', ');
  draftScale.value = normalizeInspectorScale(icon.scale);
  draftOffsetXPx.value = pctToPx(icon.offsetX || 0);
  draftOffsetYPx.value = pctToPx(icon.offsetY || 0);
  draftRotate.value = normalizeInspectorRotate(icon.rotate);
}

const offsetXBound = computed(() =>
  resolveInspectorOffsetBound(props.icon?.offsetX, draftOffsetXPx.value),
);

const offsetYBound = computed(() =>
  resolveInspectorOffsetBound(props.icon?.offsetY, draftOffsetYPx.value),
);

watch(
  () => props.icon?.id,
  () => {
    renameControlRef.value?.close(false);
    slugRenameControlRef.value?.close(false);
    renameOpen.value = false;
    slugRenameOpen.value = false;
    syncFromIcon(props.icon);
  },
  { immediate: true },
);

watch(
  () => props.saveState,
  (next, prev) => {
    if (prev === 'saving' && next === 'saved') {
      renameControlRef.value?.close(false);
      slugRenameControlRef.value?.close(false);
      renameOpen.value = false;
      slugRenameOpen.value = false;
    }
  },
);

watch(
  () => [props.slugSaveError, props.slugHistoryReuse] as const,
  ([err, history]) => {
    if (err || history) {
      slugRenameControlRef.value?.openAndFocus(false);
    }
  },
);

watch(
  () => [
    props.icon?.slug,
    props.icon?.displayName,
    props.icon?.keywords.join(','),
    props.icon?.scale,
    props.icon?.offsetX,
    props.icon?.offsetY,
    props.icon?.rotate,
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
  const origScale = normalizeInspectorScale(props.icon.scale);
  const origXPx = pctToPx(props.icon.offsetX || 0);
  const origYPx = pctToPx(props.icon.offsetY || 0);
  const origRot = normalizeInspectorRotate(props.icon.rotate);
  return (
    isDisplayNameChanged(draftName.value, props.icon.displayName) ||
    slugChanged.value ||
    parsedKeywords.value.join(',') !== props.icon.keywords.join(',') ||
    Math.abs(draftScale.value - origScale) > 0.01 ||
    Math.abs(draftOffsetXPx.value - origXPx) > 0.01 ||
    Math.abs(draftOffsetYPx.value - origYPx) > 0.01 ||
    draftRotate.value !== origRot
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
    return `<img src="svg/${props.icon.slug}.svg" width="20" height="20" alt="${props.icon.displayName || props.icon.slug}" />`;
  }
  return `<i class="${props.icon.baseClass} ${fullClassName.value}" aria-hidden="true"></i>`;
});

const svgPathSnippet = computed(() => (props.icon ? `svg/${props.icon.slug}.svg` : ''));

const previewScale = computed(() =>
  props.editable ? draftScale.value : props.icon?.scale ?? 100,
);
const previewOffsetX = computed(() =>
  props.editable ? pxToPct(draftOffsetXPx.value) : props.icon?.offsetX ?? 0,
);
const previewOffsetY = computed(() =>
  props.editable ? pxToPct(draftOffsetYPx.value) : props.icon?.offsetY ?? 0,
);
const previewRotate = computed(() =>
  props.editable ? draftRotate.value : props.icon?.rotate ?? 0,
);

const effectiveSaveBadge = computed<{ label: string; cls: string }>(() => {
  if (props.saveState === 'saving') {
    return { label: '保存中', cls: 'tag-accent' };
  }
  if (props.saveState === 'error') {
    return { label: '保存失败', cls: 'tag-danger' };
  }
  if (isDirty.value || props.saveState === 'dirty') {
    return { label: '有未保存修改', cls: 'tag-warn' };
  }
  return { label: '已保存', cls: 'tag-mint' };
});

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
  draftOffsetXPx.value = 0;
  draftOffsetYPx.value = 0;
  draftRotate.value = 0;
}

function buildPatch(): InspectorDraftPatch | null {
  if (!props.icon) {
    return null;
  }
  const origXPx = pctToPx(props.icon.offsetX || 0);
  const origYPx = pctToPx(props.icon.offsetY || 0);
  const renamePayload = buildIndependentRenamePayload({
    draftName: draftName.value,
    savedDisplayName: props.icon.displayName,
    draftSlug: draftSlug.value,
    savedSlug: props.icon.slug,
    confirmHistoryReuse: confirmHistoryReuse.value,
  });
  return {
    ...renamePayload,
    keywords: parsedKeywords.value,
    scale: Math.round(draftScale.value),
    offsetX:
      Math.abs(draftOffsetXPx.value - origXPx) <= 0.01
        ? props.icon.offsetX || 0
        : pxToPct(draftOffsetXPx.value),
    offsetY:
      Math.abs(draftOffsetYPx.value - origYPx) <= 0.01
        ? props.icon.offsetY || 0
        : pxToPct(draftOffsetYPx.value),
    rotate: draftRotate.value,
  };
}

function validateBeforeSave(): string | null {
  if (!props.editable || !props.icon) {
    return null;
  }
  if (!slugValidation.value.ok) {
    slugRenameControlRef.value?.openAndFocus(false);
    return slugValidation.value.error;
  }
  if (props.slugHistoryReuse && slugChanged.value && !confirmHistoryReuse.value) {
    slugRenameControlRef.value?.openAndFocus(false);
    return '该英文标识曾被使用，请勾选确认复用后再保存';
  }
  return null;
}

function submitSave(): void {
  const validationError = validateBeforeSave();
  if (validationError) {
    return;
  }
  const patch = buildPatch();
  if (!patch || !props.editable) {
    return;
  }
  emit('save', patch);
}

function getCurrentPatch(): InspectorDraftPatch | null {
  return buildPatch();
}

function discardDraft(): void {
  renameControlRef.value?.close(false);
  slugRenameControlRef.value?.close(false);
  renameOpen.value = false;
  slugRenameOpen.value = false;
  emit('clearSlugFeedback');
  syncFromIcon(props.icon);
  emit('dirtyChange', false);
}

function onArrowKeydown(event: KeyboardEvent): void {
  if (!props.icon || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
    return;
  }
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return;
  }
  if (hasActiveModalLayer(document) || hasActivePopperLayer(document)) {
    return;
  }
  if (event.key === 'ArrowLeft' && props.canPrev) {
    event.preventDefault();
    emit('prev');
  } else if (event.key === 'ArrowRight' && props.canNext) {
    event.preventDefault();
    emit('next');
  }
}

onMounted(() => {
  window.addEventListener('keydown', onArrowKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onArrowKeydown);
});

defineExpose({
  isDirty,
  validateBeforeSave,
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
    <!-- Header track participates in desktop CSS Subgrid so long names wrap cleanly -->
    <header class="inspector-head">
      <div id="inspectorName" class="inspector-title-group">
        <button
          v-if="editable"
          type="button"
          class="inspector-display-name-btn"
          :aria-expanded="renameOpen"
          title="点击编辑显示名称"
          data-testid="inspector-header-rename-btn"
          @click="toggleHeaderRename"
        >
          <strong class="inspector-display-name">{{ liveDisplayName }}</strong>
        </button>
        <strong v-else class="inspector-display-name">{{ liveDisplayName }}</strong>
        <span
          v-if="editable"
          class="tag"
          :class="effectiveSaveBadge.cls"
          data-testid="inspector-save-state"
        >
          {{ effectiveSaveBadge.label }}
        </span>
      </div>

      <div class="inspector-head-btns">
        <button
          type="button"
          class="btn btn-flat inspect-step-btn"
          aria-label="上一个图标"
          title="上一个图标"
          :disabled="!canPrev"
          data-testid="inspector-prev-btn"
          @click="emit('prev')"
        >
          <AppIcon name="chevron-left" :size="17" />
        </button>
        <button
          type="button"
          class="btn btn-flat inspect-step-btn"
          aria-label="下一个图标"
          title="下一个图标"
          :disabled="!canNext"
          data-testid="inspector-next-btn"
          @click="emit('next')"
        >
          <AppIcon name="chevron-right" :size="17" />
        </button>
        <button
          type="button"
          class="btn btn-flat inspect-step-btn"
          aria-label="关闭检视面板"
          title="关闭"
          data-testid="inspector-close-btn"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="17" />
        </button>
      </div>
    </header>

    <div class="inspector-scroll">
      <div class="inspector-body">
        <!-- 24×24 Optical Keyline Stage -->
        <section
          class="optical-stage"
          :class="specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light'"
        >
          <svg class="stage-keylines" viewBox="0 0 120 120" aria-hidden="true">
            <defs>
              <pattern id="insp-grid-8" width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M10 0H0V10" fill="none" stroke="currentColor" stroke-width="0.5" opacity="0.14" />
              </pattern>
            </defs>
            <rect width="120" height="120" fill="url(#insp-grid-8)" />
            <line x1="60" y1="0" x2="60" y2="120" stroke="currentColor" stroke-width="0.6" opacity="0.22" />
            <line x1="0" y1="60" x2="120" y2="60" stroke="currentColor" stroke-width="0.6" opacity="0.22" />
            <rect x="12" y="12" width="96" height="96" fill="none" stroke="currentColor" stroke-width="0.8" opacity="0.28" />
            <circle cx="60" cy="60" r="48" fill="none" stroke="currentColor" stroke-width="0.8" opacity="0.24" />
          </svg>

          <SvgGlyph
            class="stage-glyph"
            :svg="icon.svg"
            :size="96"
            :preserve-color="icon.preserveColor"
            :scale="previewScale"
            :offset-x="previewOffsetX"
            :offset-y="previewOffsetY"
            :rotate="previewRotate"
          />

          <span class="stage-code mono">
            {{ icon.mode === 'font' ? icon.unicodeText : 'SVG' }}
          </span>
        </section>

        <!-- Read-only / Usage Primary 2×2 44px Actions (svg-only hides HTML and spans 3rd button) -->
        <div v-if="!editable" class="inspect-actions">
          <button
            v-if="icon.mode === 'font'"
            type="button"
            class="btn btn-blue"
            @click="copyText('复制 HTML', htmlSnippet)"
          >
            <AppIcon name="copy" :size="14" />
            <span>复制 HTML</span>
          </button>
          <button
            type="button"
            class="btn"
            :class="{ 'btn-blue': icon.mode === 'svg-only' }"
            @click="copyText('复制 SVG', icon.svg)"
          >
            <AppIcon name="copy" :size="14" />
            <span>复制 SVG</span>
          </button>
          <button type="button" class="btn" @click="downloadSingleSvg">
            <AppIcon name="download" :size="14" />
            <span>下载 SVG</span>
          </button>
          <button
            type="button"
            class="btn"
            :class="{ 'btn-blue': inBasket }"
            @click="emit('toggleBasket')"
          >
            <AppIcon name="basket" :size="14" />
            <span>{{ inBasket ? '已在图标篮' : '加入图标篮' }}</span>
          </button>
        </div>

        <!-- Draft Edit Controls -->
        <section v-if="editable" class="inspector-section inspector-edit">
          <div class="edit-ai-row">
            <button
              v-if="aiEnabled"
              type="button"
              class="btn btn-ai-ghost edit-ai-btn"
              data-testid="inspector-ai-adjust-btn"
              @click="emit('openAiAdjust')"
            >
              <AppIcon name="sparkle" :size="14" />
              <span>AI 调整</span>
            </button>
            <button
              type="button"
              class="btn edit-basket-btn"
              :class="{ 'btn-blue': inBasket }"
              @click="emit('toggleBasket')"
            >
              <AppIcon name="basket" :size="14" />
              <span>{{ inBasket ? '已在图标篮' : '加入图标篮' }}</span>
            </button>
          </div>

          <IconRenameControl
            ref="renameControlRef"
            v-model="draftName"
            class="inspector-rename"
            label="显示名称"
            :fallback-name="icon.slug"
            :placeholder="icon.slug"
            :disabled="saveState === 'saving'"
            details-test-id="inspector-rename"
            summary-test-id="inspector-rename-summary"
            input-test-id="inspector-display-name"
            @enter="onRenameEnter"
            @open-change="(val) => (renameOpen = val)"
          />

          <IconRenameControl
            ref="slugRenameControlRef"
            :model-value="draftSlug"
            class="inspector-rename"
            label="英文标识"
            :fallback-name="icon.slug"
            :placeholder="icon.slug"
            :maxlength="ICON_SLUG_MAX_LENGTH"
            mono
            autocomplete="off"
            :spellcheck="false"
            :error="effectiveSlugError"
            :disabled="saveState === 'saving'"
            details-test-id="inspector-slug-rename"
            summary-test-id="inspector-slug-summary"
            input-test-id="inspector-slug-input"
            @update:model-value="onSlugModelUpdate"
            @enter="onRenameEnter"
            @open-change="(val) => (slugRenameOpen = val)"
          >
            <template v-if="slugHistoryReuse && slugChanged" #extra>
              <div class="inspector-slug-history" data-testid="inspector-slug-history-confirm">
                <RCheckbox v-model="confirmHistoryReuse">
                  确认复用历史标识「{{ slugHistoryReuse.slug }}」（原记录将保留）
                </RCheckbox>
              </div>
            </template>
          </IconRenameControl>

          <div class="field">
            <label class="field-label">搜索关键词（逗号分隔）</label>
            <input
              v-model="draftKeywords"
              type="text"
              class="input"
              placeholder="如：查询, 放大镜, search"
            />
          </div>

          <div class="optical-head">
            <span class="section-label">光学微调</span>
            <button type="button" class="btn btn-xs btn-flat" @click="resetOptical">
              <AppIcon name="undo" :size="12" />
              <span>重置图形</span>
            </button>
          </div>

          <div class="optical-sliders">
            <div class="slider-row">
              <div class="slider-label">
                <span>缩放</span>
                <span class="mono">{{ Math.round(draftScale) }}%</span>
              </div>
              <RSlider
                v-model="draftScale"
                :min="INSPECTOR_SCALE_MIN"
                :max="INSPECTOR_SCALE_MAX"
                :step="1"
                width="100%"
                aria-label="光学缩放"
              />
            </div>

            <div class="slider-row">
              <div class="slider-label">
                <span>水平</span>
                <span class="mono">{{ draftOffsetXPx }}px</span>
              </div>
              <RSlider
                v-model="draftOffsetXPx"
                :min="-offsetXBound"
                :max="offsetXBound"
                :step="0.5"
                width="100%"
                aria-label="水平位移"
              />
            </div>

            <div class="slider-row">
              <div class="slider-label">
                <span>垂直</span>
                <span class="mono">{{ draftOffsetYPx }}px</span>
              </div>
              <RSlider
                v-model="draftOffsetYPx"
                :min="-offsetYBound"
                :max="offsetYBound"
                :step="0.5"
                width="100%"
                aria-label="垂直位移"
              />
            </div>

            <div class="slider-row">
              <div class="slider-label">
                <span>旋转</span>
                <span class="mono">{{ draftRotate }}°</span>
              </div>
              <RSlider
                :model-value="draftRotate"
                :min="0"
                :max="270"
                :step="90"
                width="100%"
                aria-label="旋转角度"
                @update:model-value="(val) => (draftRotate = normalizeInspectorRotate(val))"
              />
            </div>
          </div>

          <div class="draft-extra-row">
            <button type="button" class="btn btn-sm" @click="emit('openManualAdjust')">
              <AppIcon name="upload" :size="13" />
              <span>替换 SVG</span>
            </button>
            <button type="button" class="btn btn-sm" @click="copyText('复制 SVG', icon.svg)">
              <AppIcon name="copy" :size="13" />
              <span>复制 SVG</span>
            </button>
            <button type="button" class="btn btn-sm" @click="downloadSingleSvg">
              <AppIcon name="download" :size="13" />
              <span>下载 SVG</span>
            </button>
          </div>

          <div v-if="saveError" class="form-error" role="alert">{{ saveError }}</div>
        </section>

        <!-- Multi-size optical preview (16 / 20 / 24 / 32px) -->
        <section class="inspector-section">
          <div class="section-label">多尺寸预览</div>
          <div
            class="size-strip"
            :class="specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light'"
          >
            <div v-for="px in [16, 20, 24, 32]" :key="px" class="size-cell">
              <SvgGlyph
                :svg="icon.svg"
                :size="px"
                :preserve-color="icon.preserveColor"
                :scale="previewScale"
                :offset-x="previewOffsetX"
                :offset-y="previewOffsetY"
                :rotate="previewRotate"
              />
              <span class="mono">{{ px }}px</span>
            </div>
          </div>
        </section>

        <!-- UI Context Preview -->
        <section class="inspector-section">
          <div class="section-label">界面实景</div>
          <div class="context-preview">
            <div class="ctx-btn">
              <SvgGlyph
                :svg="icon.svg"
                :size="18"
                :preserve-color="icon.preserveColor"
                :scale="previewScale"
                :offset-x="previewOffsetX"
                :offset-y="previewOffsetY"
                :rotate="previewRotate"
              />
              <span>示例操作</span>
            </div>
            <div class="ctx-nav">
              <SvgGlyph
                :svg="icon.svg"
                :size="18"
                :preserve-color="icon.preserveColor"
                :scale="previewScale"
                :offset-x="previewOffsetX"
                :offset-y="previewOffsetY"
                :rotate="previewRotate"
              />
              <span>列表项目</span>
            </div>
          </div>
        </section>

        <!-- Reference Code Snippets -->
        <section class="inspector-section">
          <template v-if="icon.mode === 'font'">
            <div class="code-block-head">
              <span class="section-label">类名</span>
              <button
                type="button"
                class="btn btn-xs btn-flat"
                @click="copyText('复制类名', fullClassName)"
              >
                <AppIcon name="copy" :size="12" />
                <span>复制类名</span>
              </button>
            </div>
            <pre class="code inspector-code">{{ fullClassName }}</pre>

            <div class="code-block-head" style="margin-top: 8px">
              <span class="section-label">HTML 引用</span>
              <button
                type="button"
                class="btn btn-xs btn-flat"
                @click="copyText('复制 HTML', htmlSnippet)"
              >
                <AppIcon name="copy" :size="12" />
                <span>复制 HTML</span>
              </button>
            </div>
            <pre class="code inspector-code">{{ htmlSnippet }}</pre>
          </template>

          <template v-else>
            <div class="code-block-head">
              <span class="section-label">SVG 路径</span>
              <button
                type="button"
                class="btn btn-xs btn-flat"
                @click="copyText('复制 SVG 路径', svgPathSnippet)"
              >
                <AppIcon name="copy" :size="12" />
                <span>复制路径</span>
              </button>
            </div>
            <pre class="code inspector-code">{{ svgPathSnippet }}</pre>
          </template>
        </section>

        <!-- Meta Info -->
        <section class="inspector-section inspector-meta">
          <div class="meta-row">
            <span>英文标识</span>
            <button
              v-if="editable"
              type="button"
              class="meta-slug-btn mono"
              :aria-expanded="slugRenameOpen"
              title="点击编辑英文标识"
              data-testid="inspector-meta-slug-btn"
              @click="openSlugRename"
            >
              {{ normalizeIconSlug(draftSlug) || icon.slug }}
            </button>
            <span v-else class="mono">{{ icon.slug }}</span>
          </div>
          <div class="meta-row">
            <span>输出模式</span>
            <span class="mono">{{ icon.mode === 'font' ? `字体 (${icon.unicodeText})` : '仅独立 SVG' }}</span>
          </div>
          <div v-if="icon.groupName" class="meta-row">
            <span>分组</span>
            <span>{{ icon.groupName }}</span>
          </div>
          <div v-if="icon.sourceLabel" class="meta-row">
            <span>来源</span>
            <span>{{ icon.sourceLabel }}</span>
          </div>
          <div class="meta-row">
            <span>许可证</span>
            <span class="mono">{{ icon.license || 'unknown' }}</span>
          </div>
        </section>
      </div>

      <!-- Sticky bottom save bar in editable draft mode -->
      <div v-if="editable" class="inspector-save-foot">
        <button
          type="button"
          class="btn"
          :disabled="!isDirty || saveState === 'saving'"
          @click="discardDraft"
        >
          放弃修改
        </button>
        <button
          type="button"
          class="btn btn-blue"
          :disabled="!isDirty || Boolean(slugClientError) || saveState === 'saving'"
          data-testid="inspector-save-btn"
          @click="submitSave"
        >
          {{ saveState === 'saving' ? '保存中...' : saveState === 'error' ? '重试保存' : '保存更改' }}
        </button>
      </div>
    </div>
  </aside>

  <ManualCopyModal
    :open="Boolean(manualCopyText)"
    :title="manualCopyTitle"
    :content="manualCopyText"
    @close="manualCopyText = ''"
  />
</template>

<style scoped>
.inspector-panel {
  width: clamp(334px, 28vw, 400px);
  flex-shrink: 0;
  border-left: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 58px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.inspector-title-group {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.inspector-display-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.35;
}

.inspector-display-name-btn {
  text-align: left;
  padding: 2px 4px;
  margin: -2px -4px;
  min-width: 0;
  transition: color 120ms var(--ease), background-color 120ms var(--ease);
}

.inspector-display-name-btn:hover .inspector-display-name {
  color: var(--accent);
}

.inspector-display-name-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.inspector-rename {
  margin-top: 2px;
}

.inspector-slug-history {
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--warn);
  background: var(--bg-subtle);
}

.meta-slug-btn {
  color: var(--ink);
  text-align: right;
  word-break: break-all;
  padding: 1px 4px;
  margin: -1px -4px;
  transition: color 120ms var(--ease);
}

.meta-slug-btn:hover {
  color: var(--accent);
}

.meta-slug-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.inspector-head-btns {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.inspect-step-btn {
  width: 36px;
  height: 36px;
  min-height: 36px;
  padding: 0;
}

.inspector-scroll {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.inspector-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.optical-stage {
  position: relative;
  height: 158px;
  border: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
  color: var(--specimen-ink);
  display: grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;
}

.stage-keylines {
  position: absolute;
  width: 120px;
  height: 120px;
  color: var(--accent);
  pointer-events: none;
}

.stage-glyph {
  position: relative;
  z-index: 1;
}

.stage-code {
  position: absolute;
  right: 8px;
  bottom: 6px;
  font-size: 11px;
  color: var(--specimen-ink-2);
  z-index: 2;
}

.inspect-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.inspect-actions .btn {
  width: 100%;
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  padding: 0 8px;
}

.inspect-actions .btn:nth-child(3):last-child {
  grid-column: 1 / -1;
}

.inspector-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
}

.edit-ai-row {
  display: flex;
  gap: 8px;
}

.edit-ai-btn,
.edit-basket-btn {
  flex: 1;
}

.draft-extra-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 4px;
}

.optical-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
}

.optical-sliders {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.slider-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.slider-label {
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  color: var(--ink-2);
}

.size-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
  color: var(--specimen-ink);
}

.size-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px 6px;
  border-right: 1px solid var(--specimen-line);
}

.size-cell:last-child {
  border-right: none;
}

.size-cell span {
  font-size: 11px;
  color: var(--specimen-ink-2);
}

.context-preview {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ctx-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  height: 36px;
  border: 1px solid var(--line);
  background: var(--bg);
  font-size: 12.5px;
  color: var(--ink);
  overflow-wrap: anywhere;
}

.ctx-nav {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  height: 36px;
  background: var(--soft);
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.code-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.inspector-code {
  font-size: 11.5px;
  padding: 8px 10px;
  white-space: pre-wrap;
  word-break: break-all;
}

.inspector-meta {
  border-top: 1px solid var(--line);
  padding-top: 12px;
  gap: 6px;
}

.meta-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: var(--ink-2);
}

.meta-row span:last-child {
  color: var(--ink);
  text-align: right;
  word-break: break-all;
}

.inspector-save-foot {
  flex-shrink: 0;
  padding: 12px 16px;
  border-top: 1px solid var(--line);
  background: var(--well);
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.inspector-save-foot .btn {
  flex: 1;
}

@media (max-width: 960px) {
  .inspector-panel {
    width: 100%;
    border-left: 0;
  }

  .inspect-step-btn {
    width: var(--ctrl-h);
    height: var(--ctrl-h);
    min-height: var(--ctrl-h);
  }
}
</style>
