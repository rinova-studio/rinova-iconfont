<script setup lang="ts">
import type {
  BatchMonochromeConfirmResult,
  BatchMonochromeConfirmResultItem,
  BatchMonochromePreviewFailedItem,
  BatchMonochromePreviewItem,
  BatchMonochromePreviewReadyItem,
  BatchMonochromePreviewResult,
  BatchMonochromePreviewSkippedItem,
  IconSelection,
} from '@rinova/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { formatUnicode } from '../../utils/format';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  selection: IconSelection;
  selectedCount: number;
}>();

const emit = defineEmits<{
  close: [];
  applied: [];
}>();

const toast = useToastStore();

const loading = ref(false);
const loadError = ref('');
const preview = ref<BatchMonochromePreviewResult | null>(null);
const busy = ref(false);
const submitError = ref('');
const submitDetails = ref<string[]>([]);
const result = ref<BatchMonochromeConfirmResult | null>(null);
const checkedIds = ref<string[]>([]);
const originals = ref<Record<string, string>>({});

let requestSeq = 0;

onBeforeUnmount(() => {
  requestSeq += 1;
});

const readyItems = computed(() =>
  (preview.value?.items ?? []).filter(
    (item): item is BatchMonochromePreviewReadyItem => item.status === 'ready',
  ),
);

const skippedItems = computed(() =>
  (preview.value?.items ?? []).filter(
    (item): item is BatchMonochromePreviewSkippedItem => item.status === 'skipped',
  ),
);

const failedItems = computed(() =>
  (preview.value?.items ?? []).filter(
    (item): item is BatchMonochromePreviewFailedItem => item.status === 'failed',
  ),
);

const checkedReadyCount = computed(
  () =>
    preview.value?.items.filter(
      (item) => item.status === 'ready' && checkedIds.value.includes(item.iconId),
    ).length ?? 0,
);

function isChecked(iconId: string): boolean {
  return checkedIds.value.includes(iconId);
}

function toggleChecked(iconId: string): void {
  checkedIds.value = isChecked(iconId)
    ? checkedIds.value.filter((id) => id !== iconId)
    : [...checkedIds.value, iconId];
}

function selectAllReady(): void {
  checkedIds.value = readyItems.value.map((item) => item.iconId);
}

function clearChecked(): void {
  checkedIds.value = [];
}

async function loadOriginals(
  items: BatchMonochromePreviewItem[],
  seq: number,
): Promise<void> {
  const needed = new Set(
    items.filter((item) => item.status === 'ready').map((item) => item.iconId),
  );
  if (needed.size === 0) {
    return;
  }
  const collected: Record<string, string> = {};
  let page = 1;
  let totalPages = 1;
  try {
    while (needed.size > 0 && page <= totalPages && page <= 200) {
      const response = await projectsApi.listIcons(props.projectId, { page, pageSize: 100 });
      if (seq !== requestSeq) {
        return;
      }
      totalPages = response.totalPages;
      for (const icon of response.icons) {
        if (needed.has(icon.id)) {
          collected[icon.id] = icon.originalSvg;
          needed.delete(icon.id);
        }
      }
      originals.value = { ...originals.value, ...collected };
      if (response.icons.length === 0) {
        break;
      }
      page += 1;
    }
  } catch {
    originals.value = { ...originals.value, ...collected };
  }
}

async function loadPreview(): Promise<void> {
  const seq = ++requestSeq;
  loading.value = true;
  loadError.value = '';
  preview.value = null;
  submitError.value = '';
  submitDetails.value = [];
  checkedIds.value = [];
  originals.value = {};
  try {
    const response = await projectsApi.monochromePreview(props.projectId, props.selection);
    if (seq !== requestSeq) {
      return;
    }
    preview.value = response;
    checkedIds.value = response.items
      .filter((item) => item.status === 'ready')
      .map((item) => item.iconId);
    void loadOriginals(response.items, seq);
  } catch (caught) {
    if (seq !== requestSeq) {
      return;
    }
    loadError.value = caught instanceof ApiError ? caught.message : '加载单色预览失败，请稍后重试';
  } finally {
    if (seq === requestSeq) {
      loading.value = false;
    }
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      requestSeq += 1;
      loading.value = false;
      return;
    }
    busy.value = false;
    result.value = null;
    submitError.value = '';
    submitDetails.value = [];
    loadError.value = '';
    void loadPreview();
  },
  { immediate: true },
);

