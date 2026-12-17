<script setup lang="ts">
import type {
  IconSourceItem,
  SourceScheduleFrequency,
  SourceSyncStatusResponse,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { sourcesApi } from '../../api/sources';
import { useToastStore } from '../../stores/toast';
import {
  describeScheduleSummary,
  describeSyncFailure,
  formatSyncTime,
  isSourceSyncBusy,
  isSyncStatusPending,
  mapSyncError,
  resolveDisplayFrequency,
  SYNC_FREQUENCY_OPTIONS,
  syncFrequencyLabel,
  syncStatusLabel,
  syncStatusTagVariant,
} from '../../utils/sync';
import RButton from '../base/RButton.vue';
import RTag from '../base/RTag.vue';

const POLL_INTERVAL_MS = 2500;
const MAX_POLL_ATTEMPTS = 20;

const props = defineProps<{
  source: IconSourceItem;
  offlineMode: boolean;
  refreshToken: number;
}>();

const emit = defineEmits<{
  updated: [source: IconSourceItem];
  refresh: [];
}>();

const toast = useToastStore();

const liveSource = ref<IconSourceItem>(props.source);
const status = ref<SourceSyncStatusResponse | null>(null);
const statusLoading = ref(false);
const statusError = ref('');
const syncing = ref(false);
const scheduleBusy = ref(false);
const scheduleError = ref('');
const frequencyDraft = ref<SourceScheduleFrequency | null>(null);
const syncResultError = ref('');
const polling = ref(false);

let pollTimer: ReturnType<typeof setTimeout> | undefined;
let pollAttempts = 0;
let pollInFlight = false;
let disposed = false;

const localSynced = computed(
  () => liveSource.value.localSynced || Boolean(status.value?.localSynced),
);

const statusFrequency = computed<string | null>(() => {
  if (status.value?.frequency) {
    return status.value.frequency;
  }
  const configFrequency = liveSource.value.config.syncFrequency;
  return typeof configFrequency === 'string' ? configFrequency : null;
});

const displayedFrequency = computed<SourceScheduleFrequency>(
  () => frequencyDraft.value ?? resolveDisplayFrequency(statusFrequency.value),
);

const scheduleEnabled = computed(
  () => status.value?.syncScheduleEnabled ?? liveSource.value.syncScheduleEnabled,
);

const scheduleSummary = computed(() => describeScheduleSummary(status.value, liveSource.value));

const busy = computed(() => isSourceSyncBusy(liveSource.value, status.value, syncing.value));

const scheduleLocked = computed(() => !localSynced.value || scheduleBusy.value);

const effectiveStatus = computed(() => status.value?.lastSyncStatus ?? liveSource.value.lastSyncStatus);

const pending = computed(
  () =>
    syncing.value ||
    status.value?.lastSyncStatus === 'syncing' ||
    status.value?.isSyncing === true ||
    liveSource.value.lastSyncStatus === 'syncing',
);

const failureText = computed(() => {
  if (syncResultError.value) {
    return syncResultError.value;
  }
  const rawError = status.value?.lastSyncError ?? liveSource.value.lastSyncError;
  if (!rawError) {
    return '';
  }
  return describeSyncFailure(rawError, props.offlineMode);
});

function clearPollTimer(): void {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

function applySourceToStatus(
  source: IconSourceItem,
  frequency?: SourceScheduleFrequency,
): void {
  const current = status.value;
  if (!current) {
    return;
  }
  status.value = {
    ...current,
    enabled: source.enabled,
    localSynced: source.localSynced,
    activeSnapshotVer: source.activeSnapshotVer,
    iconCount: source.iconCount,
    lastSyncStatus: source.lastSyncStatus,
    lastSyncAt: source.lastSyncAt,
    lastSyncError: source.lastSyncError,
    syncScheduleEnabled: source.syncScheduleEnabled,
    frequency: frequency ?? current.frequency,
    syncCronExpr: source.syncCronExpr,
    nextSyncAt: source.nextSyncAt,
    isSyncing: source.lastSyncStatus === 'syncing' ? current.isSyncing : false,
    updatedAt: source.updatedAt,
  };
}

function schedulePoll(): void {
  if (disposed || pollTimer || pollInFlight) {
    return;
  }
  if (!pending.value || pollAttempts >= MAX_POLL_ATTEMPTS) {
    return;
  }
  polling.value = true;
  pollTimer = setTimeout(() => {
    pollTimer = undefined;
    void pollOnce();
  }, POLL_INTERVAL_MS);
}

async function pollOnce(): Promise<void> {
  if (disposed || pollInFlight) {
    return;
  }
  pollInFlight = true;
  pollAttempts += 1;
  const wasPending = pending.value;
  try {
    await loadStatus();
    if (wasPending && !pending.value) {
      emit('refresh');
    }
  } finally {
    pollInFlight = false;
    polling.value = false;
    if (!disposed && pending.value) {
      schedulePoll();
    }
  }
}

async function loadStatus(): Promise<void> {
  statusLoading.value = true;
  statusError.value = '';
  try {
    const next = await sourcesApi.adminGetSyncStatus(liveSource.value.id);
    status.value = next;
    if (isSyncStatusPending(next)) {
      schedulePoll();
    }
  } catch (error) {
    statusError.value = mapSyncError(error, '加载同步状态失败').message;
  } finally {
    statusLoading.value = false;
  }
}

function retryStatus(): void {
  pollAttempts = 0;
  void loadStatus();
}

async function runSync(): Promise<void> {
  if (busy.value || syncing.value) {
    return;
  }
  syncing.value = true;
  syncResultError.value = '';
  scheduleError.value = '';
  pollAttempts = 0;
  schedulePoll();
  try {
    const result = await sourcesApi.adminSyncSource(liveSource.value.id);
    liveSource.value = result.source;
    applySourceToStatus(result.source);
    emit('updated', result.source);
    await loadStatus();
    if (result.success) {
      toast.show(
        `图标集「${result.source.name}」同步成功：${result.source.iconCount} 个图标，快照 v${result.source.activeSnapshotVer}`,
      );
    } else {
      const message = describeSyncFailure(result.error, props.offlineMode);
      syncResultError.value = message;
      toast.show(`同步失败：${message}`, 'danger');
    }
  } catch (error) {
    const mapped = mapSyncError(error, '同步失败，请稍后重试');
    syncResultError.value = mapped.message;
    toast.show(`同步失败：${mapped.message}`, 'danger');
    await loadStatus();
  } finally {
    syncing.value = false;
    if (pending.value) {
      schedulePoll();
    } else {
      clearPollTimer();
      polling.value = false;
    }
  }
}

async function submitSchedule(
  enabled: boolean,
  frequency: SourceScheduleFrequency,
): Promise<boolean> {
  if (scheduleBusy.value) {
    return false;
  }
  scheduleBusy.value = true;
  scheduleError.value = '';
  try {
    const response = await sourcesApi.adminUpdateSchedule(liveSource.value.id, {
      enabled,
      frequency,
    });
    liveSource.value = response.source;
    applySourceToStatus(response.source, frequency);
    emit('updated', response.source);
    await loadStatus();
    toast.show(
      enabled
        ? `定时同步已开启（${syncFrequencyLabel(frequency)}），下次同步 ${formatSyncTime(response.source.nextSyncAt)}`
        : `定时同步已关闭，本地副本与${syncFrequencyLabel(frequency)}频率已保留`,
    );
    return true;
  } catch (error) {
    const mapped = mapSyncError(error, '更新定时同步设置失败，请稍后重试');
    scheduleError.value = mapped.message;
    toast.show(mapped.message, 'danger');
    return false;
  } finally {
    scheduleBusy.value = false;
  }
}

async function onToggleSchedule(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  if (scheduleBusy.value) {
    input.checked = scheduleEnabled.value;
    return;
  }
  const next = input.checked;
  if (next && !localSynced.value) {
    input.checked = false;
    scheduleError.value = '请先完成首次同步到本地后再开启定时同步';
    return;
  }
  const ok = await submitSchedule(next, displayedFrequency.value);
  if (!ok) {
    input.checked = scheduleEnabled.value;
  }
}

async function onFrequencyChange(event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement;
  const next = select.value;
  if (next !== 'hourly' && next !== 'daily' && next !== 'weekly') {
    return;
  }
  if (next === displayedFrequency.value) {
    return;
  }
  if (scheduleBusy.value) {
    select.value = displayedFrequency.value;
    return;
  }
  const previous = displayedFrequency.value;
  frequencyDraft.value = next;
  const ok = await submitSchedule(scheduleEnabled.value, next);
  if (ok) {
    frequencyDraft.value = null;
  } else {
    frequencyDraft.value = previous;
    select.value = previous;
  }
}

watch(
  () => props.source,
  (next) => {
    liveSource.value = next;
    if (next.lastSyncStatus === 'syncing') {
      schedulePoll();
    }
  },
);

watch(
  () => props.refreshToken,
  () => {
    pollAttempts = 0;
    void loadStatus();
  },
);

onMounted(() => {
  void loadStatus();
});

onBeforeUnmount(() => {
  disposed = true;
  clearPollTimer();
});
</script>

<template>
  <div class="source-sync-panel">
    <div class="sync-controls">
      <RButton
        class="sync-primary-btn"
        size="sm"
        variant="primary"
        :disabled="busy || scheduleBusy"
        @click="runSync"
      >
        {{
          busy
            ? '同步中...'
            : localSynced
              ? '手动更新'
              : '同步到本地'
        }}
      </RButton>
      <RTag :variant="localSynced ? 'mint' : 'default'">
        {{ localSynced ? '本地已同步' : '仅在线' }}
      </RTag>
      <RTag :variant="syncStatusTagVariant(effectiveStatus)">
        {{ busy && effectiveStatus !== 'syncing' ? '同步中' : syncStatusLabel(effectiveStatus) }}
      </RTag>
      <span v-if="polling" class="mono mast-index sync-polling">等待同步结果...</span>
    </div>

    <div class="sync-detail mono mast-index">
      本地图标数 {{ status?.iconCount ?? liveSource.iconCount }}
      · 快照版本 v{{ status?.activeSnapshotVer ?? liveSource.activeSnapshotVer }}
      · 上次成功 {{ formatSyncTime(status?.lastSyncAt ?? liveSource.lastSyncAt) }}
    </div>

    <div v-if="statusLoading && !status" class="sync-status-loading mono mast-index">
      LOADING SYNC STATUS...
    </div>
    <div v-if="statusError" class="sync-status-error" role="alert">
      <span>{{ statusError }}</span>
      <RButton size="sm" class="sync-status-retry-btn" :disabled="statusLoading" @click="retryStatus">
        重试
      </RButton>
    </div>

    <div v-if="failureText" class="sync-error-line" role="alert">
      失败原因：{{ failureText }}
    </div>

    <div class="schedule-controls">
      <label class="schedule-toggle">
        <input
          class="schedule-enabled-toggle"
          type="checkbox"
          :checked="scheduleEnabled"
          :disabled="scheduleLocked"
          @change="onToggleSchedule"
        />
        <span>单集定时同步</span>
      </label>
      <label class="schedule-frequency">
        <span class="mono mast-index">频率</span>
        <select
          class="select schedule-frequency-select"
          aria-label="定时同步频率"
          :value="displayedFrequency"
          :disabled="scheduleLocked"
          @change="onFrequencyChange"
        >
          <option v-for="option in SYNC_FREQUENCY_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
      </label>
      <span class="mono mast-index sync-schedule-summary">{{ scheduleSummary.summary }}</span>
    </div>

    <div v-if="!localSynced" class="field-hint sync-hint">
      请先「同步到本地」，首次同步完成后才能开启单集定时同步。
    </div>
    <div v-else-if="!liveSource.enabled" class="field-hint sync-hint">
      来源已停用：已入库本地副本仍保留，但不再参与搜索；同步与定时设置仍可调整。
    </div>
    <div v-if="scheduleError" class="schedule-error-line" role="alert">
      {{ scheduleError }}
    </div>
  </div>
</template>

<style scoped>
.source-sync-panel {
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--klein);
  background: var(--bg-2);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.sync-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.sync-detail,
.sync-schedule-summary,
.sync-polling,
.sync-status-loading {
  line-height: 1.5;
  word-break: break-word;
}

.sync-status-error,
.sync-error-line,
.schedule-error-line {
  border: 1px solid var(--danger);
  border-left-width: 3px;
  padding: 6px 8px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--danger);
  background: var(--bg-2);
  word-break: break-word;
}

.sync-status-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.schedule-controls {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 2px;
}

.schedule-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}

.schedule-toggle input:disabled {
  cursor: not-allowed;
}

.schedule-frequency {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.schedule-frequency-select {
  width: auto;
  min-width: 92px;
  min-height: 28px;
  padding: 3px 8px;
  font-size: 12px;
}

.schedule-frequency-select:disabled {
  color: var(--ink-2);
  background: var(--bg-3);
  cursor: not-allowed;
}

.sync-hint {
  line-height: 1.5;
}
</style>
