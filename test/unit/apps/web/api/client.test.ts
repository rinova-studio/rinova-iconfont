import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiDelete,
  apiDownload,
  apiDownloadWithMeta,
  apiGet,
  apiPost,
  apiRequest,
  parseDownloadFilename,
  setConnectionIssueHandler,
  setMaintenanceHandler,
  setUnauthorizedHandler,
} from '@src/web/api/client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
  setConnectionIssueHandler(null);
  setMaintenanceHandler(null);
});

describe('apiRequest', () => {
  it('parses JSON success responses', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ ok: true }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const data = await apiGet<{ ok: boolean }>('/api/health');

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/health');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.method).toBe('GET');
  });

  it('sets JSON content type for object bodies but not for FormData', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ ok: true }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await apiPost('/api/profile', { displayName: '新昵称' });
    const postInit = fetchMock.mock.calls[0]![1];
    const postHeaders = new Headers(postInit?.headers);
    expect(postHeaders.get('Content-Type')).toBe('application/json');
    expect(postInit?.body).toBe(JSON.stringify({ displayName: '新昵称' }));

    const form = new FormData();
    form.append('avatar', 'x');
    await apiRequest('/api/profile/avatar', { method: 'POST', body: form });
    const formInit = fetchMock.mock.calls[1]![1];
    expect(new Headers(formInit?.headers).get('Content-Type')).toBeNull();
  });

  it('returns undefined for 204 responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(apiRequest<void>('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('supports DELETE with a JSON body and without a body', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiDelete('/api/projects/p1', { confirmName: '管理后台' });
    const withBodyInit = fetchMock.mock.calls[0]![1];
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1');
    expect(withBodyInit?.method).toBe('DELETE');
    expect(new Headers(withBodyInit?.headers).get('Content-Type')).toBe('application/json');
    expect(withBodyInit?.body).toBe(JSON.stringify({ confirmName: '管理后台' }));

    await apiDelete('/api/projects/p1/groups/g1');
    const noBodyInit = fetchMock.mock.calls[1]![1];
    expect(noBodyInit?.method).toBe('DELETE');
    expect(noBodyInit?.body).toBeUndefined();
  });

  it('throws ApiError with the unified error envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { error: { code: 'ICON_SLUG_CONFLICT', message: '英文标识已存在', details: { slug: 'home' } } },
          409,
        ),
      ),
    );

    const error = await apiGet('/api/projects/p1/imports/commit').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: 'ICON_SLUG_CONFLICT',
      message: '英文标识已存在',
      details: { slug: 'home' },
    });
  });

  it('falls back to a generic message when the error body is not a JSON envelope', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad gateway', { status: 502 })));
    const error = await apiGet('/api/projects').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: 'REQUEST_FAILED', message: '请求失败，请稍后重试' });
  });

  it('maps network failures to NETWORK_ERROR', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const error = await apiGet('/api/projects').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('notifies the unauthorized handler on expired sessions but not on auth endpoints', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ error: { code: 'UNAUTHENTICATED', message: '未登录或会话已过期' } }, 401),
      ),
    );

    await expect(apiGet('/api/projects')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);

    await expect(apiGet('/api/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ error: { code: 'INVALID_CREDENTIALS', message: '账号或密码错误' } }, 401),
      ),
    );
    await expect(apiGet('/api/projects')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('apiDownload', () => {
  it('returns blob and filename from content-disposition', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Blob(['<svg viewBox="0 0 24 24"/>'], { type: 'image/svg+xml' }), {
            status: 200,
            headers: {
              'content-type': 'image/svg+xml',
              'content-disposition': 'attachment; filename="home-draft.svg"',
            },
          }),
      ),
    );
    const result = await apiDownload('/api/projects/p1/icons/i1/svg');
    expect(result.filename).toBe('home-draft.svg');
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('throws unified ApiError for failed downloads and notifies unauthorized handler', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ error: { code: 'UNAUTHENTICATED', message: '未登录或会话已过期' } }, 401),
      ),
    );
    const error = await apiDownload('/api/projects/p1/icons/i1/svg').catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('supports POST downloads with a JSON body', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(new Blob(['zip'], { type: 'application/zip' }), {
          status: 200,
          headers: {
            'content-type': 'application/zip',
            'content-disposition': 'attachment; filename="demo-draft-svgs.zip"',
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiDownload('/api/projects/p1/svg-export', {
      method: 'POST',
      body: { selection: { mode: 'ids', ids: ['i1'] }, variant: 'adjusted' },
    });

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/projects/p1/svg-export');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({
      selection: { mode: 'ids', ids: ['i1'] },
      variant: 'adjusted',
    });
    expect(result.filename).toBe('demo-draft-svgs.zip');
  });
});

