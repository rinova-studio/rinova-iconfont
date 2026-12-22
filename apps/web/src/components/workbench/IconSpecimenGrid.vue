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
    glyphSize: 34,
    editable: false,
    deletingId: null,
    deleteError: '',
    emptyText: '暂无图标',
  },
);

const emit = defineEmits<{
  select: [icon: SpecimenIconView];
  toggleCheck: [id: string];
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

async function handleQuickCopy(icon: SpecimenIconView, event: MouseEvent): Promise<void> {
  event.stopPropagation();
  if (icon.mode !== 'font') {
    return;
  }
  const seq = ++copySeq;
  const text = icon.className;
  const ok = await writeClipboardText(text);
  if (seq !== copySeq) {
    return;
  }
  if (ok) {
    copiedId.value = icon.id;
    toast.show(`已复制类名 ${text}`);
    if (copiedTimer !== null) {
      window.clearTimeout(copiedTimer);
    }
    copiedTimer = window.setTimeout(() => {
      if (seq === copySeq) {
        copiedId.value = null;
      }
    }, 1250);
  } else {
    manualCopyTitle.value = `复制类名 (${icon.slug})`;
    manualCopyText.value = text;
  }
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
    <p class="field-hint">{{ emptyText }}</p>
  </div>

  <div
    v-else
    class="specimen-grid"
    :class="[
      specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light',
      { 'is-selecting': multiSelect },
    ]"
    data-testid="icon-specimen-grid"
  >
    <div
      v-for="icon in icons"
      :key="icon.id"
      class="specimen-cell wave-surface"
      :class="{
        'is-selected': multiSelect ? isSelected(icon.id) : activeId === icon.id,
        'ack': copiedId === icon.id,
      }"
      role="button"
      tabindex="0"
      :aria-pressed="multiSelect ? isSelected(icon.id) : activeId === icon.id"
      :data-icon-id="icon.id"
      :data-icon-slug="icon.slug"
      @click="handleCellClick(icon)"
      @keydown.enter.prevent="handleCellClick(icon)"
      @keydown.space.prevent="handleCellClick(icon)"
    >
      <!-- Top-right badge: multi-select checkmark OR SVG-only tag -->
      <span
        v-if="multiSelect && isSelected(icon.id)"
        class="specimen-checkmark"
        aria-hidden="true"
      >
        <AppIcon name="check" :size="12" />
      </span>
      <span v-else-if="icon.mode === 'svg-only'" class="specimen-svg-badge mono">SVG</span>

      <div class="specimen-stage">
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
      </div>

      <div class="specimen-caption">
        <span class="specimen-name">{{ icon.displayName || icon.slug }}</span>
        <span v-if="multiSelect" class="specimen-pick-hint mono">
          {{ isSelected(icon.id) ? '已选' : '选择' }}
        </span>
      </div>

      <!-- Full-width bottom action bar (hidden in multiSelect; copy hidden on svg-only) -->
      <div
        v-if="!multiSelect && (icon.mode === 'font' || editable)"
        class="specimen-bar"
        @click.stop
      >
        <button
          v-if="icon.mode === 'font'"
          type="button"
          class="specimen-bar-btn"
          :class="{ 'is-copied': copiedId === icon.id }"
          :data-tip="copiedId === icon.id ? '已复制' : '复制类名'"
          :title="`复制类名 ${icon.className}`"
          :aria-label="`复制类名 ${icon.className}`"
          @click="handleQuickCopy(icon, $event)"
        >
          <AppIcon :name="copiedId === icon.id ? 'check' : 'copy'" :size="14" />
        </button>
        <button
          v-if="editable"
          type="button"
          class="specimen-bar-btn specimen-bar-danger"
          data-tip="从草稿删除"
          title="从草稿删除"
          :aria-label="`从草稿删除 ${icon.displayName}`"
          @click="openDeletePopover(icon, $event)"
        >
          <AppIcon name="trash" :size="14" />
        </button>
      </div>
    </div>
  </div>

  <!-- Nearby non-modal delete confirmation popover (R44 / R47) -->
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
    <p class="near-confirm-desc">
      仅影响当前草稿，已发布版本保留。
    </p>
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
  padding: 56px 24px;
  text-align: center;
  border-bottom: 1px solid var(--line);
  background: var(--specimen-bg, var(--bg-subtle));
}

