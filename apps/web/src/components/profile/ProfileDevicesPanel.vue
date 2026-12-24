<script setup lang="ts">
import type { UserSessionItem } from '@rinova/shared';
import { computed, onMounted, ref } from 'vue';
import {
  resolveRevokeErrorOutcome,
  sessionsApi,
  sortUserSessions,
} from '../../api/sessions';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatDateTime } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';

const sessions = ref<UserSessionItem[]>([]);
const loading = ref(false);
const loadError = ref('');

const pendingRevokeId = ref<string | null>(null);
const revokingId = ref<string | null>(null);
const statusMessage = ref('');
const statusIsError = ref(false);

const orderedSessions = computed(() => sortUserSessions(sessions.value));

async function loadSessions(manual = false): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const res = await sessionsApi.list();
    sessions.value = res.sessions;
    if (
      pendingRevokeId.value &&
      !res.sessions.some((s: UserSessionItem) => s.id === pendingRevokeId.value && !s.isCurrent)
    ) {
      pendingRevokeId.value = null;
    }
    if (manual) {
      statusIsError.value = false;
      statusMessage.value = '已刷新列表，仅展示当前仍有效的登录会话。';
    }
  } catch (error) {
    const msg = formatErrorMessage(error, '读取登录设备列表失败，请稍后重试');
    if (sessions.value.length === 0) {
      loadError.value = msg;
    } else {
      statusIsError.value = true;
      statusMessage.value = msg;
    }
  } finally {
    loading.value = false;
  }
}

function toggleInlineConfirm(item: UserSessionItem): void {
  if (item.isCurrent || revokingId.value) {
    return;
  }
  statusMessage.value = '';
  statusIsError.value = false;
  pendingRevokeId.value = pendingRevokeId.value === item.id ? null : item.id;
}

async function confirmRevoke(item: UserSessionItem): Promise<void> {
  if (item.isCurrent || revokingId.value || pendingRevokeId.value !== item.id) {
    return;
  }
  revokingId.value = item.id;
  statusMessage.value = '';
  statusIsError.value = false;
  try {
    await sessionsApi.revoke(item.id);
    pendingRevokeId.value = null;
    statusIsError.value = false;
    statusMessage.value = `已退出「${item.deviceName} · ${item.browserName}」，其他会话与访问令牌不受影响。`;
    await loadSessions(false);
  } catch (error) {
    pendingRevokeId.value = null;
    const outcome = resolveRevokeErrorOutcome(error);
    statusIsError.value = outcome.kind === 'failed';
    statusMessage.value = outcome.message;
    if (outcome.shouldRefresh) {
      await loadSessions(false);
    }
  } finally {
    revokingId.value = null;
  }
}

onMounted(() => {
  void loadSessions(false);
});

defineExpose({
  refresh: () => loadSessions(false),
});
</script>

