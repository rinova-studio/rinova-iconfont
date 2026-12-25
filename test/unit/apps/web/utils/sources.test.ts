import { prepareExternal } from '@src/web/components/workbench/external-import';
import { importBatchCommitSchema, sourceSearchSchema } from '@rinova/shared';
import type {
  IconSourceItem,
  ImportBatchCommitResultItem,
  SourceIconItem,
  SourceSearchStatus,
} from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@src/web/api/client';
import {
  buildScopeUpdateInput,
  buildSourceFilters,
  buildSourceMeta,
  chunkArray,
  defaultDisplayNameForIcon,
  describeCommitResult,
  describeSourceErrorDetails,
  describeSourceSync,
  filterIconsBySource,
  groupIconsBySource,
  hasDisabledScopedSources,
  iconResultKey,
  isSourceLocal,
  lastSyncStatusLabel,
  mapSourceError,
  mergeSourceIcons,
  normalizeSelectedSourceIds,
  parseImportValidationIssues,
  parsePrivacyAck,
  pendingExternalSources,
  readPrivacyAck,
  recordPrivacyAck,
  replaceSourceIconResults,
  scopeModeLabel,
  skipReasonLabel,
  sourceFieldLabel,
  sourceKindLabel,
  sourceKindShortLabel,
  splitSourcesByPrivacy,
  statusesHaveMore,
  suggestKeywordsForIcon,
  suggestSlugFromIconKey,
  summarizeCommitResults,
  toggleSourceSelection,
  writePrivacyAck,
  type StorageLike,
} from '@src/web/utils/sources';

