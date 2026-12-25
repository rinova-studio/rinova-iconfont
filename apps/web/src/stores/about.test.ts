import { PLATFORM_RELEASES } from '@rinova/shared';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAboutStore } from './about';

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

describe('useAboutStore', () => {
  it('fetches unread status on user bind and resets cleanly when switching users or logging out', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/api/about/status');
      return jsonResponse({
        appName: 'Rinova Iconfont',
        currentVersion: '1.1.0',
        releasedAt: '2026-12-23',
        hasUnreadUpdate: true,
        lastReadVersion: null,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const about = useAboutStore();
    about.bindUser('user-a');
    await vi.waitFor(() => {
      expect(about.hasUnreadUpdate).toBe(true);
    });
    expect(about.currentVersion).toBe('1.1.0');
    expect(about.releasedAt).toBe('2026-12-23');

    // Logging out clears badge & cached info
    about.bindUser(null);
    expect(about.hasUnreadUpdate).toBe(false);
    expect(about.info).toBeNull();
  });

  it('preserves unread badge when loading release notes fails, and clears badge only after marking current version read', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          appName: 'Rinova Iconfont',
          currentVersion: '1.1.0',
          releasedAt: '2026-12-23',
          hasUnreadUpdate: true,
          lastReadVersion: null,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'INTERNAL_ERROR', message: '服务暂不可用' } }, 500),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          appName: 'Rinova Iconfont',
          currentVersion: '1.1.0',
          releasedAt: '2026-12-23',
          hasUnreadUpdate: true,
          lastReadVersion: null,
          releases: [...PLATFORM_RELEASES],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          readVersion: '1.1.0',
          hasUnreadUpdate: false,
          lastReadVersion: '1.1.0',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const about = useAboutStore();
    about.bindUser('user-a');
    await vi.waitFor(() => {
      expect(about.hasUnreadUpdate).toBe(true);
    });

    // Failing to load changelog MUST retain the unread dot
    const failed = await about.loadAbout();
    expect(failed).toBeNull();
    expect(about.error).toContain('服务暂不可用');
    expect(about.hasUnreadUpdate).toBe(true);

    // Retry succeeds and marking current version read clears badge
    const loaded = await about.loadAbout();
    expect(loaded?.releases.length).toBe(PLATFORM_RELEASES.length);
    expect(about.error).toBe('');
    expect(about.hasUnreadUpdate).toBe(true);

    const marked = await about.markVersionRead('1.1.0');
    expect(marked).toBe(true);
    expect(about.hasUnreadUpdate).toBe(false);
    expect(about.lastReadVersion).toBe('1.1.0');
  });

  it('prevents a slow status response from overwriting a newer markRead state', async () => {
    let resolveStatus!: (res: Response) => void;
    const slowStatus = new Promise<Response>((resolve) => {
      resolveStatus = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/about/status') {
        return slowStatus;
      }
      if (url === '/api/about') {
        return jsonResponse({
          appName: 'Rinova Iconfont',
          currentVersion: '1.1.0',
          releasedAt: '2026-12-23',
          hasUnreadUpdate: true,
          lastReadVersion: null,
          releases: [...PLATFORM_RELEASES],
        });
      }
      return jsonResponse({
        readVersion: '1.1.0',
        hasUnreadUpdate: false,
        lastReadVersion: '1.1.0',
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const about = useAboutStore();
    about.bindUser('user-a');
    await about.loadAbout();
    await about.markVersionRead('1.1.0');
    expect(about.hasUnreadUpdate).toBe(false);

    // Stale status response arrives late -> MUST NOT flip badge back to true
    resolveStatus(
      jsonResponse({
        appName: 'Rinova Iconfont',
        currentVersion: '1.1.0',
        releasedAt: '2026-12-23',
        hasUnreadUpdate: true,
        lastReadVersion: null,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(about.hasUnreadUpdate).toBe(false);
  });
});
