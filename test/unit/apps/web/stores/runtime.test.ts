import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRuntimeStore } from '@src/web/stores/runtime';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const EMPTY_SCOPE = {
  useTeamDefault: true,
  sourceIds: [],
  teamDefaultSourceIds: [],
  effectiveSourceIds: [],
};

beforeEach(() => {
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runtime store offline status', () => {
  it('loads offlineMode from GET /api/sources', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ sources: [], scope: EMPTY_SCOPE, offlineMode: true }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const store = useRuntimeStore();
    expect(store.offlineMode).toBe(false);
    expect(store.offlineLoaded).toBe(false);

    await store.refreshOfflineStatus();

    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/sources');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');
    expect(store.offlineMode).toBe(true);
    expect(store.offlineLoaded).toBe(true);
  });

  it('sets offlineMode false when backend returns false or omits the field', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ sources: [], scope: EMPTY_SCOPE }));
    vi.stubGlobal('fetch', fetchMock);

    const store = useRuntimeStore();
    store.setOffline(true);
    await store.refreshOfflineStatus();

    expect(store.offlineMode).toBe(false);
    expect(store.offlineLoaded).toBe(true);
  });

  it('keeps the previous offline status when loading fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const store = useRuntimeStore();
    store.setOffline(true);
    await expect(store.refreshOfflineStatus()).resolves.toBeUndefined();
    expect(store.offlineMode).toBe(true);
  });

  it('keeps the previous offline status on server errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ error: { code: 'SITE_RESTORING', message: '站点正在恢复备份' } }, 503),
      ),
    );

    const store = useRuntimeStore();
    store.setOffline(true);
    await store.refreshOfflineStatus();
    expect(store.offlineMode).toBe(true);
  });
});

describe('runtime store maintenance status', () => {
  it('toggles maintenance and resets all runtime flags', () => {
    const store = useRuntimeStore();
    expect(store.maintenance).toBe(false);
    store.setMaintenance(true);
    expect(store.maintenance).toBe(true);
    store.setMaintenance(false);
    expect(store.maintenance).toBe(false);

    store.setOffline(true);
    store.setMaintenance(true);
    store.reset();
    expect(store.offlineMode).toBe(false);
    expect(store.offlineLoaded).toBe(false);
    expect(store.maintenance).toBe(false);
  });
});
