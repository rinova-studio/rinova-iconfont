import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectsApi } from '@src/web/api/projects';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('projectsApi batch and maintenance endpoints', () => {
  it('calls batch analyze and commit endpoints with items wrapper', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/imports/analyze')) {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({ results: [], icons: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    await projectsApi.analyzeImportBatch('p1', [{ svg: '<svg/>', fileName: 'a.svg' }]);
    const analyzeInit = fetchMock.mock.calls[0]![1];
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/projects/p1/imports/analyze');
    expect(analyzeInit?.method).toBe('POST');
    expect(JSON.parse(String(analyzeInit?.body))).toEqual({
      items: [{ svg: '<svg/>', fileName: 'a.svg' }],
    });

    await projectsApi.commitImportBatch('p1', [
      { svg: '<svg/>', slug: 'a', confirmHistoryReuse: true },
    ]);
    const commitInit = fetchMock.mock.calls[1]![1];
    expect(String(fetchMock.mock.calls[1]![0])).toBe('/api/projects/p1/imports/commit');
    expect(JSON.parse(String(commitInit?.body))).toEqual({
      items: [{ svg: '<svg/>', slug: 'a', confirmHistoryReuse: true }],
    });
  });

  it('calls single icon maintenance endpoints with expected methods and payloads', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/monochrome-preview') && init?.method === 'POST' && !init.body) {
        return jsonResponse({ previewSvg: '<svg/>', isMulticolor: true, monochromeStale: false });
      }
      if (url.endsWith('/font-config')) {
        return jsonResponse({ project: { id: 'p1' } });
      }
      return jsonResponse({ icon: { id: 'i1' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    await projectsApi.getIcon('p1', 'i1');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');

    await projectsApi.updateIcon('p1', 'i1', { displayName: '首页', expectedVersion: 2 });
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/projects/p1/icons/i1');
    expect(fetchMock.mock.calls[1]![1]?.method).toBe('PATCH');

    await projectsApi.replaceIcon('p1', 'i1', { svg: '<svg/>', expectedVersion: 2 });
    expect(fetchMock.mock.calls[2]![0]).toBe('/api/projects/p1/icons/i1/replace');

    await projectsApi.updateTransform('p1', 'i1', {
      transform: {
        scale: 110,
        offsetX: 0,
        offsetY: 0,
        rotate: 0,
        flipH: false,
        flipV: false,
      },
      expectedVersion: 2,
    });
    expect(fetchMock.mock.calls[3]![0]).toBe('/api/projects/p1/icons/i1/transform');

    await projectsApi.resetTransform('p1', 'i1', { expectedVersion: 3 });
    expect(fetchMock.mock.calls[4]![0]).toBe('/api/projects/p1/icons/i1/transform/reset');

    await projectsApi.deleteIcon('p1', 'i1', 4);
    expect(fetchMock.mock.calls[5]![0]).toBe('/api/projects/p1/icons/i1?expectedVersion=4');
    expect(fetchMock.mock.calls[5]![1]?.method).toBe('DELETE');

    await projectsApi.previewMonochrome('p1', 'i1');
    expect(fetchMock.mock.calls[6]![0]).toBe('/api/projects/p1/icons/i1/monochrome-preview');

    await projectsApi.confirmMonochrome('p1', 'i1', { expectedVersion: 2 });
    expect(fetchMock.mock.calls[7]![0]).toBe('/api/projects/p1/icons/i1/monochrome-confirm');

    await projectsApi.setIconMode('p1', 'i1', { mode: 'svg-only', expectedVersion: 2 });
    expect(fetchMock.mock.calls[8]![0]).toBe('/api/projects/p1/icons/i1/mode');

    await projectsApi.updateFontConfig('p1', {
      fontName: 'iconfont',
      baseClass: 'iconfont',
      prefix: 'icon-',
      fontDir: 'fonts/',
      fileName: 'iconfont',
      formats: ['woff2'],
    });
    expect(fetchMock.mock.calls[9]![0]).toBe('/api/projects/p1/font-config');
    expect(fetchMock.mock.calls[9]![1]?.method).toBe('PUT');
  });

  it('downloads single icon svg with variant query', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(new Blob(['<svg/>'], { type: 'image/svg+xml' }), {
          status: 200,
          headers: { 'content-disposition': 'attachment; filename="home-draft-original.svg"' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await projectsApi.downloadIconSvg('p1', 'i1', 'original');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/icons/i1/svg?variant=original');
    expect(result.filename).toBe('home-draft-original.svg');
  });

  it('calls batch endpoints with selection payloads', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(_input);
      if (url.includes('/delete-preview')) {
        return jsonResponse({ total: 0, icons: [], invalidReferences: [] });
      }
      if (url.includes('/monochrome-preview')) {
        return jsonResponse({ total: 0, convertible: 0, skipped: 0, failed: 0, items: [] });
      }
      if (url.includes('/monochrome-confirm')) {
        return jsonResponse({ total: 0, confirmed: 0, skipped: 0, failed: 0, results: [] });
      }
      if (url.includes('/batch/delete')) {
        return jsonResponse({ total: 0, deleted: 0 });
      }
      return jsonResponse({ total: 0, updated: 0, unchanged: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const idsSelection = { mode: 'ids' as const, ids: ['i1', 'i2'] };
    const complementSelection = {
      mode: 'complement' as const,
      filter: { q: '首页', groupId: 'ungrouped' },
      excludeIds: ['i3'],
    };

    await projectsApi.moveGroupBatch('p1', { selection: idsSelection, groupId: 'g1' });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/icons/batch/move-group');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({
      selection: idsSelection,
      groupId: 'g1',
    });

    await projectsApi.moveGroupBatch('p1', { selection: complementSelection, groupId: null });
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual({
      selection: complementSelection,
      groupId: null,
    });

    await projectsApi.addKeywordsBatch('p1', {
      selection: idsSelection,
      keywords: ['导航', '首页'],
    });
    expect(fetchMock.mock.calls[2]![0]).toBe('/api/projects/p1/icons/batch/add-keywords');
    expect(fetchMock.mock.calls[2]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[2]![1]?.body))).toEqual({
      selection: idsSelection,
      keywords: ['导航', '首页'],
    });

    await projectsApi.deletePreview('p1', complementSelection);
    expect(fetchMock.mock.calls[3]![0]).toBe('/api/projects/p1/icons/batch/delete-preview');
    expect(fetchMock.mock.calls[3]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[3]![1]?.body))).toEqual({
      selection: complementSelection,
    });

    await projectsApi.monochromePreview('p1', complementSelection);
    expect(fetchMock.mock.calls[4]![0]).toBe('/api/projects/p1/icons/batch/monochrome-preview');
    expect(fetchMock.mock.calls[4]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[4]![1]?.body))).toEqual({
      selection: complementSelection,
    });

    await projectsApi.monochromeConfirm('p1', idsSelection);
    expect(fetchMock.mock.calls[5]![0]).toBe('/api/projects/p1/icons/batch/monochrome-confirm');
    expect(fetchMock.mock.calls[5]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[5]![1]?.body))).toEqual({
      selection: idsSelection,
    });

    await projectsApi.deleteBatch('p1', idsSelection);
    expect(fetchMock.mock.calls[6]![0]).toBe('/api/projects/p1/icons/batch/delete');
    expect(fetchMock.mock.calls[6]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[6]![1]?.body))).toEqual({
      selection: idsSelection,
    });
  });

  it('downloads draft svg zip with POST selection and variant payload', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(new Blob(['zip'], { type: 'application/zip' }), {
          status: 200,
          headers: {
            'content-type': 'application/zip',
            'content-disposition': 'attachment; filename="demo-draft-original-svgs.zip"',
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const selection = { mode: 'complement' as const, excludeIds: ['i9'] };
    const result = await projectsApi.exportDraftSvgs('p1', selection, 'original');

    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/svg-export');
    const init = fetchMock.mock.calls[0]![1];
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({
      selection,
      variant: 'original',
    });
    expect(result.filename).toBe('demo-draft-original-svgs.zip');
    expect(result.blob.size).toBeGreaterThan(0);
  });
});

