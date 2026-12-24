<script setup lang="ts">
import {
  LOGIN_LOG_DEFAULT_LIMIT,
  LOGIN_LOG_RETENTION_DAYS,
  type LoginLogItem,
} from '@rinova/shared';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import {
  formatLoginLogClientField,
  formatLoginLogDisplayName,
  formatLoginLogFailureReason,
  formatLoginLogStatus,
  hasActiveLoginLogFilters,
  isLoginLogsAuthError,
  loginLogsApi,
  validateLoginLogsDateRange,
  type LoginLogStatusFilter,
  type LoginLogsFilterDraft,
} from '../../api/login-logs';
import { useAuthStore } from '../../stores/auth';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatDateTimeSeconds } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RDateInput from '../base/RDateInput.vue';

const auth = useAuthStore();

const filters = reactive<LoginLogsFilterDraft>({
  username: '',
  status: 'all',
  startDate: '',
  endDate: '',
});

const logs = ref<LoginLogItem[]>([]);
const total = ref(0);
const retentionDays = ref(LOGIN_LOG_RETENTION_DAYS);
const limit = ref(LOGIN_LOG_DEFAULT_LIMIT);
const offset = ref(0);
const loading = ref(false);
const loadError = ref('');
const authBlocked = ref(false);
const filterError = ref('');
const lastQueryFiltered = ref(false);

let requestSeq = 0;

const hasFilters = computed(() => hasActiveLoginLogFilters(filters));
const currentPage = computed(() => Math.floor(offset.value / limit.value) + 1);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / limit.value)));

const STATUS_OPTIONS: ReadonlyArray<{ value: LoginLogStatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' },
];

function clearRenderedList(): void {
  logs.value = [];
  total.value = 0;
}

async function fetchLogs(resetOffset = false): Promise<void> {
  if (!auth.isAdmin) {
    clearRenderedList();
    authBlocked.value = true;
    loadError.value = '需要管理员权限';
    return;
  }

  const dateValidationError = validateLoginLogsDateRange(filters.startDate, filters.endDate);
  if (dateValidationError) {
    filterError.value = dateValidationError;
    return;
  }
  filterError.value = '';

  if (resetOffset) {
    offset.value = 0;
  }

  const seq = ++requestSeq;
  const queryFiltered = hasActiveLoginLogFilters(filters);
  loading.value = true;
  loadError.value = '';
  authBlocked.value = false;

  try {
    const response = await loginLogsApi.list(
      {
        username: filters.username,
        status: filters.status,
        startDate: filters.startDate,
        endDate: filters.endDate,
      },
      {
        limit: limit.value,
        offset: offset.value,
      },
    );
    if (seq !== requestSeq) {
      return;
    }
    logs.value = response.logs;
    total.value = response.total;
    retentionDays.value = response.retentionDays;
    lastQueryFiltered.value = queryFiltered;
  } catch (error) {
    if (seq !== requestSeq) {
      return;
    }
    if (isLoginLogsAuthError(error)) {
      clearRenderedList();
      authBlocked.value = true;
      loadError.value = formatErrorMessage(error, '当前登录状态或管理员权限已失效');
    } else {
      clearRenderedList();
      loadError.value = formatErrorMessage(error, '加载登录日志失败，请稍后重试');
    }
  } finally {
    if (seq === requestSeq) {
      loading.value = false;
    }
  }
}

function submitSearch(): void {
  void fetchLogs(true);
}

function selectStatus(status: LoginLogStatusFilter): void {
  if (filters.status === status && !loadError.value) {
    return;
  }
  filters.status = status;
  void fetchLogs(true);
}

function onDateChange(): void {
  const err = validateLoginLogsDateRange(filters.startDate, filters.endDate);
  filterError.value = err ?? '';
  if (!err) {
    void fetchLogs(true);
  }
}

function clearUsername(): void {
  filters.username = '';
  void fetchLogs(true);
}

function clearAllFilters(): void {
  filters.username = '';
  filters.status = 'all';
  filters.startDate = '';
  filters.endDate = '';
  filterError.value = '';
  void fetchLogs(true);
}

function goPrevPage(): void {
  if (offset.value <= 0 || loading.value) {
    return;
  }
  offset.value = Math.max(0, offset.value - limit.value);
  void fetchLogs(false);
}

function goNextPage(): void {
  if (currentPage.value >= totalPages.value || loading.value) {
    return;
  }
  offset.value += limit.value;
  void fetchLogs(false);
}

watch(
  () => auth.isAdmin,
  (isAdmin) => {
    if (!isAdmin) {
      requestSeq += 1;
      clearRenderedList();
      authBlocked.value = true;
      loadError.value = '当前账号无权查看登录日志';
    }
  },
);

