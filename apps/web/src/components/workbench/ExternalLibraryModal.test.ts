import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const modalSource = readFileSync(
  new URL('./ExternalLibraryModal.vue', import.meta.url),
  'utf8',
);

describe('ExternalLibraryModal M6-05 contract', () => {
  it('renders icons with preserve-color so multicolor shades and transparent backgrounds stay intact', () => {
    expect(modalSource).toContain('<SvgGlyph :svg="item.svg" :size="28" preserve-color />');
  });

  it('removes in-modal custom library / new online library buttons and never preloads catalog samples', () => {
    expect(modalSource).not.toContain('新增在线图库');
    expect(modalSource).not.toContain('自定义图库');
    expect(modalSource).not.toContain('openCustomLibrary');
    expect(modalSource).not.toContain('IconifyCatalog.vue');
    expect(modalSource).not.toContain('<IconifyCatalog');
    expect(modalSource).not.toContain('CatalogSamples');
    expect(modalSource).not.toContain('previewIconify');
    expect(modalSource).not.toContain('compareIconify');
  });

  it('places synced group above unsynced group under one shared search box and exposes title official link', () => {
    const searchIdx = modalSource.indexOf('data-testid="ext-library-search"');
    const syncedIdx = modalSource.indexOf('data-testid="ext-synced-group"');
    const unsyncedIdx = modalSource.indexOf('data-testid="ext-unsynced-group"');
    expect(searchIdx).toBeGreaterThan(-1);
    expect(syncedIdx).toBeGreaterThan(searchIdx);
    expect(unsyncedIdx).toBeGreaterThan(syncedIdx);
    expect(modalSource).toContain('data-testid="ext-source-official-link"');
    expect(modalSource).toContain('target="_blank"');
    expect(modalSource).toContain('rel="noopener noreferrer"');
  });

  it('orders footer controls as group select -> 新建 -> 取消 -> 加入当前项目 and locks outer scrollbars', () => {
    const selectIdx = modalSource.indexOf('aria-label="目标分组"');
    const newGroupIdx = modalSource.indexOf('data-testid="ext-new-group-btn"');
    const cancelIdx = modalSource.indexOf("@click=\"emit('close')\">取消");
    const commitIdx = modalSource.indexOf('data-testid="ext-commit-btn"');
    expect(selectIdx).toBeGreaterThan(-1);
    expect(newGroupIdx).toBeGreaterThan(selectIdx);
    expect(cancelIdx).toBeGreaterThan(newGroupIdx);
    expect(commitIdx).toBeGreaterThan(cancelIdx);

    expect(modalSource).toContain('body-scroll="none"');
    expect(modalSource).toContain('--ext-pane-pad: 16px;');
    expect(modalSource).toContain('padding: 10px var(--ext-pane-pad);');
    expect(modalSource).toContain('padding: 12px var(--ext-pane-pad) 16px;');
  });
});
