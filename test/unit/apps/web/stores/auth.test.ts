import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@src/web/api/client';
import { useAuthStore } from '@src/web/stores/auth';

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
  vi.useRealTimers();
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

  it('keeps the deployment unconfirmed when status cannot be fetched', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const auth = useAuthStore();
    await auth.bootstrap();

    expect(auth.initialized).toBeNull();
    expect(auth.user).toBeNull();
    expect(auth.unavailable).toBe(true);
    expect(auth.bootstrapped).toBe(false);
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

  it('retains the user when logout fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const auth = useAuthStore();
    auth.setUser(ADMIN_USER);
    await expect(auth.logout()).rejects.toBeInstanceOf(ApiError);
    expect(auth.user).toEqual(ADMIN_USER);
  });
});

it.each([
  () => jsonResponse({ error: { code: 'UNAUTHENTICATED' } }, 503),
  () => jsonResponse({ error: { code: 'PROVIDER_ERROR' } }, 401),
  () => new Response('bad gateway', { status: 401 }),
  () => jsonResponse({ user: { role: 'admin' } }),
  () => jsonResponse(null),
  () => { throw new TypeError('offline'); },
])('身份暂时不可用时阻止放行，并允许重新确认', async fail => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(jsonResponse({ initialized: true }))
    .mockImplementationOnce(fail)
    .mockResolvedValueOnce(jsonResponse({ initialized: true }))
    .mockResolvedValueOnce(jsonResponse({ user: ADMIN_USER }));
  vi.stubGlobal('fetch', fetchMock);
  const auth = useAuthStore();
  await Promise.all([auth.bootstrap(), auth.bootstrap()]);
  expect(auth.bootstrapped).toBe(false);
  expect(auth.unavailable).toBe(true);
  expect(auth.user).toBeNull();
  await auth.bootstrap();
  expect(auth.user).toEqual(ADMIN_USER);
  expect(auth.unavailable).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('启动网络失败留下本地诊断，存储拒写也不影响重试', async () => {
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('private')));
  const auth = useAuthStore();
  await auth.bootstrap();
  const raw = setItem.mock.calls[0]![1];
  expect(JSON.parse(raw)[0]).toMatchObject({ stage: 'auth.status', result: 'network' });
  expect(raw).not.toContain('private');
  setItem.mockImplementation(() => { throw new Error(); });
  await auth.bootstrap();
  expect(auth.unavailable).toBe(true);
});

it('身份接口明确返回账号停用时确认未登录', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(jsonResponse({ initialized: true }))
    .mockResolvedValueOnce(jsonResponse({ error: { code: 'ACCOUNT_DISABLED' } }, 401)));
  const auth = useAuthStore();
  await auth.bootstrap();
  expect(auth.bootstrapped).toBe(true);
  expect(auth.user).toBeNull();
  expect(auth.unavailable).toBe(false);
});

it('启动超时不跳登录，不在浏览器诊断中存储用户信息，最多保留一百条', async () => {
  vi.useFakeTimers();
  let raw = JSON.stringify(Array.from({ length: 100 }, () => ({})));
  vi.stubGlobal('localStorage', { getItem: () => raw, setItem: (_: string, next: string) => { raw = next; } });
  vi.stubGlobal('fetch', vi.fn((_: string, options: RequestInit) =>
    new Promise((_, reject) => options.signal!.addEventListener('abort', () => reject(new Error('private'))))));
  const auth = useAuthStore();
  const pending = auth.bootstrap();
  await vi.advanceTimersByTimeAsync(15000);
  await pending;
  expect(auth.bootstrapped).toBe(false);
  expect(auth.unavailable).toBe(true);
  expect(JSON.parse(raw)).toHaveLength(100);
  expect(JSON.parse(raw).at(-1)).toMatchObject({ result: 'timeout' });
  expect(raw).not.toContain('private');
});

