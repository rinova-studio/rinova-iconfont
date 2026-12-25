import type { AdminIconifyCatalogItem, IconSourceItem } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import {
  buildPreviewSourceIcon,
  extractSourcePrefix,
  isReliableLibraryOfficialUrl,
  isSyncedLibrarySource,
  matchesLibraryName,
  partitionExternalLibraries,
  resolveReliableLibraryOfficialUrl,
  resolveReliableUnsyncedOfficialUrl,
  selectionKeyForIcon,
} from '@src/web/components/workbench/external-library-state';

function makeSource(overrides: Partial<IconSourceItem> = {}): IconSourceItem {
  return {
    id: 'src-lucide',
    kind: 'iconify',
    code: 'iconify:lucide',
    name: 'Lucide',
    author: 'Lucide Contributors',
    license: 'ISC',
    licenseUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
    homepageUrl: 'https://github.com/lucide-icons/lucide',
    enabled: true,
    isDefaultScope: true,
    config: { prefix: 'lucide' },
    localSynced: true,
    activeSnapshotVer: 1,
    iconCount: 1500,
    syncScheduleEnabled: false,
    syncCronExpr: null,
    nextSyncAt: null,
    lastSyncStatus: 'success',
    lastSyncAt: 1,
    lastSyncError: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeCatalogItem(
  overrides: Partial<AdminIconifyCatalogItem> = {},
): AdminIconifyCatalogItem {
  return {
    prefix: 'tabler',
    name: 'Tabler Icons',
    total: 5200,
    authorName: 'Paweł Kuna',
    authorUrl: 'https://github.com/tabler/tabler-icons',
    licenseTitle: 'MIT',
    licenseSpdx: 'MIT',
    licenseUrl: 'https://github.com/tabler/tabler-icons/blob/master/LICENSE',
    category: 'General',
    tags: ['stroke'],
    samples: ['home', 'shopping-cart', 'advanced-agent-modeling'],
    height: 24,
    palette: false,
    sourceId: null,
    enabled: false,
    localSynced: false,
    activeSnapshotVer: 0,
    missingFields: [],
    canEnable: true,
    ...overrides,
  };
}

describe('external-library-state', () => {
  it('places only locally synced or local/custom sources in synced group and puts unsynced online Iconify libraries below', () => {
    const sources = [
      makeSource({ id: 'src-lucide', code: 'iconify:lucide', name: 'Lucide', localSynced: true, activeSnapshotVer: 1 }),
      makeSource({
        id: 'src-ep-online',
        code: 'iconify:ep',
        name: 'Element Plus',
        config: { prefix: 'ep' },
        localSynced: false,
        activeSnapshotVer: 0,
      }),
      makeSource({ id: 'src-google', kind: 'local_zip', code: 'local-zip:01', name: 'Google Cloud Icons', config: {} }),
    ];
    const catalog = [
      makeCatalogItem({ prefix: 'lucide', name: 'Lucide', sourceId: 'src-lucide', enabled: true, localSynced: true, activeSnapshotVer: 1 }),
      makeCatalogItem({ prefix: 'ep', name: 'Element Plus', sourceId: 'src-ep-online', enabled: true, localSynced: false, activeSnapshotVer: 0 }),
      makeCatalogItem({ prefix: 'tabler', name: 'Tabler Icons', samples: ['shopping-cart', 'home'] }),
      makeCatalogItem({ prefix: 'ant-design', name: 'Ant Design Icons', samples: ['user'] }),
      makeCatalogItem({ prefix: 'disabled-set', name: 'Disabled Set', sourceId: 'src-old', enabled: false }),
    ];

    expect(isSyncedLibrarySource(sources[0]!)).toBe(true);
    expect(isSyncedLibrarySource(sources[1]!)).toBe(false);
    expect(isSyncedLibrarySource(sources[2]!)).toBe(true);

    const full = partitionExternalLibraries(sources, catalog, '');
    expect(full.syncedSources.map((s) => s.id)).toEqual(['src-lucide', 'src-google']);
    expect(full.unsyncedLibraries.map((c) => c.prefix)).toEqual(['ep', 'ant-design', 'tabler']);

    // Icon name only should not hit any library
    const iconOnly = partitionExternalLibraries(sources, catalog, 'shopping-cart');
    expect(iconOnly.syncedSources).toEqual([]);
    expect(iconOnly.unsyncedLibraries).toEqual([]);

    // Internal "iconify" storage prefix should not match libraries whose name/prefix doesn't include "iconify"
    const storagePrefix = partitionExternalLibraries(sources, catalog, 'iconify');
    expect(storagePrefix.syncedSources).toEqual([]);
    expect(storagePrefix.unsyncedLibraries).toEqual([]);

    // Library name search hits across groups while preserving order
    const byName = partitionExternalLibraries(sources, catalog, 'ant design');
    expect(byName.syncedSources).toEqual([]);
    expect(byName.unsyncedLibraries.map((c) => c.prefix)).toEqual(['ant-design']);

    // Once synced to local, moves from unsynced to synced with exactly 1 occurrence across both groups
    const afterSync = partitionExternalLibraries(
      [
        ...sources,
        makeSource({
          id: 'src-tabler',
          code: 'iconify:tabler',
          name: 'Tabler Icons',
          config: { prefix: 'tabler' },
          localSynced: true,
          activeSnapshotVer: 1,
        }),
      ],
      catalog,
      '',
    );
    expect(afterSync.syncedSources.map((s) => s.name)).toContain('Tabler Icons');
    expect(afterSync.unsyncedLibraries.map((c) => c.prefix)).not.toContain('tabler');
    const occurrences =
      afterSync.syncedSources.filter((s) => extractSourcePrefix(s) === 'tabler').length +
      afterSync.unsyncedLibraries.filter((c) => c.prefix === 'tabler').length;
    expect(occurrences).toBe(1);

    expect(matchesLibraryName({ name: 'Element Plus', prefix: 'ep' }, 'elementplus')).toBe(true);
  });

  it('produces unique cross-library selection keys for same-name icons and preserves keys across unsynced-to-synced upgrade', () => {
    const lucideHome = buildPreviewSourceIcon(
      {
        prefix: 'lucide',
        name: 'Lucide',
        total: 1500,
        authorName: 'Lucide',
        authorUrl: 'https://github.com/lucide-icons/lucide',
        homepageUrl: 'https://github.com/lucide-icons/lucide',
        license: 'ISC',
        licenseUrl: null,
        sourceId: null,
        canEnable: true,
      },
      { name: 'home', svg: '<svg viewBox="0 0 24 24"><path d="M3 10l9-7 9 7v11H3z"/></svg>' },
    );
    const tablerHome = buildPreviewSourceIcon(
      {
        prefix: 'tabler',
        name: 'Tabler Icons',
        total: 5200,
        authorName: 'Tabler',
        authorUrl: 'https://github.com/tabler/tabler-icons',
        homepageUrl: 'https://github.com/tabler/tabler-icons',
        license: 'MIT',
        licenseUrl: null,
        sourceId: null,
        canEnable: true,
      },
      { name: 'home', svg: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>' },
    );
    const syncedLucideHome = { ...lucideHome, sourceId: '01JSYNCEDID', local: true };

    expect(selectionKeyForIcon(lucideHome)).not.toBe(selectionKeyForIcon(tablerHome));
    expect(selectionKeyForIcon(lucideHome)).toBe('iconify:lucide::home');
    expect(selectionKeyForIcon(tablerHome)).toBe('iconify:tabler::home');
    expect(selectionKeyForIcon(syncedLucideHome)).toBe(selectionKeyForIcon(lucideHome));
  });

  it('accepts reliable icon library official pages and rejects brand roots, bare org profiles, social links, and license URLs', () => {
    expect(isReliableLibraryOfficialUrl('https://github.com/lucide-icons/lucide')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://github.com/google/material-design-icons')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://lucide.dev')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://fonts.google.com/icons')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://cloud.google.com/icons')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://icons.getbootstrap.com/')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://ant.design/components/icon')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://www.figma.com/community/file/1166831539721848736')).toBe(true);
    expect(isReliableLibraryOfficialUrl('https://www.npmjs.com/package/lucide-static')).toBe(true);

    expect(isReliableLibraryOfficialUrl('https://www.google.com')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://google.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://cloud.google.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://fonts.google.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://www.apple.com')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://www.microsoft.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://ant.design/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://element-plus.org/')).toBe(false);

    expect(isReliableLibraryOfficialUrl('https://github.com/google')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://github.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://github.com/lucide-icons/lucide/blob/main/LICENSE')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://spdx.org/licenses/MIT.html')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://twitter.com/lucide_icons')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://www.figma.com/@someone')).toBe(false);
    expect(isReliableLibraryOfficialUrl('javascript:alert(1)')).toBe(false);
  });

  it('resolves official URL for both synced sources and unsynced preview libraries, returning null when missing or unreliable', () => {
    const lucide = makeSource({
      homepageUrl: 'https://github.com/lucide-icons/lucide',
    });
    const googleBrandOnly = makeSource({
      id: 'src-google-bad',
      kind: 'local_zip',
      code: 'local-zip:google',
      name: 'Google',
      homepageUrl: 'https://www.google.com',
      config: {},
    });
    const noUrlLocal = makeSource({
      id: 'src-local-empty',
      kind: 'local_json',
      code: 'local-json:custom',
      name: 'Internal Pack',
      homepageUrl: null,
      config: {},
    });
    const iconifyFromCatalog = makeSource({
      id: 'src-mdi',
      kind: 'iconify',
      code: 'iconify:mdi',
      name: 'Material Design Icons',
      homepageUrl: null,
      config: { prefix: 'mdi' },
    });
    const catalogMap = new Map([
      ['mdi', { authorUrl: 'https://github.com/Templarian/MaterialDesign' }],
    ]);

    expect(resolveReliableLibraryOfficialUrl(lucide, catalogMap)).toBe(
      'https://github.com/lucide-icons/lucide',
    );
    expect(resolveReliableLibraryOfficialUrl(googleBrandOnly, catalogMap)).toBeNull();
    expect(resolveReliableLibraryOfficialUrl(noUrlLocal, catalogMap)).toBeNull();
    expect(resolveReliableLibraryOfficialUrl(iconifyFromCatalog, catalogMap)).toBe(
      'https://github.com/Templarian/MaterialDesign',
    );
    expect(resolveReliableLibraryOfficialUrl(null, catalogMap)).toBeNull();

    expect(
      resolveReliableUnsyncedOfficialUrl({
        homepageUrl: 'https://github.com/tabler/tabler-icons',
        authorUrl: null,
      }),
    ).toBe('https://github.com/tabler/tabler-icons');
    expect(
      resolveReliableUnsyncedOfficialUrl({
        homepageUrl: 'https://www.google.com',
        authorUrl: 'https://github.com/google',
      }),
    ).toBeNull();
  });
});