describe('maintenance interception', () => {
  it('notifies maintenance on 503 SITE_RESTORING and clears on next successful response', async () => {
    const handler = vi.fn();
    setMaintenanceHandler(handler);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'SITE_RESTORING', message: '站点正在恢复备份，请稍后刷新重试' } },
          503,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    const error = await apiGet('/api/projects').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 503,
      code: 'SITE_RESTORING',
      message: '站点正在恢复备份，请稍后刷新重试',
    });
    expect(handler).toHaveBeenCalledWith(true);
    expect(handler).toHaveBeenCalledTimes(1);

    await apiGet('/api/projects');
    expect(handler).toHaveBeenLastCalledWith(false);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('notifies maintenance when a 503 body contains SITE_RESTORING even without JSON envelope', async () => {
    const handler = vi.fn();
    setMaintenanceHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('SITE_RESTORING', { status: 503 })),
    );

    const error = await apiGet('/api/projects').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 503 });
    expect(handler).toHaveBeenCalledWith(true);
  });

  it('ignores other 503 errors and still clears on 204 success', async () => {
    const handler = vi.fn();
    setMaintenanceHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: 'SERVICE_UNAVAILABLE', message: '服务暂不可用' } }, 503),
        )
        .mockResolvedValueOnce(new Response(null, { status: 204 })),
    );

    await expect(apiGet('/api/projects')).rejects.toBeInstanceOf(ApiError);
    expect(handler).not.toHaveBeenCalledWith(true);

    await apiRequest<void>('/api/auth/logout', { method: 'POST' });
    expect(handler).toHaveBeenCalledWith(false);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('intercepts maintenance on downloads and returns headers on success', async () => {
    const handler = vi.fn();
    setMaintenanceHandler(handler);
    const gzipResponse = (): Response =>
      new Response(new Blob(['tar-gz'], { type: 'application/gzip' }), {
        status: 200,
        headers: {
          'content-disposition': 'attachment; filename="site.tar.gz"',
          'x-content-sha256': 'abc123',
        },
      });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: 'SITE_RESTORING', message: '站点正在恢复备份' } }, 503),
        )
        .mockResolvedValueOnce(gzipResponse())
        .mockResolvedValueOnce(gzipResponse()),
    );

    await expect(apiDownload('/api/admin/site-backup/export')).rejects.toMatchObject({
      status: 503,
      code: 'SITE_RESTORING',
    });
    expect(handler).toHaveBeenCalledWith(true);

    const result = await apiDownloadWithMeta('/api/admin/site-backup/export', {
      method: 'POST',
    });
    expect(handler).toHaveBeenLastCalledWith(false);
    expect(result.filename).toBe('site.tar.gz');
    expect(result.headers.get('x-content-sha256')).toBe('abc123');

    const legacy = await apiDownload('/api/admin/site-backup/export');
    expect(legacy.filename).toBe('site.tar.gz');
    expect(legacy.blob.size).toBeGreaterThan(0);
  });
});

describe('parseDownloadFilename', () => {
  it('supports quoted, unquoted and extended filename formats', () => {
    expect(parseDownloadFilename('attachment; filename="demo.svg"')).toBe('demo.svg');
    expect(parseDownloadFilename('attachment; filename=site.tar.gz')).toBe('site.tar.gz');
    expect(
      parseDownloadFilename(
        "attachment; filename*=UTF-8''rinova-site-backup-20261218T015200Z.tar.gz",
      ),
    ).toBe('rinova-site-backup-20261218T015200Z.tar.gz');
    expect(parseDownloadFilename('attachment')).toBeNull();
    expect(parseDownloadFilename('')).toBeNull();
  });
});

it.each([
  [401, 'AI_PROVIDER_ERROR', false], [401, 'INVALID_CREDENTIALS', false],
  [403, 'FORBIDDEN', false], [502, 'UNAUTHENTICATED', false],
  [401, 'UNAUTHENTICATED', true], [401, 'ACCOUNT_DISABLED', true],
] as const)('普通与下载请求仅处理明确的平台认证失败 %s %s', async (status, code, lost) => {
  const handler = vi.fn();
  setUnauthorizedHandler(handler);
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: { code } }, status)));
  await expect(apiGet('/api/projects')).rejects.toBeInstanceOf(ApiError);
  await expect(apiDownload('/api/projects/archive')).rejects.toBeInstanceOf(ApiError);
  expect(handler).toHaveBeenCalledTimes(lost ? 2 : 0);
});

it('上一次会话迟到的 401 不清除新会话', async () => {
  const { sessionChanged } = await import('@src/web/api/client');
  const handler = vi.fn();
  setUnauthorizedHandler(handler);
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: { code: 'UNAUTHENTICATED' } }, 401)));
  const pending = apiGet('/api/projects');
  sessionChanged();
  await expect(pending).rejects.toBeInstanceOf(ApiError);
  expect(handler).not.toHaveBeenCalled();
});

it('独立令牌失效不清除浏览器会话', async () => {
  const handler = vi.fn();
  setUnauthorizedHandler(handler);
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: { code: 'UNAUTHENTICATED' } }, 401)));
  await expect(apiRequest('/api/mcp', { headers: { Authorization: 'Bearer unit' } }))
    .rejects.toBeInstanceOf(ApiError);
  expect(handler).not.toHaveBeenCalled();
});

it('运行中断网和通用网关错误通知会话复核，认证自身、取消和业务错误不递归触发', async () => {
  const verify = vi.fn();
  setConnectionIssueHandler(verify);
  const cancelled = new AbortController();
  cancelled.abort();
  vi.stubGlobal('fetch', vi.fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(jsonResponse({ error: { code: 'SERVICE_UNAVAILABLE' } }, 503))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockRejectedValueOnce(cancelled.signal.reason)
    .mockResolvedValueOnce(jsonResponse({ error: { code: 'AI_PROVIDER_ERROR' } }, 502))
    .mockRejectedValueOnce(new TypeError('offline')));
  await expect(apiGet('/api/projects')).rejects.toBeInstanceOf(ApiError);
  await expect(apiDownload('/api/projects/archive')).rejects.toBeInstanceOf(ApiError);
  expect(verify).toHaveBeenCalledTimes(2);
  await expect(apiGet('/api/auth/me')).rejects.toBeInstanceOf(ApiError);
  await expect(apiRequest('/api/projects', { signal: cancelled.signal })).rejects.toBeInstanceOf(ApiError);
  await expect(apiPost('/api/ai/generate')).rejects.toBeInstanceOf(ApiError);
  await expect(apiRequest('/api/mcp', { headers: { Authorization: 'Bearer unit' } }))
    .rejects.toBeInstanceOf(ApiError);
  expect(verify).toHaveBeenCalledTimes(2);
});