<template>
  <section class="devices-panel" aria-label="有效登录设备" data-testid="profile-devices-panel">
    <div class="devices-head">
      <strong>
        有效会话 · <span class="mono">{{ orderedSessions.length }}</span>
      </strong>
      <button
        type="button"
        class="btn btn-sm"
        :disabled="loading || Boolean(revokingId)"
        data-testid="devices-refresh-btn"
        @click="loadSessions(true)"
      >
        <AppIcon name="refresh" :size="13" />
        <span>{{ loading ? '刷新中…' : '刷新列表' }}</span>
      </button>
    </div>

    <div
      v-if="statusMessage"
      class="device-status"
      :class="{ failed: statusIsError }"
      :role="statusIsError ? 'alert' : 'status'"
      aria-live="polite"
      data-testid="devices-status-msg"
    >
      {{ statusMessage }}
    </div>

    <div v-if="loadError" class="form-error" role="alert">
      <span>{{ loadError }}</span>
      <button type="button" class="btn btn-xs" @click="loadSessions(false)">重试</button>
    </div>

    <div v-else-if="loading && orderedSessions.length === 0" class="devices-empty" role="status">
      正在读取登录设备…
    </div>

    <template v-else>
      <ul class="device-list" data-testid="profile-devices-list">
        <li
          v-for="item in orderedSessions"
          :key="item.id"
          class="device-item"
          :class="{ 'is-current': item.isCurrent }"
          :data-session-id="item.id"
          :data-is-current="item.isCurrent ? 'true' : 'false'"
        >
          <div class="device-line">
            <span class="device-badge-icon mono" aria-hidden="true">
              {{ item.isCurrent ? '当前' : item.browserName.slice(0, 2).toUpperCase() }}
            </span>

            <div class="device-meta">
              <div class="device-title-row">
                <strong>{{ item.deviceName }}</strong>
                <span class="device-client">{{ item.osName }} · {{ item.browserName }}</span>
              </div>
              <small class="mono device-times">
                登录时间 {{ formatDateTime(item.createdAt) }} · 最近活跃
                {{ formatDateTime(item.lastSeenAt) }}
              </small>
            </div>

            <span
              v-if="item.isCurrent"
              class="tag tag-accent device-current"
              data-testid="device-current-badge"
            >
              当前设备
            </span>

            <button
              v-else
              type="button"
              class="btn btn-sm"
              :disabled="Boolean(revokingId)"
              :aria-expanded="pendingRevokeId === item.id"
              :aria-label="
                pendingRevokeId === item.id
                  ? `取消退出 ${item.deviceName} ${item.browserName}`
                  : `退出 ${item.deviceName} ${item.browserName}`
              "
              data-testid="device-revoke-trigger"
              @click="toggleInlineConfirm(item)"
            >
              {{ pendingRevokeId === item.id ? '取消' : '退出登录' }}
            </button>
          </div>

          <div
            v-if="!item.isCurrent && pendingRevokeId === item.id"
            class="device-confirm"
            role="group"
            :aria-label="`确认退出 ${item.deviceName} ${item.browserName}`"
          >
            <div class="device-confirm-copy">
              <strong>让「{{ item.deviceName }} · {{ item.browserName }}」退出登录？</strong>
              <small>仅退出该次登录会话，其他已登录设备与个人访问令牌不受影响。</small>
            </div>
            <div class="device-confirm-actions">
              <button
                type="button"
                class="btn btn-sm"
                :disabled="revokingId === item.id"
                @click="pendingRevokeId = null"
              >
                取消
              </button>
              <button
                type="button"
                class="btn btn-sm btn-danger-solid"
                :disabled="revokingId === item.id"
                data-testid="device-confirm-revoke-btn"
                @click="confirmRevoke(item)"
              >
                {{ revokingId === item.id ? '退出中…' : '确认退出' }}
              </button>
            </div>
          </div>
        </li>
      </ul>

      <p
        v-if="orderedSessions.length === 1"
        class="devices-single-note"
        data-testid="devices-no-others"
      >
        当前没有其他已登录设备。
      </p>
    </template>
  </section>
</template>

<style scoped>
.devices-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.devices-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.devices-head strong {
  font-size: 14px;
}

.device-status {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-left: 4px solid var(--accent);
  background: var(--soft);
  color: var(--ink);
  font-size: 12.5px;
}

.device-status.failed {
  border-left-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger);
}

.device-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
}

.device-item {
  border-bottom: 1px solid var(--line);
}

.device-item:last-child {
  border-bottom: 0;
}

.device-line {
  padding: 14px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.device-badge-icon {
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.device-item.is-current .device-badge-icon {
  border-color: var(--accent);
  background: var(--soft);
  color: var(--accent);
}

.device-meta {
  flex: 1;
  min-width: 180px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.device-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.device-title-row strong {
  font-size: 14px;
  color: var(--ink);
}

.device-client {
  font-size: 12.5px;
  color: var(--ink-2);
}

.device-times {
  font-size: 11.5px;
  color: var(--ink-3);
}

.device-current {
  flex-shrink: 0;
}

.device-confirm {
  padding: 12px 16px;
  border-top: 1px dashed var(--line);
  background: var(--bg-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.device-confirm-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.device-confirm-copy strong {
  font-size: 13px;
  color: var(--ink);
}

.device-confirm-copy small {
  font-size: 12px;
  color: var(--ink-2);
}

.device-confirm-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.devices-single-note {
  padding: 12px 14px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink-2);
  font-size: 13px;
  margin: 0;
}

.devices-empty {
  padding: 32px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-2);
}
</style>