onMounted(() => {
  void fetchLogs(true);
});
</script>

<template>
  <div class="pane-stack" data-testid="admin-login-logs-panel">
    <form class="logs-toolbar" novalidate @submit.prevent="submitSearch">
      <div class="search-box logs-account-search">
        <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
        <input
          v-model="filters.username"
          type="search"
          class="input"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-label="按账号筛选"
          placeholder="精确匹配账号"
          data-testid="login-logs-username"
        />
        <button
          v-if="filters.username"
          type="button"
          class="search-box-clear"
          aria-label="清空账号筛选"
          @click="clearUsername"
        >
          <AppIcon name="close" :size="12" />
        </button>
      </div>

      <div class="seg-filter" role="radiogroup" aria-label="按登录结果筛选">
        <button
          v-for="opt in STATUS_OPTIONS"
          :key="opt.value"
          type="button"
          role="radio"
          class="seg-btn"
          :class="{ active: filters.status === opt.value }"
          :aria-checked="filters.status === opt.value"
          :data-testid="`login-logs-status-${opt.value}`"
          @click="selectStatus(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <div class="logs-date-range">
        <RDateInput
          v-model="filters.startDate"
          aria-label="开始日期"
          placeholder="YYYY-MM-DD"
          :invalid="Boolean(filterError)"
          data-testid="login-logs-start-date"
          @change="onDateChange"
        />
        <span class="date-sep">至</span>
        <RDateInput
          v-model="filters.endDate"
          aria-label="结束日期"
          placeholder="YYYY-MM-DD"
          :invalid="Boolean(filterError)"
          data-testid="login-logs-end-date"
          @change="onDateChange"
        />
      </div>

      <div class="logs-toolbar-actions">
        <RButton
          type="submit"
          variant="primary"
          :disabled="loading"
          data-testid="login-logs-submit"
        >
          查询
        </RButton>
        <RButton
          v-if="hasFilters"
          type="button"
          :disabled="loading"
          data-testid="login-logs-clear"
          @click="clearAllFilters"
        >
          清空筛选
        </RButton>
        <RButton
          type="button"
          :disabled="loading"
          aria-label="刷新登录日志"
          data-testid="login-logs-refresh"
          @click="fetchLogs(false)"
        >
          <AppIcon name="refresh" :size="14" />
          <span>刷新</span>
        </RButton>
      </div>
    </form>

    <div
      v-if="filterError"
      class="form-error"
      role="alert"
      data-testid="login-logs-filter-error"
    >
      {{ filterError }}
    </div>

    <div v-if="!loadError" class="logs-meta-bar">
      <span>
        共 <strong class="mono">{{ total }}</strong> 条记录
      </span>
      <span class="field-hint">默认按登录时间倒序展示，保留最近 {{ retentionDays }} 天</span>
    </div>

    <div
      v-if="loadError"
      class="card-box logs-state-box"
      data-testid="login-logs-error"
    >
      <div class="form-error logs-state-alert" role="alert">{{ loadError }}</div>
      <RButton v-if="!authBlocked" variant="primary" :disabled="loading" @click="fetchLogs(false)">
        <AppIcon name="refresh" :size="14" />
        <span>重试加载</span>
      </RButton>
    </div>

    <div v-else-if="loading && logs.length === 0" class="card-box logs-state-box">
      <span class="field-hint">正在加载登录日志…</span>
    </div>

    <div
      v-else-if="logs.length === 0"
      class="card-box logs-state-box"
      data-testid="login-logs-empty"
    >
      <AppIcon name="history" :size="24" />
      <template v-if="lastQueryFiltered || hasFilters">
        <strong>没有符合条件的登录日志</strong>
        <span class="field-hint">
          账号按去首尾空格并转小写后的登录名精确匹配；日期范围按本地时区包含起止当日。
        </span>
        <RButton type="button" @click="clearAllFilters">清空筛选</RButton>
      </template>
      <template v-else>
        <strong>暂无登录日志</strong>
        <span class="field-hint">
          成员通过账号密码登录平台后，记录会按时间倒序保留最近 {{ retentionDays }} 天。
        </span>
      </template>
    </div>

    <template v-else>
      <!-- Desktop Table (>=861px) -->
      <div class="table-wrap adm-table">
        <table class="logs-table" data-testid="login-logs-table">
          <thead>
            <tr>
              <th>登录时间</th>
              <th>账号</th>
              <th>昵称</th>
              <th>来源 IP</th>
              <th>设备</th>
              <th>操作系统</th>
              <th>浏览器</th>
              <th>结果</th>
              <th>失败原因</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in logs" :key="item.id">
              <td class="mono logs-time">{{ formatDateTimeSeconds(item.createdAt) }}</td>
              <td class="mono logs-username">{{ item.username }}</td>
              <td>{{ formatLoginLogDisplayName(item.displayName) }}</td>
              <td class="mono">{{ formatLoginLogClientField(item.ipAddress) }}</td>
              <td>{{ formatLoginLogClientField(item.deviceName) }}</td>
              <td>{{ formatLoginLogClientField(item.osName) }}</td>
              <td>{{ formatLoginLogClientField(item.browserName) }}</td>
              <td>
                <span
                  class="tag"
                  :class="item.status === 'success' ? 'tag-mint' : 'tag-danger'"
                >
                  {{ formatLoginLogStatus(item.status) }}
                </span>
              </td>
              <td :class="{ 'logs-reason-failed': item.status === 'failed' }">
                {{ formatLoginLogFailureReason(item.status, item.failureReason) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Mobile Cards (<=860px) -->
      <div class="adm-cards" role="list" data-testid="login-logs-cards">
        <article
          v-for="item in logs"
          :key="item.id"
          class="adm-card"
          role="listitem"
        >
          <div class="adm-card-head">
            <div class="card-account">
              <strong class="mono">{{ item.username }}</strong>
              <span class="card-nickname">{{ formatLoginLogDisplayName(item.displayName) }}</span>
            </div>
            <span
              class="tag"
              :class="item.status === 'success' ? 'tag-mint' : 'tag-danger'"
            >
              {{ formatLoginLogStatus(item.status) }}
            </span>
          </div>

          <div class="adm-card-meta">
            <span>登录时间：<span class="mono">{{ formatDateTimeSeconds(item.createdAt) }}</span></span>
            <span>来源 IP：<span class="mono">{{ formatLoginLogClientField(item.ipAddress) }}</span></span>
            <span>
              客户端：{{ formatLoginLogClientField(item.deviceName) }} ·
              {{ formatLoginLogClientField(item.osName) }} ·
              {{ formatLoginLogClientField(item.browserName) }}
            </span>
            <span>
              失败原因：
              <span :class="{ 'logs-reason-failed': item.status === 'failed' }">
                {{ formatLoginLogFailureReason(item.status, item.failureReason) }}
              </span>
            </span>
          </div>
        </article>
      </div>

      <div v-if="totalPages > 1" class="logs-pagination" data-testid="login-logs-pagination">
        <RButton
          type="button"
          size="sm"
          :disabled="loading || currentPage <= 1"
          @click="goPrevPage"
        >
          上一页
        </RButton>
        <span class="mono field-hint">第 {{ currentPage }} / {{ totalPages }} 页</span>
        <RButton
          type="button"
          size="sm"
          :disabled="loading || currentPage >= totalPages"
          @click="goNextPage"
        >
          下一页
        </RButton>
      </div>
    </template>
  </div>
</template>

<style scoped>
.pane-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.logs-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.logs-account-search {
  width: 220px;
  max-width: 100%;
}

.logs-date-range {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.date-sep {
  font-size: 12px;
  color: var(--ink-3);
}

.logs-toolbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex-wrap: wrap;
}

.logs-meta-bar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--ink-2);
}

