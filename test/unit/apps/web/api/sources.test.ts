import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@src/web/api/client';
import { sourcesApi } from '@src/web/api/sources';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sourcesApi member endpoints', () => {
  it('loads enabled sources, updates personal scope and searches', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({}),
    );
    vi.stubGlobal('fetch', fetchMock);

    await sourcesApi.listMine();
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/sources');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');

    await sourcesApi.getMyScope();
    expect(String(fetchMock.mock.calls[1]![0])).toBe('/api/sources/my-scope');

    await sourcesApi.updateMyScope({ useTeamDefault: false, sourceIds: ['s1'] });
    const putInit = fetchMock.mock.calls[2]![1];
    expect(String(fetchMock.mock.calls[2]![0])).toBe('/api/sources/my-scope');
    expect(putInit?.method).toBe('PUT');
    expect(putInit?.body).toBe(JSON.stringify({ useTeamDefault: false, sourceIds: ['s1'] }));

    await sourcesApi.search({ query: 'search', sourceIds: ['s1'], limit: 24, start: 0 });
    const searchInit = fetchMock.mock.calls[3]![1];
    expect(String(fetchMock.mock.calls[3]![0])).toBe('/api/sources/search');
    expect(searchInit?.method).toBe('POST');
    expect(JSON.parse(String(searchInit?.body))).toEqual({
      query: 'search',
      sourceIds: ['s1'],
      limit: 24,
      start: 0,
    });

    await sourcesApi.fetchIcons({ sourceId: 's1', iconKeys: ['home'] });
    const fetchInit = fetchMock.mock.calls[4]![1];
    expect(String(fetchMock.mock.calls[4]![0])).toBe('/api/sources/fetch-icons');
    expect(JSON.parse(String(fetchInit?.body))).toEqual({
      sourceId: 's1',
      iconKeys: ['home'],
    });
  });
});

describe('sourcesApi admin endpoints', () => {
  it('calls admin list, catalog, enable, patch and custom-url endpoints', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({}),
    );
    vi.stubGlobal('fetch', fetchMock);

    await sourcesApi.adminList();
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/admin/sources');

    await sourcesApi.adminCatalog('  lu cide ');
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      `/api/admin/sources/iconify/catalog?q=${encodeURIComponent('lu cide')}`,
    );

    await sourcesApi.adminCatalog('');
    expect(String(fetchMock.mock.calls[2]![0])).toBe('/api/admin/sources/iconify/catalog');

    await sourcesApi.adminEnableIconify('mdi:light');
    expect(String(fetchMock.mock.calls[3]![0])).toBe(
      '/api/admin/sources/iconify/mdi%3Alight/enable',
    );
    expect(fetchMock.mock.calls[3]![1]?.method).toBe('POST');

    await sourcesApi.adminUpdateSource('src 1', { enabled: false });
    const patchInit = fetchMock.mock.calls[4]![1];
    expect(String(fetchMock.mock.calls[4]![0])).toBe('/api/admin/sources/src%201');
    expect(patchInit?.method).toBe('PATCH');
    expect(JSON.parse(String(patchInit?.body))).toEqual({ enabled: false });

    await sourcesApi.adminAddCustomUrl({ baseUrl: 'https://icons.example.com' });
    const urlInit = fetchMock.mock.calls[5]![1];
    expect(String(fetchMock.mock.calls[5]![0])).toBe('/api/admin/sources/custom-url');
    expect(urlInit?.method).toBe('POST');
    expect(JSON.parse(String(urlInit?.body))).toEqual({
      baseUrl: 'https://icons.example.com',
    });
  });

  it('uploads local JSON and ZIP using multipart field file without JSON content-type', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ source: { id: 's1' } }, 201),
    );
    vi.stubGlobal('fetch', fetchMock);

    const jsonFile = new File(['{"name":"demo"}'], 'demo.json', { type: 'application/json' });
    await sourcesApi.adminUploadLocalJson(jsonFile);
    const jsonInit = fetchMock.mock.calls[0]![1];
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/admin/sources/local-json');
    expect(jsonInit?.method).toBe('POST');
    expect(jsonInit?.credentials).toBe('same-origin');
    expect(new Headers(jsonInit?.headers).get('Content-Type')).toBeNull();
    expect(jsonInit?.body).toBeInstanceOf(FormData);
    const jsonForm = jsonInit?.body as FormData;
    expect((jsonForm.get('file') as File).name).toBe('demo.json');

    const zipFile = new File(['zip'], 'demo.zip', { type: 'application/zip' });
    await sourcesApi.adminUploadLocalZip(zipFile);
    const zipInit = fetchMock.mock.calls[1]![1];
    expect(String(fetchMock.mock.calls[1]![0])).toBe('/api/admin/sources/local-zip');
    expect(zipInit?.method).toBe('POST');
    expect(zipInit?.body).toBeInstanceOf(FormData);
    expect(((zipInit?.body as FormData).get('file') as File).name).toBe('demo.zip');
  });

  it('calls admin sync, sync-status and schedule endpoints', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({}),
    );
    vi.stubGlobal('fetch', fetchMock);

    await sourcesApi.adminSyncSource('src 1');
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/admin/sources/src%201/sync');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');

    await sourcesApi.adminGetSyncStatus('src 1');
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      '/api/admin/sources/src%201/sync-status',
    );
    expect(fetchMock.mock.calls[1]![1]?.method).toBe('GET');

    await sourcesApi.adminUpdateSchedule('src 1', { enabled: true, frequency: 'weekly' });
    const scheduleInit = fetchMock.mock.calls[2]![1];
    expect(String(fetchMock.mock.calls[2]![0])).toBe(
      '/api/admin/sources/src%201/schedule',
    );
    expect(scheduleInit?.method).toBe('PUT');
    expect(JSON.parse(String(scheduleInit?.body))).toEqual({
      enabled: true,
      frequency: 'weekly',
    });
  });

  it('keeps unified ApiError parsing with validation details for uploads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: 'SOURCE_ARCHIVE_INVALID',
              message: 'ZIP 清单缺失引用文件',
              details: { missingFiles: ['icons/a.svg'] },
            },
          },
          400,
        ),
      ),
    );

    const error = await sourcesApi
      .adminUploadLocalZip(new File(['zip'], 'broken.zip'))
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'SOURCE_ARCHIVE_INVALID',
      message: 'ZIP 清单缺失引用文件',
      details: { missingFiles: ['icons/a.svg'] },
    });
  });
});
