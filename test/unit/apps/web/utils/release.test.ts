import type { FontConfig, InvalidReferenceItem, ReleaseChangeItem, ReleaseConfigChangeItem, ReleaseIconItem, ReleasePreviewResponse } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@src/web/api/client';
import { getReleaseIconPreview } from '@src/web/utils/preview';
import {
  buildReleaseZipTree,
  describeChangeItem,
  formatConfigChangeDetail,
  formatConfigChangeValue,
  formatFileSize,
  formatIconRefs,
  formatModifier,
  formatReleaseChangeSummary,
  getBreakingTypeLabel,
  getPublishBlockers,
  getReleaseIconReferences,
  mapPublishError,
  validatePublishVersionInput,
} from '@src/web/utils/release';

function makeChange(overrides: Partial<ReleaseChangeItem> = {}): ReleaseChangeItem {
  return {
    category: 'added',
    iconId: 'i1',
    draftIconId: 'i1',
    releaseIconId: null,
    slug: 'home',
    oldSlug: null,
    displayName: '首页',
    oldDisplayName: null,
    mode: 'font',
    oldMode: null,
    unicode: 0xe001,
    oldUnicode: null,
    unicodeLabel: 'U+E001',
    oldUnicodeLabel: null,
    className: 'icon-home',
    oldClassName: null,
    beforeSvg: null,
    afterSvg: '<svg/>',
    modifiedByName: '林溪',
    modifiedAt: 1797527000000,
    ...overrides,
  };
}

function makeConfigChange(
  overrides: Partial<ReleaseConfigChangeItem> = {},
): ReleaseConfigChangeItem {
  return {
    category: 'config_changed',
    field: 'formats',
    label: '输出格式',
    oldValue: ['woff2', 'woff', 'ttf'],
    newValue: ['woff2'],
    modifiedByName: '陈默',
    modifiedAt: 1797527000000,
    ...overrides,
  };
}

function makeBreaking(overrides: Partial<InvalidReferenceItem> = {}): InvalidReferenceItem {
  return {
    type: 'font_icon_deleted',
    iconId: 'i1',
    slug: 'search',
    displayName: '搜索',
    oldClassName: 'icon-search',
    oldUnicode: 0xe002,
    oldUnicodeLabel: 'U+E002',
    reason: '已删除',
    suggestion: '移除引用',
    newReference: null,
    oldClassInvalid: true,
    oldUnicodeInvalid: true,
    ...overrides,
  };
}

function makeFontConfig(overrides: Partial<FontConfig> = {}): FontConfig {
  return {
    fontName: 'iconfont',
    baseClass: 'iconfont',
    prefix: 'icon-',
    fontDir: 'fonts/',
    fileName: 'iconfont',
    formats: ['woff2', 'woff', 'ttf'],
    ...overrides,
  };
}

function makeReleaseIcon(overrides: Partial<ReleaseIconItem> = {}): ReleaseIconItem {
  return {
    id: 'ri1',
    releaseId: 'r1',
    draftIconId: 'i1',
    slug: 'home',
    displayName: '首页',
    keywords: ['主页'],
    groupName: '导航',
    mode: 'font',
    unicode: 0xe001,
    unicodeLabel: 'U+E001',
    className: 'icon-home',
    isMulticolor: false,
    originalSvg: '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>',
    monochromeSvg: null,
    transform: { scale: 100, offsetX: 0, offsetY: 0, rotate: 0, flipH: false, flipV: false },
    sourceMeta: { kind: 'paste', sourceName: '粘贴', license: 'MIT' },
    lastModifiedByName: '林溪',
    lastModifiedAt: 1797527000000,
    ...overrides,
  };
}

