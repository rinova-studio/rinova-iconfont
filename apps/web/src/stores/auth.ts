import type { AuthUser, LoginInput, SetupInput } from '@rinova/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { apiPost, apiRequest, authLoss, failureKind, sessionChanged } from '../api/client';
import { beginTrace, record, type Outcome, type Trace } from '../api/diagnostics';

function checkedUser(user: AuthUser | undefined): AuthUser {
  if (!user || typeof user.id !== 'string' || !user.id || typeof user.username !== 'string' ||
      typeof user.displayName !== 'string' || !['admin', 'member'].includes(user.role) ||
      !(user.avatarPath === null || typeof user.avatarPath === 'string')) {
    throw new Error('账号信息暂时不可用，请重试');
  }
  return user;
}

export const useAuthStore = defineStore('auth', () => {
  const initialized = ref<boolean | null>(null);
  const user = ref<AuthUser | null>(null);
  const bootstrapped = ref(false);
  const unavailable = ref(false);
  const checking = ref(false);
  const isAdmin = computed(() => user.value?.role === 'admin');
  let pending: Promise<void> | undefined;
  let lastLoss: { reason: Outcome; trace: Trace } | undefined;

  function logRedirect(reason?: Outcome) {
    record('auth.redirect', reason ?? lastLoss?.reason ?? 'signed_out', lastLoss?.trace ?? beginTrace());
  }

  function clear(reason: Outcome = 'signed_out', trace = beginTrace()) {
    sessionChanged();
    lastLoss = { reason, trace };
    user.value = null;
  }

  function signedIn(next: AuthUser) {
    user.value = checkedUser(next);
    sessionChanged();
    lastLoss = undefined;
    initialized.value = true;
    bootstrapped.value = true;
    unavailable.value = false;
    return next;
  }

  async function restore(): Promise<void> {
    let stage: 'auth.status' | 'auth.me' = 'auth.status';
    let trace = beginTrace();
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = setTimeout(() => controller.abort(new DOMException('超时', 'TimeoutError')), 15000);
    const options = { signal, cache: 'no-store' as const };
    try {
      const status = await apiRequest<{ initialized: boolean }>('/api/auth/status', options, undefined, trace);
      if (typeof status?.initialized !== 'boolean') throw new Error();
      record(stage, 'success', trace);
      if (status.initialized) {
        stage = 'auth.me';
        trace = beginTrace();
        const me = await apiRequest<{ user: AuthUser }>('/api/auth/me', options, undefined, trace);
        signedIn(me?.user);
        record(stage, 'success', trace);
      } else {
        initialized.value = false;
        bootstrapped.value = true;
      }
    } catch (error) {
      // 只有已初始化平台的身份接口明确拒绝，才能确认未登录。
      const reason = stage === 'auth.me' && !signal.aborted ? authLoss(error) : undefined;
      if (reason) {
        record(stage, reason, trace);
        clear(reason, trace);
        initialized.value = true;
        bootstrapped.value = true;
        return;
      }
      record(stage, authLoss(error) ? 'invalid_response' : failureKind(error, signal), trace);
      unavailable.value = true;
    } finally {
      clearTimeout(timer);
    }
  }

  async function bootstrap(): Promise<void> {
    if (bootstrapped.value) return;
    if (pending) return pending;
    // 重连期间保留同一个提示，确认身份或初始化状态后再收起。
    checking.value = true;
    pending = restore().finally(() => {
      if (bootstrapped.value) unavailable.value = false;
      checking.value = false;
      pending = undefined;
    });
    return pending;
  }

  async function setup(input: SetupInput): Promise<AuthUser> {
    const response = await apiPost<{ user: AuthUser }>('/api/auth/setup', input);
    return signedIn(response?.user);
  }

  async function login(input: LoginInput): Promise<AuthUser> {
    const response = await apiPost<{ user: AuthUser }>('/api/auth/login', input);
    return signedIn(response?.user);
  }

  async function logout(): Promise<void> {
    const trace = beginTrace();
    try {
      await apiRequest<void>('/api/auth/logout', { method: 'POST' }, undefined, trace);
      if (trace.status !== 204) throw new Error();
      record('auth.logout', 'success', trace);
      clear('logout', trace);
    } catch (error) {
      record('auth.logout', failureKind(error), trace);
      const reason = authLoss(error);
      if (!reason) throw error;
      clear(reason, trace);
    }
  }

  function setUser(next: AuthUser): void {
    if (bootstrapped.value && user.value?.id !== next?.id) return;
    user.value = checkedUser(next);
  }

  return {
    initialized, user, bootstrapped, isAdmin, unavailable, checking,
    bootstrap, setup, login, logout, setUser, clear, logRedirect,
  };
});