function requestClose(): void {
  if (busy.value) {
    return;
  }
  emit('close');
}

function extractUnicodeDetails(details: unknown): string[] {
  if (!details || typeof details !== 'object') {
    return [];
  }
  const data = details as {
    requested?: unknown;
    available?: unknown;
    missing?: unknown;
    range?: unknown;
  };
  const lines: string[] = [];
  if (typeof data.requested === 'number' && typeof data.available === 'number') {
    lines.push(`需要新编码 ${data.requested} 个，剩余可用 ${data.available} 个`);
  }
  if (typeof data.missing === 'number') {
    lines.push(`编码缺口 ${data.missing} 个`);
  }
  if (typeof data.range === 'string') {
    lines.push(`可分配范围 ${data.range}`);
  }
  return lines;
}

async function submit(): Promise<void> {
  if (busy.value || !preview.value) {
    return;
  }
  const confirmedIds = preview.value.items
    .filter((item) => item.status === 'ready' && checkedIds.value.includes(item.iconId))
    .map((item) => item.iconId);
  if (confirmedIds.length === 0) {
    submitError.value = '请至少勾选一项可转换的图标';
    submitDetails.value = [];
    return;
  }
  submitError.value = '';
  submitDetails.value = [];
  busy.value = true;
  try {
    const response = await projectsApi.monochromeConfirm(props.projectId, {
      mode: 'ids',
      ids: confirmedIds,
    });
    result.value = response;
    toast.show(
      `批量转单色：已确认 ${response.confirmed} 枚，跳过 ${response.skipped} 枚，失败 ${response.failed} 枚`,
    );
    emit('applied');
  } catch (caught) {
    if (caught instanceof ApiError) {
      submitError.value = caught.message;
      if (caught.code === 'UNICODE_EXHAUSTED') {
        submitDetails.value = extractUnicodeDetails(caught.details);
      }
    } else {
      submitError.value = '批量转单色失败，请稍后重试';
    }
  } finally {
    busy.value = false;
  }
}

function resultTagVariant(item: BatchMonochromeConfirmResultItem): 'mint' | 'danger' | 'default' {
  if (item.status === 'confirmed') {
    return 'mint';
  }
  if (item.status === 'failed') {
    return 'danger';
  }
  return 'default';
}

function resultTagText(item: BatchMonochromeConfirmResultItem): string {
  if (item.status === 'confirmed') {
    return '已确认';
  }
  if (item.status === 'failed') {
    return '失败';
  }
  return '跳过';
}

function resultDetail(item: BatchMonochromeConfirmResultItem): string {
  if (item.status === 'confirmed') {
    const modeText = item.icon.mode === 'font' ? '字体' : '仅 SVG';
    return `${item.icon.unicode === null ? '无编码' : formatUnicode(item.icon.unicode)} · ${modeText}`;
  }
  return `${item.reason} · ${item.message}`;
}
</script>