describe('release helpers', () => {
  it('validates publish version input including recommended conflict', () => {
    expect(validatePublishVersionInput('').ok).toBe(false);
    expect(validatePublishVersionInput('   ').errorCode).toBe('VALIDATION_ERROR');
    expect(validatePublishVersionInput('bad version').ok).toBe(false);
    expect(validatePublishVersionInput(`a${'1'.repeat(64)}`).ok).toBe(false);

    const ok = validatePublishVersionInput('  2.5.0 ');
    expect(ok).toMatchObject({ ok: true, version: '2.5.0', conflict: false, errorCode: null });

    const recommendedConflict = {
      version: 'v2',
      source: 'incremented' as const,
      nextSeqNo: 2,
      conflict: true,
      errorCode: 'VERSION_ALREADY_EXISTS' as const,
      message: '版本号「v2」已被本项目使用，请修改后重试',
    };
    expect(validatePublishVersionInput('v2', recommendedConflict)).toMatchObject({
      ok: false,
      conflict: true,
      errorCode: 'VERSION_ALREADY_EXISTS',
    });
    expect(validatePublishVersionInput('v3', recommendedConflict).ok).toBe(true);
  });

  it('reports publish blockers for empty draft and unchanged draft', () => {
    const base = {
      draftRevision: 1,
      recommendedVersion: {
        version: 'v1',
        source: 'first_release' as const,
        nextSeqNo: 1,
        conflict: false,
        errorCode: null,
        message: null,
      },
      latestRelease: null,
    };
    const makePreview = (overrides: Partial<ReleasePreviewResponse['diff']> = {}): ReleasePreviewResponse => ({
      ...base,
      diff: {
        isFirstRelease: false,
        changes: [],
        configChanges: [],
        breakingChanges: [],
        counts: {
          added: 0,
          replaced: 0,
          transformed: 0,
          renamed: 0,
          metadata_updated: 0,
          mode_changed: 0,
          deleted: 0,
          config_changed: 0,
        },
        hasChanges: true,
        hasBreakingChanges: false,
        iconStats: { baseIconCount: 2, draftIconCount: 2, draftFontCount: 2, draftSvgOnlyCount: 0 },
        ...overrides,
      },
    });

    expect(getPublishBlockers(null)).toHaveLength(1);
    expect(
      getPublishBlockers(
        makePreview({
          iconStats: { baseIconCount: 0, draftIconCount: 0, draftFontCount: 0, draftSvgOnlyCount: 0 },
        }),
      ),
    ).toContain('项目草稿没有任何图标，无法发布');
    expect(getPublishBlockers(makePreview({ hasChanges: false }))).toContain(
      '当前草稿与最新版本一致，没有可发布变更',
    );
    expect(
      getPublishBlockers(
        makePreview({ isFirstRelease: true, hasChanges: false, changes: [makeChange()] }),
      ),
    ).toEqual([]);
  });

  it('maps publish ApiError codes and details', () => {
    const draft = mapPublishError(
      new ApiError(409, 'DRAFT_CHANGED', '草稿已被其他成员修改', { currentDraftRevision: 5 }),
    );
    expect(draft).toMatchObject({
      kind: 'draft-changed',
      currentDraftRevision: 5,
      message: '草稿已被其他成员修改',
    });

    const version = mapPublishError(
      new ApiError(409, 'VERSION_ALREADY_EXISTS', '版本号「v1」已被本项目使用', { version: 'v1' }),
    );
    expect(version).toMatchObject({
      kind: 'version-conflict',
      versionError: '版本号「v1」已被本项目使用',
    });

    const validation = mapPublishError(
      new ApiError(400, 'VALIDATION_ERROR', '参数不合法', [
        { path: 'version', message: '版本号格式不合法' },
      ]),
    );
    expect(validation).toMatchObject({
      kind: 'validation',
      versionError: '版本号格式不合法',
    });

    expect(mapPublishError(new ApiError(403, 'PROJECT_ARCHIVED', '项目已归档')).kind).toBe(
      'archived',
    );
    expect(mapPublishError(new ApiError(409, 'PROJECT_PUBLISHING', '发布中')).kind).toBe(
      'publishing',
    );
    expect(mapPublishError(new ApiError(400, 'EMPTY_RELEASE', '空项目')).kind).toBe('empty');
    expect(mapPublishError(new ApiError(409, 'NO_RELEASE_CHANGES', '无变更')).kind).toBe(
      'no-changes',
    );

    const breaking = mapPublishError(
      new ApiError(409, 'BREAKING_REFERENCES_CONFIRMATION_REQUIRED', '需确认', {
        breakingChanges: [makeBreaking()],
      }),
    );
    expect(breaking.kind).toBe('breaking-confirmation');
    expect(breaking.breakingChanges).toHaveLength(1);

    const compile = mapPublishError(
      new ApiError(422, 'RELEASE_COMPILE_FAILED', '发布编译失败：home 转换失败', {
        reason: 'font compile failed',
        failures: [{ iconId: 'i1', slug: 'home', reason: '路径无效' }],
      }),
    );
    expect(compile.kind).toBe('compile-failed');
    expect(compile.failures).toEqual([{ iconId: 'i1', slug: 'home', reason: '路径无效' }]);

    expect(mapPublishError(new Error('网络异常'))).toMatchObject({
      kind: 'unknown',
      message: '网络异常',
    });
    expect(mapPublishError('bad')).toMatchObject({ kind: 'unknown' });
  });

  it('formats config values, change descriptions and modifiers', () => {
    expect(formatConfigChangeValue(null)).toBe('（未设置）');
    expect(formatConfigChangeValue('')).toBe('（空）');
    expect(formatConfigChangeValue([])).toBe('（无）');
    expect(formatConfigChangeValue(['woff2', 'ttf'])).toBe('WOFF2 / TTF');
    expect(formatConfigChangeValue('fonts/')).toBe('fonts/');

    expect(describeChangeItem(makeChange())).toEqual({
      categoryLabel: '新增',
      subject: '首页（home）',
      detail: '新增字体图标，参与字体生成',
    });
    expect(describeChangeItem(makeChange({ mode: 'svg-only' })).detail).toContain('仅 SVG');
    expect(
      describeChangeItem(
        makeChange({
          category: 'transformed',
          oldTransform: { scale: 100, offsetX: 0, offsetY: 0, rotate: 0, flipH: false, flipV: false },
          newTransform: { scale: 110, offsetX: 0, offsetY: 0, rotate: 0, flipH: false, flipV: false },
        }),
      ).detail,
    ).toContain('110%');
    expect(
      describeChangeItem(
        makeChange({
          category: 'renamed',
          slug: 'dashboard',
          oldSlug: 'home',
          className: 'icon-dashboard',
          oldClassName: 'icon-home',
        }),
      ),
    ).toMatchObject({ subject: 'home → dashboard', detail: 'Class：icon-home → icon-dashboard' });
    expect(
      describeChangeItem(
        makeChange({
          category: 'metadata_updated',
          metadataFields: ['display_name', 'keywords', 'group'],
          oldDisplayName: '首页',
          displayName: '主页',
          oldKeywords: ['a'],
          newKeywords: ['b', 'c'],
          oldGroupName: null,
          newGroupName: '导航',
        }),
      ).detail,
    ).toBe('显示名称「首页」→「主页」；关键词「a」→「b、c」；分组「未分组」→「导航」');
    expect(
      describeChangeItem(
        makeChange({ category: 'mode_changed', oldMode: 'font', mode: 'svg-only' }),
      ).detail,
    ).toBe('用途：字体图标 → 仅 SVG');
    expect(
      describeChangeItem(
        makeChange({ category: 'deleted', oldMode: 'font', mode: null, className: null }),
      ).detail,
    ).toContain('原 Class 与 Unicode 引用失效');

    expect(
      formatConfigChangeDetail(
        makeConfigChange({ oldValue: ['woff2', 'woff', 'ttf'], newValue: ['woff2'] }),
      ),
    ).toBe('输出格式：WOFF2 / WOFF / TTF → WOFF2');
    expect(formatModifier(null, null)).toBe('最后修改：未知成员 · 时间未知');
    expect(formatModifier('林溪', 1797527000000)).toContain('林溪');

    expect(
      formatIconRefs(
        makeChange({ oldClassName: 'icon-home', oldUnicodeLabel: 'U+E001' }),
      ),
    ).toEqual({ oldRef: 'icon-home · U+E001', newRef: 'icon-home · U+E001' });
  });

  it('labels breaking reference types, formats sizes and builds zip tree', () => {
    expect(getBreakingTypeLabel('font_icon_deleted')).toBe('字体图标删除');
    expect(getBreakingTypeLabel('font_changed_to_svg_only')).toBe('改为仅 SVG');
    expect(getBreakingTypeLabel('icon_slug_changed')).toBe('英文标识变更');
    expect(getBreakingTypeLabel('font_config_changed')).toBe('字体配置变更');
    expect(getBreakingTypeLabel('class_reassigned')).toBe('Class 指向变化');

    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(1024 * 1024 * 2)).toBe('2.00 MB');
    expect(formatFileSize(-1)).toBe('—');

    const fontTree = buildReleaseZipTree({
      zipFileName: 'demo-v1.zip',
      fontConfig: makeFontConfig({ fontDir: 'assets/fonts', fileName: 'admin-icons' }),
      fontFormats: ['woff2'],
      iconCount: 3,
      fontIconCount: 2,
      svgOnlyCount: 1,
    });
    expect(fontTree).toContain('├── assets/fonts/admin-icons.{woff2}');
    expect(fontTree).toContain('├── admin-icons.css');
    expect(fontTree).toContain('manifest.json');
    expect(fontTree).toContain('THIRD_PARTY_LICENSES.txt');
    expect(fontTree).toContain('svg/（3 个独立调整后 SVG');

    const svgOnlyTree = buildReleaseZipTree({
      zipFileName: 'demo-v1.zip',
      fontConfig: makeFontConfig(),
      fontFormats: ['woff2'],
      iconCount: 1,
      fontIconCount: 0,
      svgOnlyCount: 1,
    });
    expect(svgOnlyTree).toContain('不生成字体文件与字体 CSS');
    expect(svgOnlyTree).not.toContain('iconfont.css');
  });

  it('builds icon references and summaries from release icon snapshots', () => {
    const config = makeFontConfig();
    const fontRefs = getReleaseIconReferences(makeReleaseIcon(), config);
    expect(fontRefs).toEqual({
      isFont: true,
      className: 'icon-home',
      html: '<i class="iconfont icon-home"></i>',
      unicodeLabel: 'U+E001',
      svgPath: null,
    });

    const svgRefs = getReleaseIconReferences(
      makeReleaseIcon({ mode: 'svg-only', className: null, unicode: null, unicodeLabel: null }),
      config,
    );
    expect(svgRefs).toEqual({
      isFont: false,
      className: null,
      html: null,
      unicodeLabel: null,
      svgPath: 'svg/home.svg',
    });

    const summary = formatReleaseChangeSummary(
      [
        makeChange(),
        makeChange({ category: 'deleted', mode: null }),
        makeChange({ category: 'renamed', oldSlug: 'old' }),
      ],
      [makeConfigChange()],
    );
    expect(summary).toEqual(['新增 1 项', '英文标识变更 1 项', '删除 1 项', '配置变更 1 项']);
  });

  it('picks font monochrome/accented and original svg previews for release icons', () => {
    const fontPreview = getReleaseIconPreview(
      makeReleaseIcon({ isMulticolor: true, monochromeSvg: '<svg viewBox="0 0 24 24"><path d="M1 1"/></svg>' }),
    );
    expect(fontPreview.preserveColor).toBe(false);
    expect(fontPreview.svg).toContain('M1 1');

    const svgPreview = getReleaseIconPreview(
      makeReleaseIcon({ mode: 'svg-only', originalSvg: '<svg viewBox="0 0 24 24" fill="red"><path d="M2 2"/></svg>' }),
    );
    expect(svgPreview.preserveColor).toBe(true);
    expect(svgPreview.svg).toContain('fill="red"');
  });
});
