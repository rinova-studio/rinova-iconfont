import {
  APP_NAME,
  APP_VERSION,
  normalizeVersionTag,
  type AboutInfoResponse,
} from '@rinova/shared';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { aboutApi } from '../api/about';
import { formatErrorMessage } from '../utils/error-messages';

export const useAboutStore = defineStore('about', () => {
  const boundUserId = ref<string | null>(null);
  const appName = ref(APP_NAME);
  const currentVersion = ref(APP_VERSION);
  const releasedAt = ref('');
  const hasUnreadUpdate = ref(false);
  const lastReadVersion = ref<string | null>(null);
  const info = ref<AboutInfoResponse | null>(null);
  const loading = ref(false);
  const error = ref('');

  let bindEpoch = 0;
  let stateSeq = 0;
  let markingKey: string | null = null;

  function reset(): void {
    appName.value = APP_NAME;
    currentVersion.value = APP_VERSION;
    releasedAt.value = '';
    hasUnreadUpdate.value = false;
    lastReadVersion.value = null;
    info.value = null;
    loading.value = false;
    error.value = '';
    markingKey = null;
  }

  function bindUser(userId: string | null): void {
    if (userId === boundUserId.value) {
      return;
    }
    bindEpoch += 1;
    stateSeq += 1;
    boundUserId.value = userId;
    reset();
    if (userId) {
      void refreshStatus();
    }
  }

  async function refreshStatus(): Promise<void> {
    if (!boundUserId.value) {
      return;
    }
    const epoch = bindEpoch;
    const seq = ++stateSeq;
    try {
      const status = await aboutApi.getStatus();
      if (epoch !== bindEpoch || seq !== stateSeq) {
        return;
      }
      appName.value = status.appName;
      currentVersion.value = status.currentVersion;
      releasedAt.value = status.releasedAt;
      hasUnreadUpdate.value = status.hasUnreadUpdate;
      lastReadVersion.value = status.lastReadVersion;
    } catch {
      // 静默忽略顶栏状态探测失败，不清空既有未读状态
    }
  }

  async function loadAbout(): Promise<AboutInfoResponse | null> {
    if (!boundUserId.value) {
      return null;
    }
    const epoch = bindEpoch;
    // 直达页面时状态与详情并发。只有成功取得详情才能使较早的状态请求失效。
    const seq = stateSeq;
    loading.value = true;
    error.value = '';
    try {
      const next = await aboutApi.getAbout();
      if (epoch !== bindEpoch) {
        return null;
      }
      info.value = next;
      if (seq === stateSeq) {
        stateSeq += 1;
        appName.value = next.appName;
        currentVersion.value = next.currentVersion;
        releasedAt.value = next.releasedAt;
        hasUnreadUpdate.value = next.hasUnreadUpdate;
        lastReadVersion.value = next.lastReadVersion;
      }
      return next;
    } catch (caught) {
      if (epoch !== bindEpoch) {
        return null;
      }
      // 未能加载本次更新时保留红点与原状态，并提示用户重试
      error.value = formatErrorMessage(caught, '加载版本更新日志失败，请稍后重试');
      return null;
    } finally {
      if (epoch === bindEpoch) {
        loading.value = false;
      }
    }
  }

  async function markVersionRead(version: string): Promise<boolean> {
    const userId = boundUserId.value;
    const normalized = normalizeVersionTag(version);
    if (!userId || !normalized) {
      return false;
    }
    const key = `${userId}::${normalized}`;
    if (markingKey === key) {
      return false;
    }
    const epoch = bindEpoch;
    const seq = ++stateSeq;
    markingKey = key;
    try {
      const result = await aboutApi.markRead(normalized);
      if (epoch !== bindEpoch) {
        return false;
      }
      if (seq === stateSeq) {
        hasUnreadUpdate.value = result.hasUnreadUpdate;
        lastReadVersion.value = result.lastReadVersion;
      }
      if (info.value) {
        info.value = {
          ...info.value,
          hasUnreadUpdate: result.hasUnreadUpdate,
          lastReadVersion: result.lastReadVersion,
        };
      }
      return true;
    } catch {
      // 标记失败时不错误消除红点，待下次查看或重试后再确认
      return false;
    } finally {
      if (markingKey === key) {
        markingKey = null;
      }
    }
  }

  return {
    boundUserId,
    appName,
    currentVersion,
    releasedAt,
    hasUnreadUpdate,
    lastReadVersion,
    info,
    loading,
    error,
    bindUser,
    refreshStatus,
    loadAbout,
    markVersionRead,
  };
});
