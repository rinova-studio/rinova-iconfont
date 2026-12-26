<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import AppIcon from '../base/AppIcon.vue';
import ManualCopyModal from '../base/ManualCopyModal.vue';
import NearPopover from '../base/NearPopover.vue';
import SvgGlyph from '../SvgGlyph.vue';

export interface SpecimenIconView {
  id: string;
  slug: string;
  displayName: string;
  svg: string;
  preserveColor: boolean;
  mode: 'font' | 'svg-only';
  fromAi?: boolean;
  unicodeText: string;
  className: string;
  groupName?: string | null;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotate?: number;
}

const props = withDefaults(
  defineProps<{
    icons: SpecimenIconView[];
    activeId?: string | null;
    multiSelect?: boolean;
    selectedIds?: string[];
    specimenBg?: 'light' | 'dark';
    glyphSize?: number;
    editable?: boolean;
    deletingId?: string | null;
    deleteError?: string;
    emptyText?: string;
  }>(),
  {
    activeId: null,
    multiSelect: false,
    selectedIds: () => [],
    specimenBg: 'light',
    glyphSize: 32,
    editable: false,
    deletingId: null,
    deleteError: '',
    emptyText: '暂无图标',
  },
);

const emit = defineEmits<{
  select: [icon: SpecimenIconView];
  toggleCheck: [id: string];
  quickBasket: [icon: SpecimenIconView];
  deleteConfirm: [icon: SpecimenIconView];
  clearDeleteError: [];
}>();

const toast = useToastStore();

const copiedId = ref<string | null>(null);
let copiedTimer: number | null = null;
let copySeq = 0;

const manualCopyTitle = ref('');
const manualCopyText = ref('');

const deleteTarget = ref<SpecimenIconView | null>(null);
const deleteAnchor = ref<HTMLElement | null>(null);

function isSelected(id: string): boolean {
  return props.selectedIds.includes(id);
}

function handleCellClick(icon: SpecimenIconView): void {
  if (props.multiSelect) {
    emit('toggleCheck', icon.id);
    return;
  }
  emit('select', icon);
}

function updateHitOrigin(event: PointerEvent): void {
  const el = event.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--hit', `${event.clientX - rect.left}px ${event.clientY - rect.top}px`);
}

async function handleQuickCopy(icon: SpecimenIconView, event: MouseEvent): Promise<void> {
  event.stopPropagation();
  const seq = ++copySeq;
  const copyClass = !props.editable && icon.mode === 'font';
  const text = copyClass ? icon.className : icon.svg;
  const label = copyClass ? `类名 ${icon.className}` : `${icon.slug} SVG`;
  const ok = await writeClipboardText(text);
  if (seq !== copySeq) {
    return;
  }
  if (ok) {
    copiedId.value = icon.id;
    toast.show(`已复制 ${label}`);
    if (copiedTimer !== null) {
      window.clearTimeout(copiedTimer);
    }
    copiedTimer = window.setTimeout(() => {
      if (seq === copySeq) {
        copiedId.value = null;
      }
    }, 1250);
  } else {
    manualCopyTitle.value = `复制 ${label}`;
    manualCopyText.value = text;
  }
}

function handleQuickBasket(icon: SpecimenIconView, event: MouseEvent): void {
  event.stopPropagation();
  emit('quickBasket', icon);
}

function openDeletePopover(icon: SpecimenIconView, event: MouseEvent): void {
  event.stopPropagation();
  emit('clearDeleteError');
  deleteTarget.value = icon;
  deleteAnchor.value = event.currentTarget as HTMLElement;
}

function closeDeletePopover(): void {
  if (props.deletingId) {
    return;
  }
  deleteTarget.value = null;
  deleteAnchor.value = null;
  emit('clearDeleteError');
}

function confirmDelete(): void {
  if (!deleteTarget.value) {
    return;
  }
  emit('deleteConfirm', deleteTarget.value);
}

function closeDeleteAfterSuccess(): void {
  deleteTarget.value = null;
  deleteAnchor.value = null;
}

defineExpose({
  closeDeleteAfterSuccess,
});

onBeforeUnmount(() => {
  if (copiedTimer !== null) {
    window.clearTimeout(copiedTimer);
  }
});
</script>