function source(overrides: Partial<IconSourceItem> & { id: string }): IconSourceItem {
  return {
    kind: 'iconify',
    code: `iconify:${overrides.id}`,
    name: overrides.id,
    author: 'Author',
    license: 'MIT',
    licenseUrl: null,
    homepageUrl: null,
    enabled: true,
    isDefaultScope: false,
    config: {},
    localSynced: false,
    activeSnapshotVer: 0,
    iconCount: 0,
    syncScheduleEnabled: false,
    syncCronExpr: null,
    nextSyncAt: null,
    lastSyncStatus: 'idle',
    lastSyncAt: null,
    lastSyncError: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function icon(overrides: Partial<SourceIconItem> & { sourceId: string; iconKey: string }): SourceIconItem {
  return {
    sourceCode: `code:${overrides.sourceId}`,
    sourceKind: 'iconify',
    sourceName: overrides.sourceId,
    iconName: overrides.iconKey,
    displayName: overrides.iconKey,
    svg: '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>',
    width: 24,
    height: 24,
    viewBox: '0 0 24 24',
    author: 'Author',
    license: 'MIT',
    licenseUrl: 'https://example.com/license',
    sourceUrl: null,
    collectionName: null,
    originalId: `${overrides.sourceId}:${overrides.iconKey}`,
    local: false,
    ...overrides,
  };
}

function status(
  sourceId: string,
  overrides: Partial<SourceSearchStatus> = {},
): SourceSearchStatus {
  return {
    sourceId,
    sourceCode: `code:${sourceId}`,
    sourceName: sourceId,
    status: 'ok',
    resultCount: 1,
    message: null,
    ...overrides,
  };
}

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe('source privacy classification', () => {
  it('classifies local, synced iconify and online kinds', () => {
    expect(isSourceLocal(source({ id: 'lucide', localSynced: true, activeSnapshotVer: 1 }))).toBe(true);
    expect(isSourceLocal(source({ id: 'lucide', localSynced: true, activeSnapshotVer: 0 }))).toBe(false);
    expect(isSourceLocal(source({ id: 'lucide', localSynced: false }))).toBe(false);
    expect(isSourceLocal(source({ id: 'url', kind: 'custom_url' }))).toBe(false);
    expect(isSourceLocal(source({ id: 'json', kind: 'local_json', localSynced: true, activeSnapshotVer: 1 }))).toBe(true);
    expect(isSourceLocal(source({ id: 'zip', kind: 'local_zip', localSynced: true, activeSnapshotVer: 1 }))).toBe(true);
    expect(describeSourceSync(source({ id: 'lucide', localSynced: true, activeSnapshotVer: 2, iconCount: 10 }))).toContain('快照 v2');
    expect(describeSourceSync(source({ id: 'lucide' }))).toContain('本地未同步');
    expect(describeSourceSync(source({ id: 'url', kind: 'custom_url' }))).toContain('在线来源');
  });

  it('splits selected sources into local zero-egress and remote online lists', () => {
    const sources = [
      source({ id: 'a', localSynced: true, activeSnapshotVer: 1 }),
      source({ id: 'b' }),
      source({ id: 'c', kind: 'custom_url' }),
      source({ id: 'd', kind: 'local_json', localSynced: true, activeSnapshotVer: 1 }),
    ];
    const split = splitSourcesByPrivacy(sources, ['b', 'c', 'd', 'missing']);
    expect(split.local.map((item) => item.id)).toEqual(['d']);
    expect(split.remote.map((item) => item.id)).toEqual(['b', 'c']);
  });

  it('maps kind labels', () => {
    expect(sourceKindLabel('iconify')).toBe('Iconify 图标集');
    expect(sourceKindLabel('custom_url')).toBe('自定义在线 URL');
    expect(sourceKindShortLabel('local_json')).toBe('LOCAL JSON');
    expect(sourceKindShortLabel('local_zip')).toBe('LOCAL ZIP');
    expect(lastSyncStatusLabel('idle')).toBe('未同步');
    expect(lastSyncStatusLabel('success')).toBe('同步成功');
  });
});

describe('privacy acknowledgement storage', () => {
  it('parses invalid, duplicate and non-array ack payloads safely', () => {
    expect(parsePrivacyAck(null)).toEqual([]);
    expect(parsePrivacyAck('not-json')).toEqual([]);
    expect(parsePrivacyAck('{"a":1}')).toEqual([]);
    expect(parsePrivacyAck('["a","a","",2,"b"]')).toEqual(['a', 'b']);
  });

  it('records and reads acknowledged external source ids', () => {
    const storage = memoryStorage();
    expect(readPrivacyAck(storage)).toEqual([]);
    expect(writePrivacyAck(['a', 'a', 'b'], storage)).toEqual(['a', 'b']);
    expect(readPrivacyAck(storage)).toEqual(['a', 'b']);
    expect(recordPrivacyAck(['a'], ['b', 'b', 'c'], storage)).toEqual(['a', 'b', 'c']);
    expect(readPrivacyAck(storage)).toEqual(['a', 'b', 'c']);
  });

  it('returns only selected external sources that were not acknowledged yet', () => {
    const sources = [
      source({ id: 'local', localSynced: true, activeSnapshotVer: 1 }),
      source({ id: 'remote-a' }),
      source({ id: 'remote-b' }),
      source({ id: 'remote-c' }),
    ];
    const pending = pendingExternalSources(
      sources,
      ['local', 'remote-a', 'remote-b'],
      ['remote-a'],
    );
    expect(pending.map((item) => item.id)).toEqual(['remote-b']);
    expect(pendingExternalSources(sources, ['local'], [])).toEqual([]);
  });
});

describe('search scope helpers', () => {
  const sources = [
    source({ id: 's1' }),
    source({ id: 's2' }),
    source({ id: 's3' }),
  ];

  it('normalizes selected ids against enabled sources and toggles selection', () => {
    expect(normalizeSelectedSourceIds(['s2', 's1', 's2', 'gone'], sources)).toEqual(['s2', 's1']);
    expect(toggleSourceSelection(['s1'], 's2', true, sources)).toEqual(['s1', 's2']);
    expect(toggleSourceSelection(['s1', 's2'], 's1', false, sources)).toEqual(['s2']);
    expect(toggleSourceSelection(['s1'], 'gone', true, sources)).toEqual(['s1']);
    expect(toggleSourceSelection([], 's3', true, sources)).toEqual(['s3']);
  });

  it('builds put payloads and detects disabled scoped sources', () => {
    expect(buildScopeUpdateInput(true, ['s1'])).toEqual({ useTeamDefault: true });
    expect(buildScopeUpdateInput(false, ['s1', 's1', 's2'])).toEqual({
      useTeamDefault: false,
      sourceIds: ['s1', 's2'],
    });
    expect(
      hasDisabledScopedSources(
        { useTeamDefault: false, sourceIds: ['s1', 'gone'], teamDefaultSourceIds: [], effectiveSourceIds: ['s1'] },
        sources,
      ),
    ).toBe(true);
    expect(
      hasDisabledScopedSources(
        { useTeamDefault: true, sourceIds: ['gone'], teamDefaultSourceIds: ['s1'], effectiveSourceIds: ['s1'] },
        sources,
      ),
    ).toBe(false);
    expect(scopeModeLabel(null)).toBe('未加载');
    expect(
      scopeModeLabel({
        useTeamDefault: true,
        sourceIds: [],
        teamDefaultSourceIds: ['s1'],
        effectiveSourceIds: ['s1'],
      }),
    ).toBe('团队默认范围');
  });
});

describe('search result helpers', () => {
  it('builds per-source filters with counts and error states', () => {
    const icons = [
      icon({ sourceId: 's1', iconKey: 'home' }),
      icon({ sourceId: 's1', iconKey: 'search' }),
      icon({ sourceId: 'extra', iconKey: 'star' }),
    ];
    const filters = buildSourceFilters(icons, [
      status('s1', { resultCount: 2 }),
      status('s2', { status: 'error', resultCount: 0, message: 'timeout' }),
    ]);
    expect(filters).toEqual([
      { sourceId: 's1', sourceCode: 'code:s1', sourceName: 's1', count: 2, status: 'ok', message: null },
      { sourceId: 's2', sourceCode: 'code:s2', sourceName: 's2', count: 0, status: 'error', message: 'timeout' },
      { sourceId: 'extra', sourceCode: 'code:extra', sourceName: 'extra', count: 1, status: 'ok', message: null },
    ]);
  });

  it('filters, merges deduplicated pages and replaces one source', () => {
    const a1 = icon({ sourceId: 's1', iconKey: 'home' });
    const a2 = icon({ sourceId: 's1', iconKey: 'search' });
    const b1 = icon({ sourceId: 's2', iconKey: 'home' });
    expect(filterIconsBySource([a1, b1], null)).toHaveLength(2);
    expect(filterIconsBySource([a1, b1], 's2')).toEqual([b1]);
    expect(iconResultKey(a1)).toBe('s1:home');

    const page1 = mergeSourceIcons([a1], [a1, b1]);
    expect(page1.map(iconResultKey)).toEqual(['s1:home', 's2:home']);
    const page2 = mergeSourceIcons(page1, [a2]);
    expect(page2.map(iconResultKey)).toEqual(['s1:home', 's2:home', 's1:search']);

    const replaced = replaceSourceIconResults(page2, 's1', [a2]);
    expect(replaced.map(iconResultKey)).toEqual(['s2:home', 's1:search']);
  });

  it('detects whether any source may have more results', () => {
    expect(statusesHaveMore([status('s1', { resultCount: 24 })], 24)).toBe(true);
    expect(statusesHaveMore([status('s1', { resultCount: 23 })], 24)).toBe(false);
    expect(
      statusesHaveMore(
        [status('s1', { status: 'error', resultCount: 24, message: 'x' })],
        24,
      ),
    ).toBe(false);
  });
});

describe('source error mapping', () => {
  it('maps ApiError codes to UI error kinds and keeps backend message', () => {
    const allDisabled = mapSourceError(
      new ApiError(400, 'ALL_SELECTED_SOURCES_DISABLED', '所选图标源均已停用，请重新选择搜索范围'),
    );
    expect(allDisabled).toMatchObject({
      kind: 'all_disabled',
      code: 'ALL_SELECTED_SOURCES_DISABLED',
      message: '所选图标源均已停用，请重新选择搜索范围',
    });

    const offline = mapSourceError(
      new ApiError(503, 'SOURCE_OFFLINE_UNAVAILABLE', '离线模式下无法访问'),
    );
    expect(offline.kind).toBe('offline');

    const maintenance = mapSourceError(new ApiError(503, 'SITE_RESTORING', '站点恢复中'));
    expect(maintenance.kind).toBe('maintenance');

    const forbidden = mapSourceError(new ApiError(403, 'FORBIDDEN', '需要管理员权限'));
    expect(forbidden.kind).toBe('forbidden');

    const generic = mapSourceError(new ApiError(502, 'SOURCE_UNAVAILABLE', '来源不可用'));
    expect(generic).toMatchObject({ kind: 'generic', code: 'SOURCE_UNAVAILABLE', message: '来源不可用' });

    const unknown = mapSourceError(new Error('boom'), '回退提示');
    expect(unknown).toMatchObject({ kind: 'generic', code: 'UNKNOWN', message: 'boom' });
    expect(mapSourceError('oops', '回退提示').message).toBe('回退提示');
  });

  it('formats validation details for admin custom source errors', () => {
    expect(sourceFieldLabel('searchEndpoint')).toBe('搜索端点');
    expect(sourceFieldLabel('customField')).toBe('customField');
    expect(
      describeSourceErrorDetails({
        stage: 'manifest',
        missingFields: ['author', 'license'],
        issues: [
          { field: 'licenseUrl', message: '必须为有效的 http 或 https 地址' },
          { iconKey: 'home', file: 'icons/home.svg', message: 'SVG 含脚本' },
        ],
        iconKey: 'home',
        file: 'icons/home.svg',
        entry: '../evil.svg',
        reason: 'unsafe',
        svgCode: 'SVG_UNSAFE',
        url: 'https://example.com/manifest.json',
        status: 404,
        maxUploadMb: 10,
      }),
    ).toEqual([
      '阶段：清单校验',
      '缺少必要字段：作者、许可',
      '许可链接：必须为有效的 http 或 https 地址',
      '图标 home / 文件 icons/home.svg：SVG 含脚本',
      '图标标识：home',
      '涉及文件：icons/home.svg',
      '问题条目：../evil.svg',
      '原因：unsafe',
      'SVG 错误码：SVG_UNSAFE',
      '请求地址：https://example.com/manifest.json',
      '响应状态：404',
      '文件大小上限：10 MB',
    ]);
    expect(
      describeSourceErrorDetails({ missingFiles: ['icons/a.svg', 'icons/b.svg'] }),
    ).toEqual(['缺少文件：icons/a.svg、icons/b.svg']);
    expect(describeSourceErrorDetails('文本错误')).toEqual(['文本错误']);
    expect(
      describeSourceErrorDetails([
        { path: 'baseUrl', message: '请输入有效的 http 或 https 图标库地址' },
        { path: 'items.0.slug', message: '参数不合法' },
        'skip',
      ]),
    ).toEqual([
      '图标库地址：请输入有效的 http 或 https 图标库地址',
      'items.0.slug：参数不合法',
    ]);
    expect(describeSourceErrorDetails(null)).toEqual([]);
  });
});

describe('source import helpers', () => {
  it('suggests valid slugs from various icon keys', () => {
    expect(suggestSlugFromIconKey('search')).toBe('search');
    expect(suggestSlugFromIconKey('Arrow Left')).toBe('arrow-left');
    expect(suggestSlugFromIconKey('ArrowLeft')).toBe('arrow-left');
    expect(suggestSlugFromIconKey('mdi:account-circle')).toBe('mdi-account-circle');
    expect(suggestSlugFromIconKey('123')).toBe('icon-123');
    expect(suggestSlugFromIconKey('___')).toBe('icon');
    const long = suggestSlugFromIconKey('a'.repeat(80));
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
  });

  it('builds source metadata and import defaults', () => {
    const sourceIcon = icon({
      sourceId: 's1',
      sourceKind: 'local_json',
      sourceName: '本地示例库',
      iconKey: 'arrow-left',
      displayName: '左箭头',
      collectionName: '基础图标',
      author: '团队',
      licenseUrl: 'https://example.com/license',
      sourceUrl: 'https://example.com/source',
      originalId: 'arrow-left',
    });
    expect(buildSourceMeta(sourceIcon)).toEqual({
      kind: 'local_json',
      sourceName: '本地示例库',
      originalId: 'arrow-left',
      license: 'MIT',
      collectionName: '基础图标',
      author: '团队',
      licenseUrl: 'https://example.com/license',
      sourceUrl: 'https://example.com/source',
    });
    expect(defaultDisplayNameForIcon(sourceIcon)).toBe('左箭头');
    expect(suggestKeywordsForIcon(sourceIcon)).toEqual(['arrow', 'left', '左箭头']);

    const fallbackMeta = buildSourceMeta(
      icon({
        sourceId: 's2',
        iconKey: 'x',
        sourceName: '',
        license: '',
        originalId: '',
        displayName: '',
        collectionName: null,
        author: '',
        licenseUrl: null,
        sourceUrl: null,
      }),
    );
    expect(fallbackMeta).toMatchObject({
      sourceName: '未知来源',
      license: '未声明许可',
      originalId: 'x',
    });
  });

  it('groups icons by source and chunks fetch requests', () => {
    const groups = groupIconsBySource([
      icon({ sourceId: 's1', iconKey: 'a' }),
      icon({ sourceId: 's2', iconKey: 'b' }),
      icon({ sourceId: 's1', iconKey: 'c' }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.icons.map((item) => item.iconKey)).toEqual(['a', 'c']);
    expect(groups[1]?.sourceId).toBe('s2');
    const items = Array.from({ length: 205 }, (_, index) => index);
    expect(chunkArray(items, 100).map((chunk) => chunk.length)).toEqual([100, 100, 5]);
    expect(chunkArray([], 100)).toEqual([]);
  });

  it('summarizes commit results and maps skip reasons', () => {
    const results: ImportBatchCommitResultItem[] = [
      { index: 0, status: 'created', icon: undefined },
      { index: 1, status: 'replaced' },
      { index: 2, status: 'skipped', reason: 'SLUG_CONFLICT', message: '英文标识已存在' },
      { index: 3, status: 'skipped', reason: 'HISTORY_REUSE_UNCONFIRMED' },
    ];
    expect(summarizeCommitResults(results)).toEqual({
      created: 1,
      replaced: 1,
      skipped: 2,
      total: 4,
    });
    expect(skipReasonLabel('SLUG_CONFLICT')).toBe('英文标识已存在');
    expect(skipReasonLabel('DUPLICATE_GRAPHIC')).toContain('相同图形');
    expect(skipReasonLabel('USER_SKIPPED')).toBe('已跳过');
    expect(describeCommitResult(results[0]!)).toBe('已导入');
    expect(describeCommitResult(results[1]!)).toBe('已覆盖导入');
    expect(describeCommitResult(results[2]!)).toBe('英文标识已存在');
    expect(describeCommitResult(results[3]!)).toBe('复用历史标识需确认');
  });

  it('parses batch validation issues for item fields', () => {
    expect(
      parseImportValidationIssues([
        { path: 'items.1.slug', message: '英文标识格式不合法' },
        { path: 'items.0.keywords', message: '关键词过长' },
        { path: 'other', message: 'ignored' },
        'bad',
      ]),
    ).toEqual([
      { index: 1, field: 'slug', message: '英文标识格式不合法' },
      { index: 0, field: 'keywords', message: '关键词过长' },
    ]);
    expect(parseImportValidationIssues('nope')).toEqual([]);
  });
});

describe('外部图标直接加入草稿', () => {
  it('允许无关键词浏览，保留指定范围和偏移', () => {
    expect(sourceSearchSchema.parse({ query: '  ', sourceIds: ['a'], start: 48 }))
      .toEqual({ query: '', sourceIds: ['a'], start: 48, limit: 24 });
  });

  it('跨库同名图标避开已有标识，保留来源和分组，不覆盖草稿', () => {
    const items = prepareExternal(['a', 'b'].map(sourceId => icon({ sourceId, iconKey: '3D' })),
      new Set(['icon-3-d']), 'group');
    expect(items.map(item => item.slug)).toEqual(['icon-3-d-2', 'icon-3-d-3']);
    expect(items.map(item => item.sourceMeta?.originalId)).toEqual(['a:3D', 'b:3D']);
    expect(items.every(item => !item.replaceExisting && item.groupId === 'group')).toBe(true);
    expect(importBatchCommitSchema.safeParse({ items }).success).toBe(true);
  });

  it('长标识添加序号后仍符合批量提交约束', () => {
    const key = 'a'.repeat(70);
    const items = prepareExternal([icon({ sourceId: 'a', iconKey: key })], new Set([key.slice(0, 64)]));
    expect(items[0]?.slug).toHaveLength(64);
    expect(importBatchCommitSchema.safeParse({ items }).success).toBe(true);
  });
});
