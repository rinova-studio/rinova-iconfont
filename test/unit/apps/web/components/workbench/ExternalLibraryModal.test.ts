import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const modalSource = readFileSync(
  new URL('../../../../../../apps/web/src/components/workbench/ExternalLibraryModal.vue', import.meta.url),
  'utf8',
);

describe('ExternalLibraryModal M6-05 contract', () => {
  it('clears the local page error after a successful retry so StreamEnd can resume', () => {
    const local = modalSource.split('async function loadMoreIcons(')[1]!.split('} catch')[0]!;
    expect(local).toMatch(/icons\.value\.push\(\.\.\.fresh\);\s*searchError\.value = '';/);
    expect(modalSource).toContain('v-else-if="hasMoreIcons && !searchError"');
    expect(modalSource).toContain('@reach="loadMoreIcons(searchToken)"');
  });

  it('renders icons with preserve-color so multicolor shades and transparent backgrounds stay intact', () => {
    expect(modalSource).toContain('<SvgGlyph :svg="item.svg" :size="28" preserve-color />');
  });

  it('removes in-modal custom/new-library buttons and never preloads catalog samples or calls enableIconify', () => {
    expect(modalSource).not.toContain('新增在线图库');
    expect(modalSource).not.toContain('自定义图库');
    expect(modalSource).not.toContain('openCustomLibrary');
    expect(modalSource).not.toContain('IconifyCatalog.vue');
    expect(modalSource).not.toContain('<IconifyCatalog');
    expect(modalSource).not.toContain('CatalogSamples');
    expect(modalSource).not.toContain('compareIconify');
    expect(modalSource).not.toContain('enableIconify');
    expect(modalSource).not.toContain("mode: 'samples'");
  });

  it('supports clicking unsynced name for on-demand browse preview and syncing directly via 「同步至本地」', () => {
    expect(modalSource).toContain('data-testid="ext-unsynced-preview-btn"');
    expect(modalSource).toContain('data-testid="ext-sync-library-btn"');
    expect(modalSource).toContain("'同步至本地'");
    expect(modalSource).toContain('sourcesApi.syncIconify(entry.prefix)');
    expect(modalSource).toContain("mode: 'browse'");
  });

  it('preserves multi-select and picked icons when switching between libraries', () => {
    const selectSourceFn = /function selectSource\([\s\S]*?\n\}/.exec(modalSource)?.[0] ?? '';
    const selectUnsyncedFn = /function selectUnsyncedLibrary\([\s\S]*?\n\}/.exec(modalSource)?.[0] ?? '';
    expect(selectSourceFn).toContain('startIconSearch(true)');
    expect(selectSourceFn).not.toContain('clearSelection()');
    expect(selectSourceFn).not.toContain('multiSelect.value = false');
    expect(selectUnsyncedFn).toContain('startIconSearch(true)');
    expect(selectUnsyncedFn).not.toContain('clearSelection()');
    expect(selectUnsyncedFn).not.toContain('multiSelect.value = false');
    expect(modalSource).toContain('selectionKeyForIcon(item)');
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
