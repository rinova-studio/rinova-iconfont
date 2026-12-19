<script setup lang="ts">
import type { DownloadSvgVariant, IconSelection } from '@rinova/shared';
import { ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  projectSlug: string;
  selection: IconSelection;
  selectedCount: number;
}>();

const emit = defineEmits<{ close: [] }>();

const toast = useToastStore();

const variantOptions: SelectOption[] = [
  { value: 'adjusted', label: '应用已保存的图形调整（默认）' },
  { value: 'original', label: '原始 SVG（不应用图形调整）' },
];

const variant = ref<DownloadSvgVariant>('adjusted');
const busy = ref(false);
const error = ref('');

watch(
  () => props.open,
  (open) => {
    if (!open) {
      return;
    }
    variant.value = 'adjusted';
    busy.value = false;
    error.value = '';
  },
  { immediate: true },
);

function requestClose(): void {
  if (busy.value) {
    return;
  }
  emit('close');
}

function fallbackFilename(nextVariant: DownloadSvgVariant): string {
  const slug = props.projectSlug || 'project';
  return nextVariant === 'original'
    ? `${slug}-draft-original-svgs.zip`
    : `${slug}-draft-svgs.zip`;
}

async function submit(): Promise<void> {
  if (busy.value) {
    return;
  }
  error.value = '';
  busy.value = true;
  const currentVariant = variant.value;
  try {
    const { blob, filename } = await projectsApi.exportDraftSvgs(
      props.projectId,
      props.selection,
      currentVariant,
    );
    saveBlob(blob, filename ?? fallbackFilename(currentVariant));
    toast.show(
      `已打包下载 ${props.selectedCount} 枚 SVG（草稿 · ${currentVariant === 'adjusted' ? '调整后' : '原始'}）`,
    );
    emit('close');
  } catch (caught) {
    error.value = caught instanceof ApiError ? caught.message : '下载失败，请稍后重试';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="批量下载 SVG" size="sm" @close="requestClose">
    <div class="modal-form">
      <div class="draft-note">
        <div class="mono draft-kicker">批量 SVG 下载</div>
        <p class="confirm-text">
          本次将打包下载 {{ selectedCount }} 枚选中图标。来源固定为当前共享草稿（草稿），不触发发布、不生成字体或项目备份，也不改变草稿、图形微调与版本记录。
        </p>
      </div>
      <div class="field">
        <span class="field-label">下载来源</span>
        <div class="source-fixed mono">当前共享草稿（草稿 / draft）</div>
        <span class="field-hint">
          压缩包文件名与根目录 NOTICE.txt 均标注「草稿」；独立 SVG 文件名带 -draft 标记。
        </span>
      </div>
      <div class="field">
        <label class="field-label" for="batch-download-variant">图形版本</label>
        <RSelect
          id="batch-download-variant"
          :model-value="variant"
          :options="variantOptions"
          :disabled="busy"
          aria-label="图形版本"
          @update:model-value="variant = $event as DownloadSvgVariant"
        />
        <span v-if="variant === 'adjusted'" class="field-hint">
          应用草稿已保存的缩放、位移、居中、旋转与翻转；未调整的图标与原图效果相同，保留原色与渐变。
        </span>
        <span v-else class="field-hint">
          取当前草稿的原始 SVG，不应用图形调整；下载原图不会重置已保存的调整。
        </span>
      </div>
      <p class="field-hint">
        压缩包仅含选中图标的独立 SVG 与必需的来源和许可声明（NOTICE.txt）；不生成字体、项目备份或新版本。
      </p>
      <div v-if="error" class="form-error" role="alert">{{ error }}</div>
    </div>
    <template #footer>
      <RButton :disabled="busy" @click="requestClose">取消</RButton>
      <RButton variant="primary" :disabled="busy" @click="submit">
        {{ busy ? '打包中…' : '下载 ZIP' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

.draft-note {
  border: 1px solid var(--line);
  border-left: 4px solid var(--klein);
  background: var(--bg-2);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.draft-kicker {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.source-fixed {
  border: 1px solid var(--line);
  background: var(--bg-3);
  color: var(--ink-2);
  padding: 8px 10px;
  font-size: 11.5px;
  min-height: 34px;
  display: flex;
  align-items: center;
}
</style>