<template>
  <RModal :open="open" title="批量转换为单色" @close="requestClose">
    <template v-if="result">
      <div class="result-box">
        <div class="mono result-kicker">BATCH MONOCHROME RESULT</div>
        <p class="confirm-text">
          已确认 {{ result.confirmed }} 枚，跳过 {{ result.skipped }} 枚，失败 {{ result.failed }} 枚（共
          {{ result.total }} 枚）。已确认项写入单色结果并保留原始 SVG；跳过与失败项保持原样且不占用新编码。
        </p>
        <div class="result-grid">
          <div class="result-cell">
            <span class="mono result-label">已确认</span>
            <span class="result-value">{{ result.confirmed }}</span>
          </div>
          <div class="result-cell">
            <span class="mono result-label">跳过</span>
            <span class="result-value">{{ result.skipped }}</span>
          </div>
          <div class="result-cell">
            <span class="mono result-label">失败</span>
            <span class="result-value">{{ result.failed }}</span>
          </div>
        </div>
        <div class="batch-list result-list">
          <div v-for="item in result.results" :key="item.iconId" class="batch-row">
            <div class="row-main">
              <span class="row-slug mono">{{ item.slug }}</span>
              <span class="row-name">{{ item.displayName || item.slug }}</span>
              <RTag :variant="resultTagVariant(item)">{{ resultTagText(item) }}</RTag>
              <span class="mono row-ref">{{ resultDetail(item) }}</span>
            </div>
          </div>
        </div>
        <p class="field-hint">项目与图标列表已刷新，当前选择已清空。</p>
      </div>
    </template>
    <template v-else>
      <p class="confirm-text">
        先为 {{ selectedCount }} 枚选中图标生成无副作用的单色预览；仅提交勾选确认的成功项，原始 SVG 保留，预览与取消不会写入改动或占用编码。
      </p>
      <div v-if="loading" class="mono loading-line">加载单色转换预览中…</div>
      <template v-else-if="loadError">
        <div class="form-error" role="alert">{{ loadError }}</div>
        <div class="error-actions">
          <RButton size="sm" @click="loadPreview">重试预览</RButton>
        </div>
      </template>
      <template v-else-if="preview">
        <div class="preview-summary mono">
          共 {{ preview.total }} 枚 · 可转换 {{ preview.convertible }} · 跳过 {{ preview.skipped }} · 失败
          {{ preview.failed }}
        </div>

        <section v-if="readyItems.length > 0" class="list-section">
          <div class="list-head-row">
            <span class="list-head mono">可转换 · 原始 vs 单色 · {{ readyItems.length }}</span>
            <div class="list-head-actions">
              <RButton size="sm" :disabled="busy" @click="selectAllReady">全选</RButton>
              <RButton size="sm" :disabled="busy" @click="clearChecked">全不选</RButton>
            </div>
          </div>
          <div class="ready-list">
            <div v-for="item in readyItems" :key="item.iconId" class="ready-card">
              <div class="ready-head">
                <RCheckbox
                  :model-value="isChecked(item.iconId)"
                  :disabled="busy"
                  :aria-label="`选择 ${item.displayName || item.slug}`"
                  @update:model-value="toggleChecked(item.iconId)"
                />
                <span class="row-slug mono">{{ item.slug }}</span>
                <span class="row-name">{{ item.displayName || item.slug }}</span>
                <RTag v-if="item.monochromeStale" variant="warn">旧单色已过期，将重新生成</RTag>
                <RTag v-if="item.hasMonochrome" variant="default">已有单色结果，确认后覆盖</RTag>
              </div>
              <div class="preview-pair">
                <div class="preview-item">
                  <div class="preview-box">
                    <SvgGlyph
                      v-if="originals[item.iconId]"
                      :svg="originals[item.iconId] || ''"
                      preserve-color
                    />
                    <span v-else class="mono preview-placeholder">原图加载中</span>
                  </div>
                  <span class="mono preview-caption">原始 SVG</span>
                </div>
                <div class="preview-item">
                  <div class="preview-box">
                    <SvgGlyph :svg="item.previewSvg" />
                  </div>
                  <span class="mono preview-caption">单色效果</span>
                </div>
              </div>
            </div>
          </div>
        </section>
        <p v-else class="field-hint">
          所选图标中没有可转换的多色图标，确认不会产生草稿变更或编码占用。
        </p>

        <section v-if="skippedItems.length > 0" class="list-section">
          <div class="list-head mono">跳过（非多色） · {{ skippedItems.length }}</div>
          <div class="batch-list">
            <div v-for="item in skippedItems" :key="item.iconId" class="batch-row">
              <div class="row-main">
                <span class="row-slug mono">{{ item.slug }}</span>
                <span class="row-name">{{ item.displayName || item.slug }}</span>
                <RTag variant="warn">跳过</RTag>
                <span class="mono row-ref">{{ item.reason }}</span>
              </div>
              <div class="row-sub">{{ item.message }}</div>
            </div>
          </div>
        </section>

        <section v-if="failedItems.length > 0" class="list-section">
          <div class="list-head mono">转换失败 · {{ failedItems.length }}</div>
          <div class="batch-list">
            <div v-for="item in failedItems" :key="item.iconId" class="batch-row">
              <div class="row-main">
                <span class="row-slug mono">{{ item.slug }}</span>
                <span class="row-name">{{ item.displayName || item.slug }}</span>
                <RTag variant="danger">失败</RTag>
                <span class="mono row-ref">{{ item.reason }}</span>
              </div>
              <div class="row-sub">{{ item.message }}</div>
            </div>
          </div>
        </section>

        <div v-if="submitError" class="form-error" role="alert">
          <div>{{ submitError }}</div>
          <ul v-if="submitDetails.length > 0" class="error-details">
            <li v-for="line in submitDetails" :key="line">{{ line }}</li>
          </ul>
        </div>
      </template>
    </template>

    <template #footer>
      <template v-if="result">
        <RButton variant="primary" @click="emit('close')">完成</RButton>
      </template>
      <template v-else>
        <RButton :disabled="busy" @click="requestClose">取消</RButton>
        <RButton
          variant="primary"
          :disabled="busy || loading || !preview || checkedReadyCount === 0"
          @click="submit"
        >
          {{ busy ? '转换中…' : `确认转单色 (${checkedReadyCount})` }}
        </RButton>
      </template>
    </template>
  </RModal>
