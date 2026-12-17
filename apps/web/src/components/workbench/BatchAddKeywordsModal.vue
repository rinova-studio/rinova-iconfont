<script setup lang="ts">
import type { BatchMoveResult, IconSelection } from '@rinova/shared';
import { ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { parseKeywordsInput } from '../../utils/svg';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';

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

const keywordsInput = ref('');
const busy = ref(false);
const error = ref('');
const errorDetails = ref<string[]>([]);
const result = ref<BatchMoveResult | null>(null);
const appliedKeywords = ref<string[]>([]);

watch(
  () => props.open,
  (open) => {
    if (!open) {
      return;
    }
    keywordsInput.value = '';
    busy.value = false;
    error.value = '';
    errorDetails.value = [];
    result.value = null;
    appliedKeywords.value = [];
  },
  { immediate: true },
);

function requestClose(): void {
  if (busy.value) {
    return;
  }
  emit('close');
}

function extractKeywordLimitDetails(details: unknown): string[] {
  if (!details || typeof details !== 'object') {
    return [];
  }
  const icons = (details as { icons?: unknown }).icons;
  if (!Array.isArray(icons)) {
    return [];
  }
  const lines: string[] = [];
  for (const entry of icons) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const { slug, count } = entry as { slug?: unknown; count?: unknown };
    if (typeof slug === 'string' && typeof count === 'number') {
      lines.push(`${slug}：追加后将达到 ${count} 个关键词（上限 20）`);
    }
  }
  return lines;
}

async function submit(): Promise<void> {
  if (busy.value) {
    return;
  }
  error.value = '';
  errorDetails.value = [];
  const keywords = parseKeywordsInput(keywordsInput.value);
  if (keywords.length === 0) {
    error.value = '请至少输入一个关键词，多个关键词用逗号分隔';
    return;
  }
  if (keywords.length > 20) {
    error.value = '单次最多添加 20 个关键词';
    return;
  }
  const tooLong = keywords.find((keyword) => keyword.length > 30);
  if (tooLong) {
    error.value = `关键词「${tooLong}」超过 30 个字符`;
    return;
  }
  busy.value = true;
  try {
    const response = await projectsApi.addKeywordsBatch(props.projectId, {
      selection: props.selection,
      keywords,
    });
    appliedKeywords.value = keywords;
    result.value = response;
    toast.show(
      `已批量添加关键词：更新 ${response.updated} 枚，未变化 ${response.unchanged} 枚`,
    );
    emit('applied');
  } catch (caught) {
    if (caught instanceof ApiError) {
      error.value = caught.message;
      if (caught.code === 'KEYWORD_LIMIT_EXCEEDED') {
        errorDetails.value = extractKeywordLimitDetails(caught.details);
      }
    } else {
      error.value = '添加关键词失败，请稍后重试';
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="批量添加搜索关键词" size="sm" @close="requestClose">
    <template v-if="result">
      <div class="result-box">
        <div class="mono result-kicker">BATCH KEYWORDS RESULT</div>
        <p class="confirm-text">
          已为选中图标追加关键词「{{ appliedKeywords.join('、') }}」，保留原有关键词并去重，英文标识、Class 与 Unicode 引用不变。
        </p>
        <div class="result-grid">
          <div class="result-cell">
            <span class="mono result-label">选中</span>
            <span class="result-value">{{ result.total }}</span>
          </div>
          <div class="result-cell">
            <span class="mono result-label">已更新</span>
            <span class="result-value">{{ result.updated }}</span>
          </div>
          <div class="result-cell">
            <span class="mono result-label">未变化</span>
            <span class="result-value">{{ result.unchanged }}</span>
          </div>
        </div>
        <p class="field-hint">项目与图标列表已刷新，当前选择已清空。</p>
      </div>
    </template>
    <form v-else class="modal-form" novalidate @submit.prevent="submit">
      <p class="confirm-text">
        为 {{ selectedCount }} 枚选中图标追加搜索关键词；已存在的关键词自动去重，同一图标的关键词总数不超过 20 个。
      </p>
      <RInput
        v-model="keywordsInput"
        label="新增关键词（逗号分隔）"
        placeholder="例如：导航, 首页, house"
        autocomplete="off"
        :disabled="busy"
        :hint="'支持中英文逗号分隔；单个关键词不超过 30 个字符，单次最多 20 个。'"
      />
      <div v-if="error" class="form-error" role="alert">
        <div>{{ error }}</div>
        <ul v-if="errorDetails.length > 0" class="error-details">
          <li v-for="line in errorDetails" :key="line">{{ line }}</li>
        </ul>
      </div>
    </form>
    <template #footer>
      <template v-if="result">
        <RButton variant="primary" @click="emit('close')">完成</RButton>
      </template>
      <template v-else>
        <RButton :disabled="busy" @click="requestClose">取消</RButton>
        <RButton variant="primary" :disabled="busy" @click="submit">
          {{ busy ? 'ADDING...' : '确认添加' }}
        </RButton>
      </template>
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