describe('projectsApi archive and delete endpoints', () => {
  it('calls archive and unarchive with POST', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return jsonResponse({ project: { id: 'p1', status: 'archived' } });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const archived = await projectsApi.archiveProject('p1');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/archive');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[0]![1]?.body).toBeUndefined();
    expect(archived.project.id).toBe('p1');

    await projectsApi.unarchiveProject('p1');
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/projects/p1/unarchive');
    expect(fetchMock.mock.calls[1]![1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[1]![1]?.body).toBeUndefined();
  });

  it('calls delete with DELETE body containing confirmName', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      projectsApi.deleteProject('p1', { confirmName: '管理后台' }),
    ).resolves.toBeUndefined();

    const [path, init] = fetchMock.mock.calls[0]!;
    expect(String(path)).toBe('/api/projects/p1');
    expect(init?.method).toBe('DELETE');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({ confirmName: '管理后台' });
  });
});

describe('projectsApi release endpoints', () => {
  it('calls release preview, publish and list endpoints', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/releases/preview')) {
        return jsonResponse({ draftRevision: 3, diff: { isFirstRelease: true } });
      }
      if (init?.method === 'POST' && url.endsWith('/releases')) {
        return jsonResponse({ release: { id: 'r1', version: 'v1' } }, 201);
      }
      if (url.endsWith('/releases')) {
        return jsonResponse({ releases: [{ id: 'r1', version: 'v1' }] });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const preview = await projectsApi.previewRelease('p1');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/releases/preview');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[0]![1]?.body).toBeUndefined();
    expect(preview).toEqual({ draftRevision: 3, diff: { isFirstRelease: true } });

    const input = {
      expectedDraftRevision: 3,
      version: 'v1',
      notes: '首次发布',
      confirmedBreaking: true,
    };
    const published = await projectsApi.publishRelease('p1', input);
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/projects/p1/releases');
    expect(fetchMock.mock.calls[1]![1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual(input);
    expect(published).toEqual({ release: { id: 'r1', version: 'v1' } });

    const list = await projectsApi.listReleases('p1');
    expect(fetchMock.mock.calls[2]![0]).toBe('/api/projects/p1/releases');
    expect(fetchMock.mock.calls[2]![1]?.method).toBe('GET');
    expect(list.releases).toHaveLength(1);
  });

  it('builds getRelease query parameters and omits empty ones', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({
        release: { id: 'r1' },
        icons: [],
        iconsTotal: 0,
        iconsPage: 1,
        iconsPageSize: 24,
        iconsTotalPages: 0,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await projectsApi.getRelease('p1', 'r1');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/releases/r1');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');

    await projectsApi.getRelease('p1', 'r1', { q: '  首页 ', page: 2, pageSize: 48 });
    const url = String(fetchMock.mock.calls[1]![0]);
    const parsed = new URL(url, 'http://localhost');
    expect(parsed.pathname).toBe('/api/projects/p1/releases/r1');
    expect(parsed.searchParams.get('q')).toBe('首页');
    expect(parsed.searchParams.get('page')).toBe('2');
    expect(parsed.searchParams.get('pageSize')).toBe('48');

    await projectsApi.getRelease('p1', 'r1', { q: '   ', page: 1, pageSize: 24 });
    expect(fetchMock.mock.calls[2]![0]).toBe('/api/projects/p1/releases/r1?page=1&pageSize=24');
  });

  it('downloads release zip and exports release svgs with POST payload', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/download')) {
        return new Response(new Blob(['zip'], { type: 'application/zip' }), {
          status: 200,
          headers: { 'content-disposition': 'attachment; filename="demo-v1.zip"' },
        });
      }
      otherCalls.push({ url, init });
      return new Response(new Blob(['svgs'], { type: 'application/zip' }), {
        status: 200,
        headers: {
          'content-disposition': 'attachment; filename="demo-v1-original-svgs.zip"',
        },
      });
    });
    const otherCalls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal('fetch', fetchMock);

    const zip = await projectsApi.downloadReleaseZip('p1', 'r1');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/projects/p1/releases/r1/download');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');
    expect(zip.filename).toBe('demo-v1.zip');
    expect(zip.blob.size).toBeGreaterThan(0);

    const selection = { mode: 'ids' as const, ids: ['ri1', 'ri2'] };
    const exported = await projectsApi.exportReleaseSvgs('p1', 'r1', selection, 'original');
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/projects/p1/releases/r1/svg-export');
    expect(fetchMock.mock.calls[1]![1]?.method).toBe('POST');
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('Content-Type')).toBe(
      'application/json',
    );
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual({
      selection,
      variant: 'original',
    });
    expect(exported.filename).toBe('demo-v1-original-svgs.zip');

    const complement = {
      mode: 'complement' as const,
      filter: { q: '首页' },
      excludeIds: ['ri3'],
    };
    await projectsApi.exportReleaseSvgs('p1', 'r1', complement);
    expect(JSON.parse(String(fetchMock.mock.calls[2]![1]?.body))).toEqual({
      selection: complement,
      variant: 'adjusted',
    });
    expect(otherCalls).toHaveLength(2);
  });
});