/* Zero-gap continuous shared hairline grid */
.specimen-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(124px, 100%), 1fr));
  background: var(--specimen-bg);
}

.specimen-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  height: 132px;
  padding: 12px 10px 10px;
  background: var(--specimen-bg);
  color: var(--specimen-ink);
  border-right: 1px solid var(--specimen-line);
  border-bottom: 1px solid var(--specimen-line);
  cursor: pointer;
  user-select: none;
  overflow: hidden;
}

.specimen-cell:active .specimen-glyph {
  transform: scale(0.88);
}

.specimen-checkmark {
  position: absolute;
  top: 0;
  right: 0;
  width: 20px;
  height: 20px;
  background: var(--accent);
  color: var(--bg);
  display: grid;
  place-items: center;
  z-index: 3;
}

.specimen-svg-badge {
  position: absolute;
  top: 6px;
  right: 7px;
  font-size: 10px;
  font-weight: 600;
  color: var(--specimen-ink-2);
  letter-spacing: 0.04em;
  z-index: 2;
}

.specimen-stage {
  flex: 1;
  width: 100%;
  height: 68px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--specimen-ink);
}

.specimen-glyph {
  transition: transform 0.18s var(--ease);
}

.specimen-cell:hover .specimen-glyph,
.specimen-cell:focus-within .specimen-glyph {
  transform: translateY(-5px) scale(1.13);
}

.specimen-caption {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 20px;
  transition: opacity 0.14s var(--ease);
}

.specimen-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--specimen-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.specimen-pick-hint {
  font-size: 11px;
  color: var(--accent);
  flex-shrink: 0;
}

/* Full-width bottom action bar on hover / focus-within */
.specimen-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 32px;
  display: flex;
  background: var(--specimen-bg);
  border-top: 1px solid var(--specimen-line);
  opacity: 0;
  pointer-events: none;
  z-index: 5;
  transition: opacity 0.12s var(--ease);
}

.specimen-cell:hover .specimen-bar,
.specimen-cell:focus-within .specimen-bar {
  opacity: 1;
  pointer-events: auto;
}

.specimen-cell:hover:not(.is-selecting) .specimen-caption,
.specimen-cell:focus-within:not(.is-selecting) .specimen-caption {
  opacity: 0;
}

.specimen-bar-btn {
  flex: 1;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--specimen-ink-2);
  border-right: 1px solid var(--specimen-line);
  transition: background 0.12s, color 0.12s;
}

.specimen-bar-btn:last-child {
  border-right: none;
}

.specimen-bar-btn:hover,
.specimen-bar-btn:focus-visible {
  background: var(--accent-soft);
  color: var(--accent);
}

.specimen-bar-btn.is-copied {
  background: var(--mint-soft);
  color: var(--mint);
}

.specimen-bar-danger:hover,
.specimen-bar-danger:focus-visible {
  background: var(--danger-soft);
  color: var(--danger);
}

/* Touch devices: keep bottom bar always visible with >= 61px hit target */
@media (hover: none), (any-pointer: coarse) {
  .specimen-cell {
    height: 148px;
    padding-bottom: 38px;
  }

  .specimen-bar {
    opacity: 1;
    pointer-events: auto;
    height: 34px;
  }

  .specimen-bar-btn {
    min-width: 61px;
  }

  .specimen-cell:hover:not(.is-selecting) .specimen-caption,
  .specimen-cell:focus-within:not(.is-selecting) .specimen-caption {
    opacity: 1;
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
