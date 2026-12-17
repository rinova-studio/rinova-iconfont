<script setup lang="ts">
import type {
  BatchDeletePreview,
  BatchDeleteResult,
  IconSelection,
} from '@rinova/shared';
import { onBeforeUnmount, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { formatUnicode } from '../../utils/format';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';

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
const preview = ref<BatchDeletePreview | null>(null);
const busy = ref(false);
const submitError = ref('');
const result = ref<BatchDeleteResult | null>(null);

let requestSeq = 0;

onBeforeUnmount(() => {
  requestSeq += 1;
});

async function loadPreview(): Promise<void> {
  const seq = ++requestSeq;
  loading.value = true;
  loadError.value = '';
  preview.value = null;
  submitError.value = '';
  try {
    const response = await projectsApi.deletePreview(props.projectId, props.selection);
    if (seq !== requestSeq) {
      return;
    }
    preview.value = response;
  } catch (caught) {
    if (seq !== requestSeq) {
      return;
    }
    loadError.value = caught instanceof ApiError ? caught.message : '加载删除预检失败，请稍后重试';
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

function unicodeText(unicode: number | null): string {
  return unicode === null ? '无编码' : formatUnicode(unicode);
}

async function confirmDelete(): Promise<void> {
  if (busy.value || !preview.value) {
    return;
  }
  submitError.value = '';
  busy.value = true;
  try {
    const response = await projectsApi.deleteBatch(props.projectId, props.selection);
    result.value = response;
    toast.show(`已删除 ${response.deleted} 枚图标（已分配 Unicode 占用永久保留）`);
    emit('applied');
  } catch (caught) {
    submitError.value = caught instanceof ApiError ? caught.message : '删除失败，请稍后重试';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="批量删除图标" @close="requestClose">
    <template v-if="result">
      <div class="result-box">
        <div class="mono result-kicker">BATCH DELETE RESULT</div>
        <p class="confirm-text">
          已删除 {{ result.deleted }} / {{ result.total }} 枚图标。已分配 Unicode 编码占用记录永久保留，不释放、不可再分配；已发布版本资源保持不变。
        </p>
        <p class="field-hint">项目与图标列表已刷新，当前选择已清空。</p>
      </div>
    </template>
    <template v-else>
      <p class="confirm-text">
        确认前请核对将删除的图标与将失效的字体引用。取消或失败不会写入任何改动，未选中的图标与已发布版本保持不变。
      </p>
      <div v-if="loading" class="mono loading-line">LOADING DELETE PREVIEW...</div>
      <template v-else-if="loadError">
        <div class="form-error" role="alert">{{ loadError }}</div>
        <div class="error-actions">
          <RButton size="sm" @click="loadPreview">重试预检</RButton>
        </div>
      </template>
      <template v-else-if="preview">
        <div class="preview-summary mono">
          将删除 {{ preview.total }} 枚图标（已选 {{ selectedCount }} 枚）
        </div>

        <section class="list-section">
          <div class="list-head mono">待删除图标 · {{ preview.icons.length }}</div>
          <div class="batch-list">
            <div v-for="icon in preview.icons" :key="icon.id" class="batch-row">
              <div class="row-main">
                <span class="row-slug mono">{{ icon.slug }}</span>
                <span class="row-name">{{ icon.displayName || icon.slug }}</span>
              </div>
              <div class="row-tags">
                <RTag :variant="icon.mode === 'font' ? 'blue' : 'default'">
                  {{ icon.mode === 'font' ? '字体' : '仅 SVG' }}
                </RTag>
                <span v-if="icon.mode === 'font'" class="mono row-ref">
                  {{ icon.className ?? '—' }} · {{ unicodeText(icon.unicode) }}
                </span>
                <span v-else class="mono row-ref">无字体引用</span>
                <RTag v-if="icon.isMulticolor" variant="warn">多色</RTag>
                <RTag v-if="icon.monochromeStale" variant="warn">单色过期</RTag>
              </div>
            </div>
          </div>
        </section>

        <section class="list-section">
          <div class="list-head mono">
            将失效的字体引用 · {{ preview.invalidReferences.length }}
          </div>
          <template v-if="preview.invalidReferences.length > 0">
            <div class="batch-list">
              <div
                v-for="item in preview.invalidReferences"
                :key="item.iconId"
                class="batch-row"
              >
                <div class="row-main">
                  <span class="row-slug mono">{{ item.className }}</span>
                  <span class="row-name">{{ item.displayName || item.slug }}</span>
                </div>
                <div class="row-tags">
                  <span class="mono row-ref">{{ item.slug }}</span>
                  <span class="mono row-ref">{{ item.unicodeLabel ?? '无编码' }}</span>
                </div>
              </div>
            </div>
            <p class="field-hint">
              上述 Class 与 Unicode 引用在删除后将失效；旧版字体与已发布版本资源不变。
            </p>
          </template>
          <p v-else class="field-hint">所选图标均为仅 SVG 或无字体引用，不会产生失效的 Class / Unicode 引用。</p>
        </section>
        <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>
      </template>
    </template>

    <template #footer>
      <template v-if="result">
        <RButton variant="primary" @click="emit('close')">完成</RButton>
      </template>
      <template v-else>
        <RButton v-if="submitError && preview" size="sm" :disabled="busy" @click="loadPreview">
          重新预检
        </RButton>
        <RButton :disabled="busy" @click="requestClose">取消</RButton>
        <RButton
          variant="danger"
          :disabled="busy || loading || !preview"
          @click="confirmDelete"
        >
          {{ busy ? 'DELETING...' : `确认删除 ${preview?.total ?? selectedCount} 枚` }}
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
  border-left: 4px solid var(--danger);
  background: var(--bg-2);
  padding: 8px 10px;
}

.list-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.list-head {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.batch-list {
  border: 1px solid var(--line);
  background: var(--bg-2);
  max-height: 220px;
  overflow-y: auto;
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
  align-items: baseline;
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

.row-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.row-ref {
  font-size: 10.5px;
  color: var(--ink-3);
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
</style>