.logs-state-box {
  padding: 36px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.logs-state-alert {
  width: 100%;
  max-width: 480px;
  text-align: left;
}

.table-wrap {
  border: 1px solid var(--line);
  overflow-x: auto;
}

.logs-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--bg);
}

.logs-table th,
.logs-table td {
  padding: 11px 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-size: 13px;
  white-space: nowrap;
}

.logs-table th {
  background: var(--bg-subtle);
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-2);
}

.logs-table tr:last-child td {
  border-bottom: 0;
}

.logs-time {
  font-size: 12px;
  color: var(--ink-2);
}

.logs-username {
  font-weight: 600;
  color: var(--ink);
}

.logs-reason-failed {
  color: var(--danger);
}

.adm-cards {
  display: none;
}

.logs-pagination {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}

@media (max-width: 860px) {
  .adm-table {
    display: none;
  }

  .adm-cards {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .adm-card {
    border: 1px solid var(--line);
    background: var(--bg);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .adm-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .card-account {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
  }

  .card-nickname {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .adm-card-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .logs-account-search {
    flex: 1 1 100%;
    width: 100%;
  }

  .logs-date-range {
    width: 100%;
  }

  .logs-date-range :deep(.r-date-field) {
    flex: 1 1 132px;
    width: auto;
    min-width: 0;
  }

  .logs-toolbar-actions {
    margin-left: 0;
  }
}
</style>
