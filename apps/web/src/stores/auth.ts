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
  const avatarVersion = ref(0);
  const isAdmin = computed(() => user.value?.role === 'admin');
  const avatarUrl = computed(() => {
    const avatarPath = user.value?.avatarPath;
    if (!avatarPath) {
      return null;
    }
    const filename = avatarPath.split('/').pop();
    if (!filename) {
      return null;
    }
    const suffix = avatarVersion.value > 0 ? `?v=${avatarVersion.value}` : '';
    return `/api/avatars/${encodeURIComponent(filename)}${suffix}`;
  });
  let pending: Promise<void> | undefined;
  let lastLoss: { reason: Outcome; trace: Trace } | undefined;

  function logRedirect(reason?: Outcome) {
    record('auth.redirect', reason ?? lastLoss?.reason ?? 'signed_out', lastLoss?.trace ?? beginTrace());
  }

  function clear(reason: Outcome = 'signed_out', trace = beginTrace()) {
    sessionChanged();
    unavailable.value = false;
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

  async function restore(previous: AuthUser | null): Promise<void> {
    let stage: 'auth.status' | 'auth.me' = 'auth.status';
    let trace = beginTrace();
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = setTimeout(() => controller.abort(new DOMException('超时', 'TimeoutError')), 15000);
    const options = { signal, cache: 'no-store' as const };
    try {
      if (!previous) {
        const status = await apiRequest<{ initialized: boolean }>('/api/auth/status', options, undefined, trace);
        if (typeof status?.initialized !== 'boolean') throw new Error();
        record(stage, 'success', trace);
        if (!status.initialized) {
          initialized.value = false;
          bootstrapped.value = true;
          unavailable.value = false;
          return;
        }
        trace = beginTrace();
      }
      stage = 'auth.me';
      const me = await apiRequest<{ user: AuthUser }>('/api/auth/me', options, undefined, trace);
      // 登录、退出或个人资料更新后，旧请求不得覆盖新状态。
      if (previous !== user.value) return;
      const next = checkedUser(me?.user);
      if (previous && next.id !== previous.id) {
        record(stage, 'account_changed', trace);
        clear('account_changed', trace);
        return;
      }
      if (previous) {
        // 原地核实权限，不重建用户对象或干扰表单编辑。
        previous.role = next.role;
        unavailable.value = false;
      } else {
        signedIn(next);
      }
      record(stage, 'success', trace);
    } catch (error) {
      if (previous !== user.value) return;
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

  function check(previous: AuthUser | null) {
    if (pending) return pending;
    checking.value = true;
    pending = restore(previous).finally(() => {
      checking.value = false;
      pending = undefined;
    });
    return pending;
  }

  async function bootstrap(): Promise<void> {
    if (!bootstrapped.value) await check(null);
  }

  async function verifySession(): Promise<void> {
    if (bootstrapped.value && user.value) await check(user.value);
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

  function setUser(next: AuthUser, bumpAvatar = false): void {
    if (bootstrapped.value && user.value?.id !== next?.id) return;
    user.value = checkedUser(next);
    if (bumpAvatar) {
      avatarVersion.value += 1;
    }
  }

  return {
    initialized, user, bootstrapped, isAdmin, avatarUrl, avatarVersion, unavailable, checking,
    bootstrap, verifySession, setup, login, logout, setUser, clear, logRedirect,
  };
});