<template>
  <div v-if="icons.length === 0" class="specimen-empty">
    <slot name="empty">
      <p class="field-hint">{{ emptyText }}</p>
    </slot>
  </div>

  <div
    v-else
    class="specimen-grid"
    :class="[
      specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light',
      { 'is-selecting': multiSelect },
    ]"
    :style="{ '--cell': `${Math.max(104, glyphSize + 78)}px` }"
    data-testid="icon-specimen-grid"
  >
    <div
      v-for="icon in icons"
      :key="icon.id"
      class="specimen-cell"
      :class="{
        'is-picked': multiSelect && isSelected(icon.id),
        'is-current': !multiSelect && activeId === icon.id,
        'is-selecting': multiSelect,
      }"
      :data-icon-id="icon.id"
      :data-icon-slug="icon.slug"
      @pointerenter="updateHitOrigin"
    >
      <button
        type="button"
        class="specimen-tile"
        :aria-pressed="multiSelect ? isSelected(icon.id) : activeId === icon.id"
        :title="`${icon.displayName || icon.slug} · ${icon.slug}`"
        @click="handleCellClick(icon)"
      >
        <span v-if="icon.mode === 'svg-only'" class="specimen-svg-badge mono">SVG</span>
        <span v-if="icon.fromAi && !multiSelect" class="specimen-ai-badge mono" title="来自 AI 创作">AI</span>

        <span class="specimen-stage">
          <SvgGlyph
            class="specimen-glyph"
            :svg="icon.svg"
            :size="glyphSize"
            :preserve-color="icon.preserveColor"
            :scale="icon.scale ?? 100"
            :offset-x="icon.offsetX ?? 0"
            :offset-y="icon.offsetY ?? 0"
            :rotate="icon.rotate ?? 0"
          />
        </span>

        <span class="specimen-name">{{ icon.displayName || icon.slug }}</span>
      </button>

      <!-- Active multi-select top-left checkbox (ONLY rendered when multiSelect is explicitly active) -->
      <button
        v-if="multiSelect"
        type="button"
        class="specimen-check"
        role="checkbox"
        :aria-checked="isSelected(icon.id)"
        :aria-label="`选择 ${icon.displayName || icon.slug}`"
        @click.stop="emit('toggleCheck', icon.id)"
      >
        <AppIcon name="check" :size="12" />
      </button>

      <!-- Desktop hover quick actions (4px rise, hidden in multiSelect or touch) -->
      <div v-else class="specimen-quick" @click.stop>
        <button
          type="button"
          class="quick-btn"
          :class="{ 'is-copied': copiedId === icon.id }"
          :title="!editable && icon.mode === 'font' ? `复制类名 ${icon.className}` : '复制 SVG'"
          :aria-label="!editable && icon.mode === 'font' ? `复制类名 ${icon.className}` : `复制 ${icon.displayName || icon.slug} SVG`"
          @click="handleQuickCopy(icon, $event)"
        >
          <AppIcon :name="copiedId === icon.id ? 'check' : 'copy'" :size="14" />
        </button>
        <button
          type="button"
          class="quick-btn"
          title="加入图标篮"
          :aria-label="`将 ${icon.displayName || icon.slug} 加入图标篮`"
          @click="handleQuickBasket(icon, $event)"
        >
          <AppIcon name="basket" :size="14" />
        </button>
        <button
          v-if="editable"
          type="button"
          class="quick-btn quick-btn-danger"
          title="从草稿删除"
          :aria-label="`从草稿删除 ${icon.displayName || icon.slug}`"
          @click="openDeletePopover(icon, $event)"
        >
          <AppIcon name="trash" :size="14" />
        </button>
      </div>
    </div>
  </div>

  <!-- Nearby non-modal delete confirmation popover -->
  <NearPopover
    :open="Boolean(deleteTarget)"
    :anchor-el="deleteAnchor"
    :width="276"
    align="right"
    prefer="bottom"
    aria-label="确认从草稿删除图标"
    @close="closeDeletePopover"
  >
    <div class="near-confirm-title">
      从草稿删除 <span class="mono">{{ deleteTarget?.slug }}</span>？
    </div>
    <p class="near-confirm-desc">仅影响当前草稿，已发布版本保留。</p>
    <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
    <div class="near-confirm-actions">
      <button
        type="button"
        class="btn btn-sm"
        data-autofocus
        :disabled="Boolean(deletingId)"
        @click="closeDeletePopover"
      >
        取消
      </button>
      <button
        type="button"
        class="btn btn-sm btn-danger-solid"
        :disabled="Boolean(deletingId)"
        @click="confirmDelete"
      >
        {{ deletingId ? '删除中...' : deleteError ? '重试删除' : '确认删除' }}
      </button>
    </div>
  </NearPopover>

  <ManualCopyModal
    :open="Boolean(manualCopyText)"
    :title="manualCopyTitle"
    :content="manualCopyText"
    @close="manualCopyText = ''"
  />