</template>

<style scoped>
.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

.loading-line {
  font-size: 12px;
  color: var(--ink-3);
}

.error-actions {
  display: flex;
  gap: 8px;
}

.preview-summary {
  font-size: 11.5px;
  color: var(--ink);
  border: 1px solid var(--line);
  border-left: 4px solid var(--klein);
  background: var(--bg-2);
  padding: 8px 10px;
}

.list-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.list-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.list-head {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.list-head-actions {
  display: flex;
  gap: 6px;
}

.ready-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ready-card {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ready-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  cursor: pointer;
}

.ready-head input {
  accent-color: var(--klein);
}

.preview-pair {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.preview-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.preview-box {
  width: 64px;
  height: 64px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  padding: 10px;
  display: grid;
  place-items: center;
}

.preview-placeholder {
  font-size: 9.5px;
  color: var(--ink-3);
  text-align: center;
}

.preview-caption {
  font-size: 9.5px;
  color: var(--ink-3);
}

.batch-list {
  border: 1px solid var(--line);
  background: var(--bg-2);
  max-height: 180px;
  overflow-y: auto;
}

.result-list {
  max-height: 220px;
}

.batch-row {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.batch-row:last-child {
  border-bottom: none;
}

.row-main {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.row-slug {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
}

.row-name {
  font-size: 12px;
  color: var(--ink-2);
}

.row-ref {
  font-size: 10.5px;
  color: var(--ink-3);
}

.row-sub {
  font-size: 11px;
  color: var(--ink-2);
  line-height: 1.5;
}

.result-box {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.result-kicker {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.result-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border: 1px solid var(--line);
}

.result-cell {
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-right: 1px solid var(--line);
}

.result-cell:last-child {
  border-right: none;
}

.result-label {
  font-size: 10px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.result-value {
  font-family: var(--mono);
  font-size: 18px;
  font-weight: 600;
}

.error-details {
  margin-top: 6px;
  padding-left: 16px;
  list-style: disc;
  font-family: var(--mono);
  font-size: 10.5px;
  line-height: 1.6;
}
</style>
