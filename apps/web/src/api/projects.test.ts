import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectsApi } from './projects';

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
});
