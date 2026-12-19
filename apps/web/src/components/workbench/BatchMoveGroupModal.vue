<script setup lang="ts">
import type { BatchMoveResult, GroupItem, IconSelection } from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  selection: IconSelection;
  selectedCount: number;
  groups: GroupItem[];
}>();

const emit = defineEmits<{
  close: [];
  applied: [];
}>();

const toast = useToastStore();

const groupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '未分组' },
  ...props.groups.map((group) => ({
    value: group.id,
    label: `${group.name} (${group.iconCount})`,
  })),
]);

const targetGroupId = ref('');
const busy = ref(false);
const error = ref('');
const result = ref<BatchMoveResult | null>(null);
const appliedTargetId = ref('');

const targetLabel = computed(() => {
  if (!appliedTargetId.value) {
    return '未分组';
  }
  return props.groups.find((group) => group.id === appliedTargetId.value)?.name ?? '目标分组';
});

watch(
  () => props.open,
  (open) => {
    if (!open) {
      return;
    }
    targetGroupId.value = '';
    busy.value = false;
    error.value = '';
    result.value = null;
    appliedTargetId.value = '';
  },
  { immediate: true },
);

function requestClose(): void {
  if (busy.value) {
    return;
  }
  emit('close');
}

async function submit(): Promise<void> {
  if (busy.value) {
    return;
  }
  error.value = '';
  busy.value = true;
  try {
    const targetId = targetGroupId.value;
    const response = await projectsApi.moveGroupBatch(props.projectId, {
      selection: props.selection,
      groupId: targetId === '' ? null : targetId,
    });
    appliedTargetId.value = targetId;
    result.value = response;
    toast.show(
      `已移动至「${targetLabel.value}」：更新 ${response.updated} 枚，未变化 ${response.unchanged} 枚`,
    );
    emit('applied');
  } catch (caught) {
    error.value = caught instanceof ApiError ? caught.message : '移动分组失败，请稍后重试';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="批量移动分组" size="sm" @close="requestClose">
    <template v-if="result">
      <div class="result-box">
        <div class="mono result-kicker">BATCH MOVE RESULT</div>
        <p class="confirm-text">
          已将选中图标移至「{{ targetLabel }}」，英文标识、Unicode 编码与图形保持不变。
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
        将 {{ selectedCount }} 枚选中图标移至同一目标分组；每个图标最多属于一个分组，仅更新分组不同的图标。
      </p>
      <div class="field">
        <label class="field-label" for="batch-move-group-target">目标分组</label>
        <RSelect
          id="batch-move-group-target"
          v-model="targetGroupId"
          :options="groupOptions"
          :disabled="busy"
          aria-label="目标分组"
        />
      </div>
      <div v-if="error" class="form-error" role="alert">{{ error }}</div>
    </form>
    <template #footer>
      <template v-if="result">
        <RButton variant="primary" @click="emit('close')">完成</RButton>
      </template>
      <template v-else>
        <RButton :disabled="busy" @click="requestClose">取消</RButton>
        <RButton variant="primary" :disabled="busy" @click="submit">
          {{ busy ? '移动中…' : '确认移动' }}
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
</style>
