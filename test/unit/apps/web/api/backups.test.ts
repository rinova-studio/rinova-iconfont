import { afterEach, describe, expect, it, vi } from 'vitest';
import { backupsApi } from '@src/web/api/backups';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function zipResponse(filename: string): Response {
  return new Response(new Blob(['zip'], { type: 'application/zip' }), {
    status: 200,
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${filename}"`,
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('backupsApi project backup endpoints', () => {
  it('exports project backup via POST download and returns filename', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      zipResponse('demo-backup.rinova-project.zip'),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await backupsApi.exportProjectBackup('p1');

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/projects/p1/backup/export');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull();
    expect(result.filename).toBe('demo-backup.rinova-project.zip');
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('analyzes project backup with multipart backup field', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ project: { name: '演示' }, conflicts: { sameName: [], sameSlug: [] } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['zip'], 'demo.rinova-project.zip', { type: 'application/zip' });
    await backupsApi.analyzeProjectBackup(file);

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/projects/backup/analyze');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull();
    expect(init?.body).toBeInstanceOf(FormData);
    const form = init?.body as FormData;
    expect((form.get('backup') as File).name).toBe('demo.rinova-project.zip');
    expect(form.get('mode')).toBeNull();
  });

  it('imports backup as new project with optional name and creatorId', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ mode: 'new', project: { id: 'p2' } }, 201),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['zip'], 'demo.rinova-project.zip', { type: 'application/zip' });
    await backupsApi.importProjectBackup(file, {
      mode: 'new',
      name: '改名的项目',
      creatorId: 'u2',
    });

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/projects/backup/import');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Content-Type')).toBeNull();
    const form = init?.body as FormData;
    expect((form.get('backup') as File).name).toBe('demo.rinova-project.zip');
    expect(form.get('mode')).toBe('new');
    expect(form.get('name')).toBe('改名的项目');
    expect(form.get('creatorId')).toBe('u2');
    expect(form.get('projectId')).toBeNull();
  });

  it('imports backup as new project without optional fields', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ mode: 'new', project: { id: 'p2' } }, 201),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['zip'], 'demo.rinova-project.zip');
    await backupsApi.importProjectBackup(file, { mode: 'new' });

    const form = fetchMock.mock.calls[0]![1]?.body as FormData;
    expect(form.get('backup')).toBeInstanceOf(File);
    expect(form.get('mode')).toBe('new');
    expect(form.get('name')).toBeNull();
    expect(form.get('creatorId')).toBeNull();
  });

  it('imports backup overwriting existing project with baseline fields', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ mode: 'overwrite', project: { id: 'p1' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['zip'], 'demo.rinova-project.zip');
    await backupsApi.importProjectBackup(file, {
      mode: 'overwrite',
      projectId: 'p1',
      expectedDraftRevision: 5,
      expectedReleaseCount: 2,
    });

    const form = fetchMock.mock.calls[0]![1]?.body as FormData;
    expect(form.get('mode')).toBe('overwrite');
    expect(form.get('projectId')).toBe('p1');
    expect(form.get('expectedDraftRevision')).toBe('5');
    expect(form.get('expectedReleaseCount')).toBe('2');
    expect(form.get('name')).toBeNull();
    expect(form.get('creatorId')).toBeNull();
  });
});

describe('backupsApi auto backup endpoints', () => {
  it('lists auto backups with optional query parameters', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ autoBackups: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await backupsApi.listAutoBackups();
    await backupsApi.listAutoBackups({ kind: 'project' });
    await backupsApi.listAutoBackups({ kind: 'project', projectId: 'p1' });
    await backupsApi.listAutoBackups({ kind: 'project', projectId: '' });

    expect(fetchMock.mock.calls[0]![0]).toBe('/api/admin/auto-backups');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/admin/auto-backups?kind=project');
    expect(fetchMock.mock.calls[2]![0]).toBe('/api/admin/auto-backups?kind=project&projectId=p1');
    expect(fetchMock.mock.calls[3]![0]).toBe('/api/admin/auto-backups?kind=project');
  });

  it('restores auto backup with POST and encoded id', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ mode: 'overwrite', project: { id: 'p1' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await backupsApi.restoreAutoBackup('ab/1');

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/admin/auto-backups/ab%2F1/restore');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBeUndefined();
    expect(result.mode).toBe('overwrite');
  });
});
