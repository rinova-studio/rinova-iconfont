<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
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
  unicodeText: string;
  className: string;
  mode: 'font' | 'svg-only';
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  badgeText?: string;
}

const props = withDefaults(
  defineProps<{
    icons: SpecimenIconView[];
    activeId?: string | null;
    multiSelect?: boolean;
    selectedIds?: string[];
    specimenBg?: 'light' | 'dark';
    previewSize?: number;
    editable?: boolean;
    deletingId?: string | null;
    deleteError?: string;
  }>(),
  {
    activeId: null,
    multiSelect: false,
    selectedIds: () => [],
    specimenBg: 'light',
    previewSize: 28,
    editable: false,
    deletingId: null,
    deleteError: '',
  },
);

const emit = defineEmits<{
  select: [id: string];
  toggleCheck: [id: string];
  delete: [id: string];
  clearDeleteError: [];
}>();

const copiedId = ref<string | null>(null);
let copiedTimer: number | null = null;

const manualCopyTitle = ref('');
const manualCopyText = ref('');

const deleteConfirmId = ref<string | null>(null);
const deleteConfirmAnchor = ref<HTMLElement | null>(null);

function isSelected(id: string): boolean {
  return props.selectedIds.includes(id);
}

function handleCellClick(icon: SpecimenIconView): void {
  if (props.multiSelect) {
    emit('toggleCheck', icon.id);
  } else {
    emit('select', icon.id);
  }
}

async function handleQuickCopy(icon: SpecimenIconView, event: MouseEvent): Promise<void> {
  event.stopPropagation();
  const targetText = icon.mode === 'font' ? icon.className : icon.slug;
  const ok = await writeClipboardText(targetText);
  if (ok) {
    copiedId.value = icon.id;
    if (copiedTimer !== null) {
      window.clearTimeout(copiedTimer);
    }
    copiedTimer = window.setTimeout(() => {
      copiedId.value = null;
      copiedTimer = null;
    }, 1250);
  } else {
    manualCopyTitle.value = icon.mode === 'font' ? '手动复制类名' : '手动复制标识';
    manualCopyText.value = targetText;
  }
}

function openDeletePopover(icon: SpecimenIconView, event: MouseEvent): void {
  event.stopPropagation();
  emit('clearDeleteError');
  deleteConfirmId.value = icon.id;
  deleteConfirmAnchor.value = event.currentTarget as HTMLElement;
}

function closeDeletePopover(): void {
  deleteConfirmId.value = null;
  emit('clearDeleteError');
}

function confirmDelete(): void {
  if (!deleteConfirmId.value) {
    return;
  }
  emit('delete', deleteConfirmId.value);
}

defineExpose({
  closeDeletePopover,
});

onBeforeUnmount(() => {
  if (copiedTimer !== null) {
    window.clearTimeout(copiedTimer);
  }
});
</script>

