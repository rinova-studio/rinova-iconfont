import type { AuthUser, LoginInput, SetupInput } from '@rinova/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { ApiError, apiGet, apiPost } from '../api/client';

export const useAuthStore = defineStore('auth', () => {
  const initialized = ref<boolean | null>(null);
  const user = ref<AuthUser | null>(null);
  const bootstrapped = ref(false);
  const isAdmin = computed(() => user.value?.role === 'admin');

  async function bootstrap(): Promise<void> {
    if (bootstrapped.value) {
      return;
    }
    try {
      const status = await apiGet<{ initialized: boolean }>('/api/auth/status');
      initialized.value = status.initialized;
      if (status.initialized) {
        try {
          const me = await apiGet<{ user: AuthUser }>('/api/auth/me');
          user.value = me.user;
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            user.value = null;
          } else {
            throw error;
          }
        }
      }
    } catch {
      initialized.value = true;
      user.value = null;
    }
    bootstrapped.value = true;
  }

  async function setup(input: SetupInput): Promise<AuthUser> {
    const response = await apiPost<{ user: AuthUser }>('/api/auth/setup', input);
    user.value = response.user;
    initialized.value = true;
    bootstrapped.value = true;
    return response.user;
  }

  async function login(input: LoginInput): Promise<AuthUser> {
    const response = await apiPost<{ user: AuthUser }>('/api/auth/login', input);
    user.value = response.user;
    initialized.value = true;
    bootstrapped.value = true;
    return response.user;
  }

  async function logout(): Promise<void> {
    try {
      await apiPost<void>('/api/auth/logout');
    } finally {
      user.value = null;
    }
  }

  function setUser(next: AuthUser): void {
    user.value = next;
  }

  function clear(): void {
    user.value = null;
  }

  return {
    initialized,
    user,
    bootstrapped,
    isAdmin,
    bootstrap,
    setup,
    login,
    logout,
    setUser,
    clear,
  };
});
