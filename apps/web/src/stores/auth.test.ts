import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { useAuthStore } from './auth';

const ADMIN_USER = {
  id: '01MA0000000000000000000001',
  username: 'admin',
  displayName: '管理员',
  role: 'admin' as const,
  avatarPath: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useAuthStore', () => {
  it('bootstraps an uninitialized deployment without requesting the current user', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/api/auth/status');
      return jsonResponse({ initialized: false });
    });
    vi.stubGlobal('fetch', fetchMock);

    const auth = useAuthStore();
    await auth.bootstrap();

    expect(auth.initialized).toBe(false);
    expect(auth.user).toBeNull();
    expect(auth.bootstrapped).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('bootstraps an initialized deployment and restores the signed-in user', async () => {
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requested.push(url);
        if (url === '/api/auth/status') {
          return jsonResponse({ initialized: true });
        }
        return jsonResponse({ user: ADMIN_USER });
      }),
    );

    const auth = useAuthStore();
    await auth.bootstrap();

    expect(requested).toEqual(['/api/auth/status', '/api/auth/me']);
    expect(auth.initialized).toBe(true);
    expect(auth.user).toEqual(ADMIN_USER);
    expect(auth.isAdmin).toBe(true);
  });

  it('treats a 401 from /api/auth/me as signed out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/auth/status') {
          return jsonResponse({ initialized: true });
        }
        return jsonResponse({ error: { code: 'UNAUTHENTICATED', message: '未登录或会话已过期' } }, 401);
      }),
    );

    const auth = useAuthStore();
    await auth.bootstrap();

    expect(auth.initialized).toBe(true);
    expect(auth.user).toBeNull();
  });

  it('falls back to an initialized state when status cannot be fetched', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const auth = useAuthStore();
    await auth.bootstrap();

    expect(auth.initialized).toBe(true);
    expect(auth.user).toBeNull();
    expect(auth.bootstrapped).toBe(true);
  });

  it('sets the user and initialized flag after setup', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ user: ADMIN_USER }, 201),
    );
    vi.stubGlobal('fetch', fetchMock);

    const auth = useAuthStore();
    const user = await auth.setup({ username: 'admin', displayName: '管理员', password: 'secret123' });

    expect(user).toEqual(ADMIN_USER);
    expect(auth.user).toEqual(ADMIN_USER);
    expect(auth.initialized).toBe(true);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/auth/setup');
    expect(init.method).toBe('POST');
  });

  it('logs in and logs out', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/login') {
        return jsonResponse({ user: ADMIN_USER });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const auth = useAuthStore();
    await auth.login({ username: 'admin', password: 'secret123' });
    expect(auth.user).toEqual(ADMIN_USER);
    expect(auth.bootstrapped).toBe(true);

    await auth.logout();
    expect(auth.user).toBeNull();
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/auth/logout');
  });

  it('clears the user even when logout fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const auth = useAuthStore();
    auth.setUser(ADMIN_USER);
    await expect(auth.logout()).rejects.toBeInstanceOf(ApiError);
    expect(auth.user).toBeNull();
  });
});