<template>
  <div
    class="specimen-wall"
    :class="specimenBg === 'dark' ? 'specimen-surface-dark' : 'specimen-surface-light'"
    data-testid="specimen-grid"
  >
    <div
      v-for="icon in icons"
      :key="icon.id"
      class="specimen-cell wave-surface"
      :class="{
        'is-selected': multiSelect ? isSelected(icon.id) : activeId === icon.id,
        'is-multi': multiSelect,
      }"
      role="button"
      tabindex="0"
      :aria-pressed="multiSelect ? isSelected(icon.id) : activeId === icon.id"
      :data-icon-slug="icon.slug"
      @click="handleCellClick(icon)"
      @keydown.enter.prevent="handleCellClick(icon)"
      @keydown.space.prevent="handleCellClick(icon)"
    >
      <div class="specimen-top">
        <span v-if="multiSelect" class="specimen-check" @click.stop="emit('toggleCheck', icon.id)">
          <input
            type="checkbox"
            :checked="isSelected(icon.id)"
            tabindex="-1"
            aria-label="选择图标"
            @change.stop
          />
        </span>
        <span v-else class="specimen-code mono">{{ icon.unicodeText }}</span>

        <div class="specimen-actions">
          <button
            type="button"
            class="specimen-act-btn"
            :class="{ 'is-copied': copiedId === icon.id }"
            :title="icon.mode === 'font' ? `复制类名 ${icon.className}` : `复制标识 ${icon.slug}`"
            :aria-label="icon.mode === 'font' ? `复制类名 ${icon.className}` : `复制标识 ${icon.slug}`"
            @click="handleQuickCopy(icon, $event)"
          >
            <AppIcon :name="copiedId === icon.id ? 'check' : 'copy'" :size="12" />
          </button>

          <button
            v-if="editable && !multiSelect"
            type="button"
            class="specimen-act-btn is-danger"
            :title="`删除 ${icon.displayName}`"
            :aria-label="`删除 ${icon.displayName}`"
            @click="openDeletePopover(icon, $event)"
          >
            <AppIcon name="trash" :size="12" />
          </button>
        </div>
      </div>

      <div class="specimen-glyph-wrap">
        <SvgGlyph
          :svg="icon.svg"
          :size="previewSize"
          :preserve-color="icon.preserveColor"
          :scale="icon.scale ?? 1"
          :offset-x="icon.offsetX ?? 0"
          :offset-y="icon.offsetY ?? 0"
        />
      </div>

      <div class="specimen-meta">
        <span class="specimen-name" :title="icon.displayName">{{ icon.displayName }}</span>
        <span class="specimen-slug mono" :title="icon.slug">{{ icon.slug }}</span>
      </div>

      <span v-if="icon.badgeText" class="specimen-mode-tag mono">{{ icon.badgeText }}</span>
    </div>

    <NearPopover
      :open="Boolean(deleteConfirmId)"
      :anchor-el="deleteConfirmAnchor"
      :width="244"
      aria-label="确认删除图标"
      @close="closeDeletePopover"
    >
      <p class="confirm-text">
        确认删除草稿图标 <strong class="mono">{{ icons.find((i) => i.id === deleteConfirmId)?.slug }}</strong>？删除后当前版本尚未发布前无法恢复。
      </p>
      <div v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</div>
      <div class="confirm-actions">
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
          class="btn btn-sm btn-danger"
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
  </div>
</template>

<style scoped>
/* Shared 1px continuous inner borders without dangling right/bottom lines (R24) */
.specimen-wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
  border-top: 1px solid var(--specimen-line);
  border-left: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
}

.specimen-cell {
  border-right: 1px solid var(--specimen-line);
  border-bottom: 1px solid var(--specimen-line);
  background-color: var(--specimen-bg);
  color: var(--specimen-ink);
  padding: 10px 10px 12px;
  min-height: 126px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}

.specimen-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 22px;
  gap: 6px;
}

.specimen-code {
  font-size: 10px;
  color: var(--specimen-ink-2);
}

.specimen-check {
  display: inline-flex;
  align-items: center;
}

.specimen-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.14s var(--ease);
}

.specimen-cell:hover .specimen-actions,
.specimen-cell:focus-within .specimen-actions,
.specimen-cell.is-selected .specimen-actions {
  opacity: 1;
}

@media (hover: none), (pointer: coarse) {
  .specimen-actions {
    opacity: 1;
  }
}

.specimen-act-btn {
  width: 24px;
  height: 24px;
  border: 1px solid var(--specimen-line);
  background: var(--specimen-bg);
  color: var(--specimen-ink-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.12s, color 0.12s, border-color 0.12s;
}

.specimen-act-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}

.specimen-act-btn.is-copied {
  border-color: var(--mint);
  color: var(--mint);
  background: var(--mint-soft);
}

.specimen-act-btn.is-danger:hover {
  border-color: var(--danger);
  color: var(--danger);
  background: var(--danger-soft);
}

.specimen-glyph-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  color: var(--specimen-ink);
}

.specimen-meta {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 2px;
  min-width: 0;
}

.specimen-name {
  font-size: 12px;
  font-weight: 600;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.specimen-slug {
  font-size: 10.5px;
  color: var(--specimen-ink-2);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.specimen-mode-tag {
  position: absolute;
  left: 8px;
  bottom: 8px;
  font-size: 9px;
  padding: 1px 4px;
  border: 1px solid var(--specimen-line);
  color: var(--specimen-ink-2);
  background: var(--specimen-subtle);
}

.confirm-text {
  font-size: 12px;
  color: var(--ink);
  line-height: 1.5;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