it.each(['setup', 'signed-out', 'signed-in'])('重连时保留同一提示，确认后收起 %s', async state => {
  let resolveStatus!: (response: Response) => void;
  const status = new Promise<Response>(resolve => { resolveStatus = resolve; });
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(jsonResponse(null))
    .mockReturnValueOnce(status)
    .mockResolvedValueOnce(state === 'signed-out'
      ? jsonResponse({ error: { code: 'UNAUTHENTICATED' } }, 401)
      : jsonResponse({ user: ADMIN_USER }));
  vi.stubGlobal('fetch', fetchMock);
  const auth = useAuthStore();
  await auth.bootstrap();
  await auth.bootstrap();
  expect(auth.unavailable).toBe(true);
  const attempts = [auth.bootstrap(), auth.bootstrap()];
  expect(auth.checking).toBe(true);
  expect(auth.unavailable).toBe(true);
  expect(auth.bootstrapped).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  resolveStatus(jsonResponse({ initialized: state !== 'setup' }));
  await Promise.all(attempts);
  expect(auth.unavailable).toBe(false);
  expect(auth.bootstrapped).toBe(true);
  expect(auth.user).toEqual(state === 'signed-in' ? ADMIN_USER : null);
  await auth.bootstrap();
  expect(fetchMock).toHaveBeenCalledTimes(state === 'setup' ? 3 : 4);
});

it('已登录页面与重连提示可同时存在，重连失败和恢复都保留当前用户对象', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(jsonResponse({ user: ADMIN_USER }))
    .mockResolvedValueOnce(jsonResponse({}, 503))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(jsonResponse({ user: ADMIN_USER }));
  vi.stubGlobal('fetch', fetchMock);
  const auth = useAuthStore();
  await auth.login({ username: 'admin', password: 'secret123' });
  const original = auth.user;
  await Promise.all([auth.verifySession(), auth.verifySession()]);
  expect(auth.bootstrapped).toBe(true);
  expect(auth.user).toBe(original);
  expect(auth.unavailable).toBe(true);
  await auth.verifySession();
  expect(auth.unavailable).toBe(true);
  expect(auth.user).toBe(original);
  await auth.verifySession();
  expect(auth.unavailable).toBe(false);
  expect(auth.user).toBe(original);
  expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
    '/api/auth/login', '/api/auth/me', '/api/auth/me', '/api/auth/me',
  ]);
});

it.each([
  () => jsonResponse({ error: { code: 'UNAUTHENTICATED' } }, 401),
  () => jsonResponse({ error: { code: 'ACCOUNT_DISABLED' } }, 401),
  () => jsonResponse({ user: { ...ADMIN_USER, id: 'another-account' } }),
])('重连确认会话失效、停用或切换账号时不再展示旧页面', async respond => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(jsonResponse({ user: ADMIN_USER }))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockImplementationOnce(respond));
  const auth = useAuthStore();
  await auth.login({ username: 'admin', password: 'secret123' });
  await auth.verifySession();
  expect(auth.unavailable).toBe(true);
  await auth.verifySession();
  expect(auth.user).toBeNull();
  expect(auth.unavailable).toBe(false);
});

it('迟到的会话复核不能恢复已退出账号或覆盖新会话', async () => {
  let resolve!: (response: Response) => void;
  const result = new Promise<Response>(r => { resolve = r; });
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(jsonResponse({ user: ADMIN_USER }))
    .mockReturnValueOnce(result)
    .mockResolvedValueOnce(jsonResponse({ user: { ...ADMIN_USER, id: 'new' } })));
  const auth = useAuthStore();
  await auth.login({ username: 'admin', password: 'secret123' });
  const checking = auth.verifySession();
  auth.clear();
  await auth.login({ username: 'new', password: 'secret123' });
  resolve(jsonResponse({ error: { code: 'UNAUTHENTICATED' } }, 401));
  await checking;
  expect(auth.user?.id).toBe('new');
  expect(auth.unavailable).toBe(false);
});
