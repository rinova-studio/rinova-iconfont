import type { AdminIconifyCatalogItem, IconSourceItem } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import {
  extractSourcePrefix,
  isReliableLibraryOfficialUrl,
  matchesLibraryName,
  partitionExternalLibraries,
  resolveReliableLibraryOfficialUrl,
} from './external-library-state';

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
  it('filters synced and unsynced groups together by library name only, never matching icon names or storage prefixes', () => {
    const sources = [
      makeSource({ id: 'src-lucide', code: 'iconify:lucide', name: 'Lucide', config: { prefix: 'lucide' } }),
      makeSource({ id: 'src-google', kind: 'local_zip', code: 'local-zip:01', name: 'Google Cloud Icons', config: {} }),
    ];
    const catalog = [
      makeCatalogItem({ prefix: 'lucide', name: 'Lucide', sourceId: 'src-lucide', enabled: true }),
      makeCatalogItem({ prefix: 'tabler', name: 'Tabler Icons', samples: ['shopping-cart', 'home'] }),
      makeCatalogItem({ prefix: 'ant-design', name: 'Ant Design Icons', samples: ['user'] }),
      makeCatalogItem({ prefix: 'disabled-set', name: 'Disabled Set', sourceId: 'src-old', enabled: false }),
    ];

    const full = partitionExternalLibraries(sources, catalog, '');
    expect(full.syncedSources.map((s) => s.id)).toEqual(['src-lucide', 'src-google']);
    expect(full.unsyncedCatalog.map((c) => c.prefix)).toEqual(['ant-design', 'tabler']);

    // Icon name only should not hit any library
    const iconOnly = partitionExternalLibraries(sources, catalog, 'shopping-cart');
    expect(iconOnly.syncedSources).toEqual([]);
    expect(iconOnly.unsyncedCatalog).toEqual([]);

    // Internal "iconify" storage prefix should not match libraries whose name/prefix doesn't include "iconify"
    const storagePrefix = partitionExternalLibraries(sources, catalog, 'iconify');
    expect(storagePrefix.syncedSources).toEqual([]);
    expect(storagePrefix.unsyncedCatalog).toEqual([]);

    // Library name search hits across groups while preserving order
    const byName = partitionExternalLibraries(sources, catalog, 'ant design');
    expect(byName.syncedSources).toEqual([]);
    expect(byName.unsyncedCatalog.map((c) => c.prefix)).toEqual(['ant-design']);

    // Deduplicates immediately once added into synced sources even if catalog list hasn't refreshed
    const afterAdd = partitionExternalLibraries(
      [
        ...sources,
        makeSource({ id: 'src-tabler', code: 'iconify:tabler', name: 'Tabler Icons', config: { prefix: 'tabler' } }),
      ],
      catalog,
      '',
    );
    expect(afterAdd.syncedSources.map((s) => s.name)).toContain('Tabler Icons');
    expect(afterAdd.unsyncedCatalog.map((c) => c.prefix)).not.toContain('tabler');
    const occurrences =
      afterAdd.syncedSources.filter((s) => extractSourcePrefix(s) === 'tabler').length +
      afterAdd.unsyncedCatalog.filter((c) => c.prefix === 'tabler').length;
    expect(occurrences).toBe(1);

    expect(matchesLibraryName({ name: 'Element Plus', prefix: 'ep' }, 'elementplus')).toBe(true);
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

    // Same-name corporate / brand / portal root websites must be rejected
    expect(isReliableLibraryOfficialUrl('https://www.google.com')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://google.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://cloud.google.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://fonts.google.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://www.apple.com')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://www.microsoft.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://ant.design/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://element-plus.org/')).toBe(false);

    // Bare GitHub org/user profiles, social accounts, license links, and unsafe protocols
    expect(isReliableLibraryOfficialUrl('https://github.com/google')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://github.com/')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://github.com/lucide-icons/lucide/blob/main/LICENSE')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://spdx.org/licenses/MIT.html')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://twitter.com/lucide_icons')).toBe(false);
    expect(isReliableLibraryOfficialUrl('https://www.figma.com/@someone')).toBe(false);
    expect(isReliableLibraryOfficialUrl('javascript:alert(1)')).toBe(false);
  });

  it('resolves official URL per active library and returns null when missing or unreliable', () => {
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
  });
});