</template>

<style scoped>
.specimen-empty {
  padding: 64px 24px;
  text-align: center;
  background: var(--specimen-bg, var(--bg));
}

/* Clip outer right border at shared inspector divider */
.specimen-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--cell, 110px)), 1fr));
  align-content: start;
  overflow: clip;
  background: var(--specimen-bg);
  color: var(--specimen-ink);
}

.specimen-cell {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  box-shadow: 1px 0 var(--specimen-line);
  transition: background-color 120ms var(--ease);
}

.specimen-cell::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(
    circle at var(--hit, 50% 50%),
    var(--soft) 0,
    var(--soft) 40%,
    transparent 70%
  );
  transform: scale(0.6);
  transform-origin: var(--hit, 50% 50%);
  transition:
    opacity 200ms var(--ease),
    transform 320ms var(--ease);
}

.specimen-cell:hover {
  background: var(--specimen-subtle);
}

.specimen-cell:hover::before {
  opacity: 1;
  transform: scale(1.6);
}

.specimen-cell.is-picked,
.specimen-cell.is-current {
  background: var(--soft);
}

.specimen-tile {
  width: 100%;
  min-height: calc(var(--cell, 110px) + 7px);
  padding: 16px 6px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: transparent;
  border: 0;
  color: inherit;
  box-shadow: inset 0 -1px var(--specimen-line);
}

.specimen-cell.is-current .specimen-tile {
  box-shadow: inset 0 0 0 2px var(--accent);
}

.specimen-svg-badge,
.specimen-ai-badge {
  position: absolute;
  top: 8px;
  right: 7px;
  font-size: 10px;
  padding: 1px 5px;
  background: var(--soft);
  color: var(--accent);
  pointer-events: none;
}

.specimen-ai-badge {
  right: auto;
  left: 7px;
}

.specimen-stage {
  flex: 1;
  display: grid;
  place-items: center;
  color: var(--specimen-ink);
}

.specimen-name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--specimen-ink);
  transition: opacity 120ms var(--ease);
}

/* Top-left explicit multi-select checkbox */
.specimen-check {
  position: absolute;
  top: 8px;
  left: 8px;
  width: 18px;
  height: 18px;
  min-height: 18px;
  padding: 0;
  border: 1px solid var(--specimen-ink-2);
  background: var(--specimen-bg);
  color: transparent;
  display: grid;
  place-items: center;
}

.specimen-cell.is-picked .specimen-check {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--button);
}

/* Compact quick buttons on desktop hover / keyboard focus */
.specimen-quick {
  position: absolute;
  bottom: 0;
  inset-inline: 0;
  display: flex;
  justify-content: center;
  gap: 3px;
  padding: 5px 4px;
  opacity: 0;
  pointer-events: none;
  transform: translateY(4px);
  transition:
    opacity 120ms var(--ease),
    transform 120ms var(--ease);
}

.quick-btn {
  width: 30px;
  height: 28px;
  min-height: 28px;
  padding: 0;
  border: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
  color: var(--specimen-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.quick-btn:hover,
.quick-btn:focus-visible {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
}

.quick-btn.is-copied {
  background: var(--mint-soft);
  border-color: var(--mint);
  color: var(--mint);
}

.quick-btn-danger:hover,
.quick-btn-danger:focus-visible {
  background: var(--danger-soft);
  border-color: var(--danger);
  color: var(--danger);
}

@media (hover: hover) and (min-width: 761px) {
  .specimen-cell:not(.is-selecting):is(:hover, :has(:focus-visible)) .specimen-quick,
  .specimen-cell:not(.is-selecting) .specimen-quick:focus-within {
    opacity: 1;
    pointer-events: auto;
    transform: none;
  }

  .specimen-cell:not(.is-selecting):is(:hover, :has(:focus-visible), :has(.specimen-quick:focus-within)) .specimen-name {
    opacity: 0;
    transition: none;
  }
}

@media (max-width: 760px), (hover: none) {
  .specimen-quick {
    display: none;
  }

  .specimen-check {
    width: 22px;
    height: 22px;
    min-height: 22px;
  }
}

@media (max-width: 760px) {
  .specimen-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .specimen-tile {
    min-height: 105px;
    font-size: 12px;
  }

  .specimen-name {
    font-size: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .specimen-cell::before,
  .specimen-quick,
  .specimen-name {
    transition: none !important;
  }
}

.near-confirm-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.near-confirm-desc {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.5;
}

.near-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
