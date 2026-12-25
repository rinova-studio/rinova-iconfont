import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@src/web/api/client';
import { siteBackupApi } from '@src/web/api/site-backup';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('siteBackupApi export', () => {
  it('downloads site backup via POST and reads metadata headers', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(new Blob(['tar-gz'], { type: 'application/gzip' }), {
          status: 200,
          headers: {
            'content-type': 'application/gzip',
            'content-disposition':
              'attachment; filename="rinova-site-backup-20261218T015200Z.tar.gz"',
            'x-content-sha256': 'f'.repeat(64),
            'x-backup-size': '2048',
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await siteBackupApi.exportSiteBackup();

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/admin/site-backup/export');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull();
    expect(result.filename).toBe('rinova-site-backup-20261218T015200Z.tar.gz');
    expect(result.sha256).toBe('f'.repeat(64));
    expect(result.size).toBe(2048);
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('falls back to generated .tar.gz filename when content-disposition is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Blob(['tar-gz'], { type: 'application/gzip' }), { status: 200 }),
      ),
    );

    const result = await siteBackupApi.exportSiteBackup();
    expect(result.filename).toMatch(/^rinova-site-backup-\d{8}T\d{6}Z\.tar\.gz$/);
    expect(result.sha256).toBeNull();
    expect(result.size).toBeGreaterThan(0);
  });
});

describe('siteBackupApi analyze and restore', () => {
  it('analyzes site backup with multipart backup field', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ backupMeta: { schemaVersion: 1 }, counts: {}, projects: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['tar-gz'], 'site.tar.gz', { type: 'application/gzip' });
    const result = await siteBackupApi.analyzeSiteBackup(file);

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/admin/site-backup/analyze');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull();
    expect(init?.body).toBeInstanceOf(FormData);
    const form = init?.body as FormData;
    expect((form.get('backup') as File).name).toBe('site.tar.gz');
    expect(form.get('mode')).toBeNull();
    expect(result.backupMeta).toMatchObject({ schemaVersion: 1 });
  });

  it('restores site backup with multipart backup field', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ restored: true, projectCount: 2 }, 200),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['tar-gz'], 'site.tar.gz', { type: 'application/gzip' });
    const result = await siteBackupApi.restoreSiteBackup(file);

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/admin/site-backup/restore');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull();
    const form = init?.body as FormData;
    expect((form.get('backup') as File).name).toBe('site.tar.gz');
    expect(result).toMatchObject({ restored: true, projectCount: 2 });
  });

  it('keeps unified ApiError parsing with code and details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: 'BACKUP_CORRUPTED',
              message: '备份数据库完整性校验失败',
              details: { issues: ['bad page'] },
            },
          },
          400,
        ),
      ),
    );

    const error = await siteBackupApi
      .analyzeSiteBackup(new File(['broken'], 'broken.tar.gz'))
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'BACKUP_CORRUPTED',
      message: '备份数据库完整性校验失败',
      details: { issues: ['bad page'] },
    });
  });
});

describe('siteBackupApi site auto backups', () => {
  it('lists site auto backups with kind=site', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ autoBackups: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await siteBackupApi.listSiteAutoBackups();

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/admin/auto-backups?kind=site');
    expect(init?.method).toBe('GET');
  });

  it('restores a site auto backup with POST and encoded id', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ restored: true, restoredFromAutoBackupId: 'ab/1' }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await siteBackupApi.restoreSiteAutoBackup('ab/1');

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/admin/auto-backups/ab%2F1/restore');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBeUndefined();
    expect(result.restored).toBe(true);
  });
});
