import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSFORM, type IconTransform } from '@src/shared/icons.js';
import { DEFAULT_FONT_CONFIG, type FontConfig } from '@src/shared/projects.js';
import {
  RELEASE_VERSION_CONFLICT_CODE,
  computeReleaseDiff,
  formatUnicodeLabel,
  iconClassName,
  iconHtmlReference,
  recommendNextVersion,
  releaseVersionSchema,
  validateReleaseVersion,
  type DraftIconSnapshot,
  type InvalidReferenceItem,
  type ProjectSnapshotInput,
  type ReleaseChangeItem,
  type ReleaseDiffResult,
  type ReleaseIconSnapshot,
} from '@src/shared/releases.js';

const SVG_A = '<svg viewBox="0 0 24 24"><path d="M1 1h4v4H1z"/></svg>';
const SVG_B = '<svg viewBox="0 0 24 24"><path d="M6 6h8v8H6z"/></svg>';
const SVG_C = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';

function fontConfig(overrides: Partial<FontConfig> = {}): FontConfig {
  return {
    ...DEFAULT_FONT_CONFIG,
    formats: [...DEFAULT_FONT_CONFIG.formats],
    ...overrides,
  };
}

function transform(overrides: Partial<IconTransform> = {}): IconTransform {
  return { ...DEFAULT_TRANSFORM, ...overrides };
}

function makeBase(
  draftIconId: string,
  overrides: Partial<ReleaseIconSnapshot> = {},
): ReleaseIconSnapshot {
  return {
    releaseIconId: `release-icon-${draftIconId}`,
    draftIconId,
    slug: 'home',
    displayName: '首页',
    keywords: ['主页'],
    groupId: null,
    groupName: null,
    mode: 'font',
    unicode: 0xe001,
    isMulticolor: false,
    originalSvg: SVG_A,
    monochromeSvg: null,
    transform: transform(),
    sourceMeta: { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' },
    graphicHash: 'hash-a',
    lastModifiedByName: '甲',
    lastModifiedAt: 1_000,
    ...overrides,
  };
}

function makeDraft(
  id: string,
  overrides: Partial<DraftIconSnapshot> = {},
): DraftIconSnapshot {
  return {
    id,
    slug: 'home',
    displayName: '首页',
    keywords: ['主页'],
    groupId: null,
    groupName: null,
    mode: 'font',
    unicode: 0xe001,
    isMulticolor: false,
    originalSvg: SVG_A,
    monochromeSvg: null,
    graphicHash: 'hash-a',
    transform: transform(),
    sourceMeta: { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' },
    updatedByName: '乙',
    updatedAt: 2_000,
    ...overrides,
  };
}

function runDiff(overrides: Partial<ProjectSnapshotInput> = {}): ReleaseDiffResult {
  return computeReleaseDiff({
    baseReleaseId: 'release-1',
    baseIcons: [],
    draftIcons: [],
    baseFontConfig: fontConfig(),
    draftFontConfig: fontConfig(),
    ...overrides,
  });
}

function itemsOf(result: ReleaseDiffResult, category: ReleaseChangeItem['category']) {
  return result.changes.filter((item) => item.category === category);
}

function breakingOf(
  result: ReleaseDiffResult,
  type: InvalidReferenceItem['type'],
): InvalidReferenceItem[] {
  return result.breakingChanges.filter((item) => item.type === type);
}

describe('release display helpers', () => {
  it('formats Unicode labels in uppercase four-digit hex', () => {
    expect(formatUnicodeLabel(0xe001)).toBe('U+E001');
    expect(formatUnicodeLabel(0xf8ff)).toBe('U+F8FF');
    expect(formatUnicodeLabel(0x1f600)).toBe('U+1F600');
    expect(formatUnicodeLabel(null)).toBeNull();
    expect(formatUnicodeLabel(undefined)).toBeNull();
  });

  it('builds class names and HTML references from font config', () => {
    const config = fontConfig({ baseClass: 'my-icons', prefix: 'mi-' });
    expect(iconClassName(config, 'home')).toBe('mi-home');
    expect(iconHtmlReference(config, 'home')).toBe('<i class="my-icons mi-home"></i>');
  });
});

describe('computeReleaseDiff change details', () => {
  it('lists every draft icon as added on the first release with draft operator snapshot', () => {
    const result = runDiff({
      baseReleaseId: null,
      baseFontConfig: null,
      baseIcons: [],
      draftIcons: [
        makeDraft('icon-1', { slug: 'home', updatedByName: '乙', updatedAt: 2_000 }),
        makeDraft('icon-2', {
          slug: 'badge',
          displayName: '徽标',
          mode: 'svg-only',
          unicode: null,
          updatedByName: '丙',
          updatedAt: 2_100,
          isMulticolor: true,
        }),
      ],
    });

    expect(result.isFirstRelease).toBe(true);
    expect(result.counts.added).toBe(2);
    expect(result.changes).toHaveLength(2);
    expect(result.configChanges).toEqual([]);
    expect(result.breakingChanges).toEqual([]);
    expect(result.hasChanges).toBe(true);
    expect(result.iconStats).toEqual({
      baseIconCount: 0,
      draftIconCount: 2,
      draftFontCount: 1,
      draftSvgOnlyCount: 1,
    });

    const home = itemsOf(result, 'added')[0]!;
    expect(home).toMatchObject({
      slug: 'home',
      oldSlug: null,
      displayName: '首页',
      oldDisplayName: null,
      mode: 'font',
      oldMode: null,
      unicode: 0xe001,
      oldUnicode: null,
      unicodeLabel: 'U+E001',
      className: 'icon-home',
      oldClassName: null,
      beforeSvg: null,
      afterSvg: SVG_A,
      modifiedByName: '乙',
      modifiedAt: 2_000,
    });
    const badge = itemsOf(result, 'added')[1]!;
    expect(badge).toMatchObject({
      slug: 'badge',
      mode: 'svg-only',
      unicode: null,
      unicodeLabel: null,
      className: null,
      modifiedByName: '丙',
      modifiedAt: 2_100,
    });
  });

  it('detects replaced when the graphic hash changes and takes precedence over transformed', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [
        makeDraft('icon-1', {
          graphicHash: 'hash-b',
          originalSvg: SVG_B,
          transform: transform({ scale: 120 }),
        }),
      ],
    });

    expect(result.counts.replaced).toBe(1);
    expect(result.counts.transformed).toBe(0);
    const [item] = itemsOf(result, 'replaced');
    expect(item).toMatchObject({
      iconId: 'icon-1',
      slug: 'home',
      beforeSvg: SVG_A,
      afterSvg: SVG_B,
      oldUnicode: 0xe001,
      unicode: 0xe001,
      modifiedByName: '乙',
      modifiedAt: 2_000,
    });
    expect(item?.oldTransform).toEqual(transform());
    expect(item?.newTransform).toEqual(transform({ scale: 120 }));
    expect(result.breakingChanges).toEqual([]);
  });

  it('falls back to originalSvg comparison when base snapshot has no graphicHash', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { graphicHash: null, originalSvg: SVG_A })],
      draftIcons: [makeDraft('icon-1', { graphicHash: 'hash-new', originalSvg: SVG_B })],
    });
    expect(result.counts.replaced).toBe(1);
  });

  it('detects transformed when the graphic is unchanged but transform differs', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [
        makeDraft('icon-1', {
          transform: transform({ rotate: 90, flipH: true, offsetX: 5 }),
        }),
      ],
    });

    expect(result.counts.transformed).toBe(1);
    const [item] = itemsOf(result, 'transformed');
    expect(item).toMatchObject({
      slug: 'home',
      oldTransform: transform(),
      newTransform: transform({ rotate: 90, flipH: true, offsetX: 5 }),
      modifiedByName: '乙',
      modifiedAt: 2_000,
    });
    expect(result.breakingChanges).toEqual([]);
  });

  it('detects renamed with old and new slug and class names', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'home', unicode: 0xe001 })],
      draftIcons: [
        makeDraft('icon-1', { slug: 'house', displayName: '房子', unicode: 0xe001 }),
      ],
    });

    expect(result.counts.renamed).toBe(1);
    const [item] = itemsOf(result, 'renamed');
    expect(item).toMatchObject({
      slug: 'house',
      oldSlug: 'home',
      className: 'icon-house',
      oldClassName: 'icon-home',
      oldUnicode: 0xe001,
      unicode: 0xe001,
    });
  });

  it('detects metadata updates for display name, keywords and group', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { groupId: null, groupName: null })],
      draftIcons: [
        makeDraft('icon-1', {
          displayName: '新首页',
          keywords: ['主页', 'house'],
          groupId: 'group-nav',
          groupName: '导航',
        }),
      ],
    });

    expect(result.counts.metadata_updated).toBe(1);
    const [item] = itemsOf(result, 'metadata_updated');
    expect(item).toMatchObject({
      slug: 'home',
      displayName: '新首页',
      oldDisplayName: '首页',
      metadataFields: ['display_name', 'keywords', 'group'],
      oldKeywords: ['主页'],
      newKeywords: ['主页', 'house'],
      oldGroupName: null,
      newGroupName: '导航',
    });
    expect(result.breakingChanges).toEqual([]);
  });

  it('compares groupName when base snapshot lacks groupId', () => {
    const base = makeBase('icon-1', { groupName: '导航' });
    delete (base as { groupId?: string | null }).groupId;
    const unchanged = runDiff({
      baseIcons: [base],
      draftIcons: [makeDraft('icon-1', { groupId: 'group-nav', groupName: '导航' })],
    });
    expect(unchanged.counts.metadata_updated).toBe(0);

    const moved = runDiff({
      baseIcons: [base],
      draftIcons: [makeDraft('icon-1', { groupId: null, groupName: null })],
    });
    expect(moved.counts.metadata_updated).toBe(1);
    expect(itemsOf(moved, 'metadata_updated')[0]?.metadataFields).toEqual(['group']);
  });

  it('does not treat display name or keyword edits as breaking changes', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [
        makeDraft('icon-1', { displayName: '首页导航', keywords: ['导航'] }),
      ],
    });
    expect(result.counts.metadata_updated).toBe(1);
    expect(result.hasBreakingChanges).toBe(false);
  });

  it('detects mode changes between font and svg-only', () => {
    const toSvgOnly = runDiff({
      baseIcons: [makeBase('icon-1', { mode: 'font' })],
      draftIcons: [makeDraft('icon-1', { mode: 'svg-only' })],
    });
    expect(toSvgOnly.counts.mode_changed).toBe(1);
    expect(itemsOf(toSvgOnly, 'mode_changed')[0]).toMatchObject({
      oldMode: 'font',
      mode: 'svg-only',
      oldClassName: 'icon-home',
      className: null,
    });

    const toFont = runDiff({
      baseIcons: [makeBase('icon-1', { mode: 'svg-only', unicode: null })],
      draftIcons: [makeDraft('icon-1', { mode: 'font', unicode: 0xe002 })],
    });
    expect(toFont.counts.mode_changed).toBe(1);
    expect(toFont.breakingChanges).toEqual([]);
  });

  it('records deletions from project_draft_deletions operator name and time', () => {
    const result = runDiff({
      baseIcons: [
        makeBase('icon-1', { slug: 'home', releaseIconId: 'rel-home' }),
        makeBase('icon-2', {
          slug: 'badge',
          releaseIconId: 'rel-badge',
          mode: 'svg-only',
          unicode: null,
        }),
      ],
      draftIcons: [],
      draftDeletions: [
        {
          releaseIconId: 'rel-home',
          slug: 'home',
          displayName: '首页',
          unicode: 0xe001,
          mode: 'font',
          lastSvg: SVG_A,
          deletedBy: 'user-b',
          deletedByName: '乙',
          deletedAt: 7_000,
        },
      ],
    });

    expect(result.counts.deleted).toBe(2);
    const deletedHome = itemsOf(result, 'deleted').find((item) => item.slug === 'home')!;
    expect(deletedHome).toMatchObject({
      iconId: 'icon-1',
      slug: 'home',
      oldSlug: 'home',
      displayName: '首页',
      oldMode: 'font',
      mode: null,
      oldUnicode: 0xe001,
      unicode: null,
      oldClassName: 'icon-home',
      className: null,
      beforeSvg: SVG_A,
      afterSvg: null,
      modifiedByName: '乙',
      modifiedAt: 7_000,
    });
    const deletedBadge = itemsOf(result, 'deleted').find((item) => item.slug === 'badge')!;
    expect(deletedBadge).toMatchObject({
      oldMode: 'svg-only',
      oldClassName: null,
      oldUnicode: null,
      modifiedByName: null,
      modifiedAt: null,
    });
  });

  it('lists config changes separately with config modifier name and time', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [makeDraft('icon-1')],
      baseFontConfig: fontConfig(),
      draftFontConfig: fontConfig({
        fontName: 'admin-icons',
        baseClass: 'ai',
        prefix: 'ai-',
        fontDir: 'assets/fonts/',
        fileName: 'admin-icons',
        formats: ['woff2'],
      }),
      draftFontConfigUpdatedByName: '丙',
      draftFontConfigUpdatedAt: 9_000,
    });

    expect(result.counts.config_changed).toBe(6);
    expect(result.changes).toEqual([]);
    expect(result.hasChanges).toBe(true);

    const byField = new Map(result.configChanges.map((item) => [item.field, item]));
    expect(byField.get('fontName')).toMatchObject({
      label: '字体名',
      oldValue: 'iconfont',
      newValue: 'admin-icons',
      modifiedByName: '丙',
      modifiedAt: 9_000,
    });
    expect(byField.get('formats')).toMatchObject({
      oldValue: ['woff2', 'woff', 'ttf'],
      newValue: ['woff2'],
    });
    expect(byField.get('fontDir')).toMatchObject({
      oldValue: 'fonts/',
      newValue: 'assets/fonts/',
    });
  });

  it('does not list config changes when formats match regardless of order normalization', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [makeDraft('icon-1')],
      baseFontConfig: fontConfig({ formats: ['woff2', 'woff', 'ttf'] }),
      draftFontConfig: fontConfig({ formats: ['woff2', 'woff', 'ttf'] }),
    });
    expect(result.configChanges).toEqual([]);
    expect(result.hasChanges).toBe(false);
    expect(result.counts).toMatchObject({
      added: 0,
      replaced: 0,
      transformed: 0,
      renamed: 0,
      metadata_updated: 0,
      mode_changed: 0,
      deleted: 0,
      config_changed: 0,
    });
  });

  it('supports multiple change categories on the same icon', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'home', unicode: 0xe001 })],
      draftIcons: [
        makeDraft('icon-1', {
          slug: 'house',
          displayName: '房子',
          mode: 'svg-only',
          graphicHash: 'hash-b',
          originalSvg: SVG_B,
        }),
      ],
    });
    expect(result.counts).toMatchObject({
      replaced: 1,
      renamed: 1,
      metadata_updated: 1,
      mode_changed: 1,
    });
    expect(result.changes).toHaveLength(4);
    expect(breakingOf(result, 'icon_slug_changed')).toHaveLength(0);
    expect(breakingOf(result, 'font_changed_to_svg_only')).toHaveLength(1);
  });

  it('orders changes by category: added, replaced, transformed, renamed, metadata, mode, deleted', () => {
    const result = runDiff({
      baseIcons: [
        makeBase('icon-del', { slug: 'gone', unicode: 0xe009 }),
        makeBase('icon-1', { slug: 'home' }),
        makeBase('icon-2', { slug: 'badge', unicode: 0xe003 }),
      ],
      draftIcons: [
        makeDraft('icon-add', { slug: 'add', unicode: 0xe002 }),
        makeDraft('icon-1', {
          slug: 'house',
          displayName: '房子',
          transform: transform({ scale: 110 }),
        }),
        makeDraft('icon-2', {
          slug: 'badge',
          mode: 'svg-only',
          unicode: null,
        }),
      ],
      draftDeletions: [
        {
          releaseIconId: 'release-icon-icon-del',
          slug: 'gone',
          displayName: '旧图标',
          unicode: 0xe009,
          mode: 'font',
          lastSvg: SVG_A,
          deletedByName: '乙',
          deletedAt: 1_500,
        },
      ],
    });
    const categories = result.changes.map((item) => item.category);
    expect(categories).toEqual([
      'added',
      'transformed',
      'renamed',
      'metadata_updated',
      'mode_changed',
      'deleted',
    ]);
  });
});

describe('computeReleaseDiff breaking changes', () => {
  it('reports deleted font icons but not deleted svg-only icons', () => {
    const result = runDiff({
      baseIcons: [
        makeBase('icon-font', { slug: 'home', unicode: 0xe001 }),
        makeBase('icon-svg', { slug: 'badge', mode: 'svg-only', unicode: null }),
      ],
      draftIcons: [],
      draftDeletions: [
        {
          releaseIconId: 'release-icon-icon-font',
          slug: 'home',
          displayName: '首页',
          unicode: 0xe001,
          mode: 'font',
          lastSvg: SVG_A,
          deletedByName: '乙',
          deletedAt: 7_000,
        },
      ],
    });

    const items = breakingOf(result, 'font_icon_deleted');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      iconId: 'icon-font',
      slug: 'home',
      displayName: '首页',
      oldClassName: 'icon-home',
      oldUnicode: 0xe001,
      oldUnicodeLabel: 'U+E001',
      newReference: null,
      oldClassInvalid: true,
      oldUnicodeInvalid: true,
      oldGraphicSvg: SVG_A,
    });
    expect(items[0]?.reason).toContain('home');
    expect(items[0]?.reason).toContain('icon-home');
    expect(items[0]?.suggestion).toContain('U+E001');
  });

  it('reports font to svg-only changes with SVG fallback reference', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'home', unicode: 0xe001 })],
      draftIcons: [
        makeDraft('icon-1', {
          slug: 'home',
          mode: 'svg-only',
          unicode: 0xe001,
          originalSvg: SVG_C,
        }),
      ],
    });
    const items = breakingOf(result, 'font_changed_to_svg_only');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      slug: 'home',
      oldClassName: 'icon-home',
      oldUnicode: 0xe001,
      oldUnicodeLabel: 'U+E001',
      newClassName: null,
      newReference: 'svg/home.svg',
      oldGraphicSvg: SVG_A,
      newGraphicSvg: SVG_C,
      oldClassInvalid: true,
      oldUnicodeInvalid: true,
    });
  });

  it('reports slug renames on font icons with new class and keeps Unicode valid', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'home', unicode: 0xe001 })],
      draftIcons: [
        makeDraft('icon-1', { slug: 'house', unicode: 0xe001, originalSvg: SVG_B }),
      ],
      baseFontConfig: fontConfig({ baseClass: 'iconfont', prefix: 'icon-' }),
      draftFontConfig: fontConfig({ baseClass: 'iconfont', prefix: 'icon-' }),
    });
    const items = breakingOf(result, 'icon_slug_changed');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      iconId: 'icon-1',
      slug: 'home',
      newSlug: 'house',
      oldClassName: 'icon-home',
      newClassName: 'icon-house',
      oldUnicode: 0xe001,
      newUnicode: 0xe001,
      newUnicodeLabel: 'U+E001',
      newReference: '<i class="iconfont icon-house"></i>',
      oldClassInvalid: true,
      oldUnicodeInvalid: false,
    });
    expect(items[0]?.reason).toContain('U+E001');
    expect(items[0]?.reason).toContain('不列为失效');
  });

  it('does not report slug renames for svg-only icons', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'badge', mode: 'svg-only', unicode: null })],
      draftIcons: [
        makeDraft('icon-1', { slug: 'tag', mode: 'svg-only', unicode: null }),
      ],
    });
    expect(result.breakingChanges).toEqual([]);
  });

  it('reports baseClass or prefix changes once with old and new rules', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'home' })],
      draftIcons: [makeDraft('icon-1', { slug: 'home' })],
      baseFontConfig: fontConfig({ baseClass: 'iconfont', prefix: 'icon-' }),
      draftFontConfig: fontConfig({ baseClass: 'glyph', prefix: 'glyph-' }),
    });

    const items = breakingOf(result, 'font_config_changed');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      oldBaseClass: 'iconfont',
      newBaseClass: 'glyph',
      oldPrefix: 'icon-',
      newPrefix: 'glyph-',
      oldClassRule: '<i class="iconfont icon-<slug>"></i>',
      newClassRule: '<i class="glyph glyph-<slug>"></i>',
      oldReferenceExample: '<i class="iconfont icon-home"></i>',
      newReferenceExample: '<i class="glyph glyph-home"></i>',
      newReference: '<i class="glyph glyph-home"></i>',
      oldClassInvalid: true,
      oldUnicodeInvalid: false,
    });
    expect(items[0]?.reason).toContain('基础 Class');
    expect(items[0]?.reason).toContain('图标前缀');
  });

  it('reports prefix-only changes and ignores changes when the draft has no font icons', () => {
    const prefixOnly = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [makeDraft('icon-1')],
      draftFontConfig: fontConfig({ prefix: 'ic-' }),
    });
    const prefixItems = breakingOf(prefixOnly, 'font_config_changed');
    expect(prefixItems).toHaveLength(1);
    expect(prefixItems[0]?.reason).toContain('图标前缀');
    expect(prefixItems[0]?.reason).not.toContain('基础 Class');

    const noFontDraft = runDiff({
      baseIcons: [makeBase('icon-1', { mode: 'svg-only', unicode: null })],
      draftIcons: [makeDraft('icon-1', { mode: 'svg-only', unicode: null })],
      draftFontConfig: fontConfig({ prefix: 'ic-' }),
    });
    expect(breakingOf(noFontDraft, 'font_config_changed')).toHaveLength(0);

    const formatsOnly = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [makeDraft('icon-1')],
      draftFontConfig: fontConfig({ formats: ['woff2'] }),
    });
    expect(formatsOnly.configChanges).toHaveLength(1);
    expect(breakingOf(formatsOnly, 'font_config_changed')).toHaveLength(0);
  });

  it('reports same class reassigned when a deleted icon slug is reused by a new font icon', () => {
    const result = runDiff({
      baseIcons: [
        makeBase('icon-old', {
          slug: 'home',
          displayName: '旧首页',
          unicode: 0xe001,
          originalSvg: SVG_A,
        }),
      ],
      draftIcons: [
        makeDraft('icon-new', {
          slug: 'home',
          displayName: '新首页',
          unicode: 0xe002,
          originalSvg: SVG_C,
        }),
      ],
      draftDeletions: [
        {
          releaseIconId: 'release-icon-icon-old',
          slug: 'home',
          displayName: '旧首页',
          unicode: 0xe001,
          mode: 'font',
          lastSvg: SVG_A,
          deletedByName: '乙',
          deletedAt: 7_000,
        },
      ],
    });

    expect(itemsOf(result, 'added')).toHaveLength(1);
    expect(itemsOf(result, 'deleted')).toHaveLength(1);

    const reassigned = breakingOf(result, 'class_reassigned');
    expect(reassigned).toHaveLength(1);
    expect(reassigned[0]).toMatchObject({
      iconId: 'icon-new',
      slug: 'home',
      displayName: '新首页',
      oldDisplayName: '旧首页',
      oldClassName: 'icon-home',
      newClassName: 'icon-home',
      oldUnicode: 0xe001,
      newUnicode: 0xe002,
      newUnicodeLabel: 'U+E002',
      oldGraphicSvg: SVG_A,
      newGraphicSvg: SVG_C,
      newReference: '<i class="iconfont icon-home"></i>',
      oldClassInvalid: false,
      oldUnicodeInvalid: true,
    });
    expect(reassigned[0]?.reason).toContain('另一枚图标');
    expect(breakingOf(result, 'font_icon_deleted')).toHaveLength(1);
  });

  it('reports same class reassigned with old Unicode still valid when the original icon was renamed', () => {
    const result = runDiff({
      baseIcons: [
        makeBase('icon-old', { slug: 'home', displayName: '首页', unicode: 0xe001 }),
      ],
      draftIcons: [
        makeDraft('icon-old', {
          slug: 'house',
          displayName: '房子',
          unicode: 0xe001,
          originalSvg: SVG_B,
        }),
        makeDraft('icon-new', {
          slug: 'home',
          displayName: '新首页',
          unicode: 0xe002,
          originalSvg: SVG_C,
        }),
      ],
    });

    const renamed = breakingOf(result, 'icon_slug_changed');
    expect(renamed).toHaveLength(1);
    expect(renamed[0]).toMatchObject({ slug: 'home', newSlug: 'house' });

    const reassigned = breakingOf(result, 'class_reassigned');
    expect(reassigned).toHaveLength(1);
    expect(reassigned[0]).toMatchObject({
      iconId: 'icon-new',
      oldClassName: 'icon-home',
      newClassName: 'icon-home',
      oldUnicode: 0xe001,
      newUnicode: 0xe002,
      oldClassInvalid: false,
      oldUnicodeInvalid: false,
    });
    expect(reassigned[0]?.reason).toContain('house');
    expect(reassigned[0]?.reason).toContain('仍有效');
  });

  it('does not report same class reassigned when the same icon keeps its slug', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-1', { slug: 'home' })],
      draftIcons: [makeDraft('icon-1', { slug: 'home' })],
    });
    expect(result.breakingChanges).toEqual([]);
  });

  it('does not report reassignment when the slug is reused by an svg-only icon', () => {
    const result = runDiff({
      baseIcons: [makeBase('icon-old', { slug: 'home', mode: 'font', unicode: 0xe001 })],
      draftIcons: [
        makeDraft('icon-new', {
          slug: 'home',
          mode: 'svg-only',
          unicode: null,
          originalSvg: SVG_C,
        }),
      ],
    });
    expect(breakingOf(result, 'class_reassigned')).toHaveLength(0);
    expect(breakingOf(result, 'font_icon_deleted')).toHaveLength(1);
  });

  it('does not treat graphic replacement or transform changes as breaking changes', () => {
    const replaced = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [
        makeDraft('icon-1', { graphicHash: 'hash-b', originalSvg: SVG_B }),
      ],
    });
    expect(replaced.hasBreakingChanges).toBe(false);

    const transformed = runDiff({
      baseIcons: [makeBase('icon-1')],
      draftIcons: [makeDraft('icon-1', { transform: transform({ scale: 130 }) })],
    });
    expect(transformed.hasBreakingChanges).toBe(false);
  });

  it('uses draft font config for new class names in slug rename and repoint rules', () => {
    const result = runDiff({
      baseIcons: [
        makeBase('icon-old', { slug: 'home', unicode: 0xe001 }),
        makeBase('icon-other', { slug: 'user', unicode: 0xe002 }),
      ],
      draftIcons: [
        makeDraft('icon-old', { slug: 'house', unicode: 0xe001 }),
        makeDraft('icon-new', { slug: 'home', unicode: 0xe003 }),
        makeDraft('icon-other', { slug: 'user', unicode: 0xe002 }),
      ],
      baseFontConfig: fontConfig({ baseClass: 'iconfont', prefix: 'icon-' }),
      draftFontConfig: fontConfig({ baseClass: 'glyph', prefix: 'g-' }),
    });

    const rename = breakingOf(result, 'icon_slug_changed')[0]!;
    expect(rename.oldClassName).toBe('icon-home');
    expect(rename.newClassName).toBe('g-house');
    expect(rename.newReference).toBe('<i class="glyph g-house"></i>');

    const reassigned = breakingOf(result, 'class_reassigned')[0]!;
    expect(reassigned.oldClassName).toBe('icon-home');
    expect(reassigned.newClassName).toBe('g-home');
    expect(reassigned.newReference).toBe('<i class="glyph g-home"></i>');
  });
});

describe('release version validation and recommendation', () => {
  it('accepts safe version strings and rejects invalid ones', () => {
    expect(releaseVersionSchema.parse(' v2 ')).toBe('v2');
    expect(releaseVersionSchema.parse('2.5.0')).toBe('2.5.0');
    expect(releaseVersionSchema.parse('spring')).toBe('spring');
    expect(releaseVersionSchema.parse('v1.0.0-beta_1')).toBe('v1.0.0-beta_1');
    expect(releaseVersionSchema.safeParse('').success).toBe(false);
    expect(releaseVersionSchema.safeParse('   ').success).toBe(false);
    expect(releaseVersionSchema.safeParse('v 2').success).toBe(false);
    expect(releaseVersionSchema.safeParse('v2/3').success).toBe(false);
    expect(releaseVersionSchema.safeParse('版本2').success).toBe(false);
    expect(releaseVersionSchema.safeParse('v\n2').success).toBe(false);
    expect(releaseVersionSchema.safeParse('-v2').success).toBe(false);
    expect(releaseVersionSchema.safeParse('a'.repeat(65)).success).toBe(false);
  });

  it('validates uniqueness against existing versions', () => {
    expect(validateReleaseVersion('v2', ['v1'])).toEqual({
      ok: true,
      version: 'v2',
      conflict: false,
      errorCode: null,
      message: null,
    });

    const duplicate = validateReleaseVersion(' v1 ', ['v1', 'v2']);
    expect(duplicate.ok).toBe(false);
    expect(duplicate.conflict).toBe(true);
    expect(duplicate.version).toBe('v1');
    expect(duplicate.errorCode).toBe(RELEASE_VERSION_CONFLICT_CODE);
    expect(duplicate.message).toContain('v1');

    const invalid = validateReleaseVersion('bad/version', []);
    expect(invalid.ok).toBe(false);
    expect(invalid.conflict).toBe(false);
    expect(invalid.errorCode).toBe('VALIDATION_ERROR');
    expect(invalid.message).toBeTruthy();
  });

  it('recommends v1 for the first release', () => {
    const recommended = recommendNextVersion({
      releaseCount: 0,
      lastVersion: null,
      existingVersions: [],
    });
    expect(recommended).toEqual({
      version: 'v1',
      source: 'first_release',
      nextSeqNo: 1,
      conflict: false,
      errorCode: null,
      message: null,
    });
  });

  it('increments the last numeric segment while preserving prefix and earlier segments', () => {
    expect(
      recommendNextVersion({ releaseCount: 1, lastVersion: 'v1', existingVersions: ['v1'] }),
    ).toMatchObject({ version: 'v2', source: 'incremented', nextSeqNo: 2, conflict: false });

    expect(
      recommendNextVersion({ releaseCount: 9, lastVersion: 'v9', existingVersions: ['v9'] }),
    ).toMatchObject({ version: 'v10', source: 'incremented', nextSeqNo: 10, conflict: false });

    expect(
      recommendNextVersion({ releaseCount: 2, lastVersion: '2.5.0', existingVersions: ['v1', '2.5.0'] }),
    ).toMatchObject({ version: '2.5.1', source: 'incremented', nextSeqNo: 3, conflict: false });

    expect(
      recommendNextVersion({ releaseCount: 3, lastVersion: 'release-1.2.3', existingVersions: [] }),
    ).toMatchObject({ version: 'release-1.2.4', source: 'incremented', conflict: false });

    expect(
      recommendNextVersion({ releaseCount: 1, lastVersion: '9', existingVersions: ['9'] }),
    ).toMatchObject({ version: '10', source: 'incremented', conflict: false });

    expect(
      recommendNextVersion({ releaseCount: 1, lastVersion: 'v009', existingVersions: ['v009'] }),
    ).toMatchObject({ version: 'v10', source: 'incremented', conflict: false });
  });

  it('handles large numeric suffixes beyond safe integer range', () => {
    expect(
      recommendNextVersion({
        releaseCount: 1,
        lastVersion: 'v9007199254740993',
        existingVersions: [],
      }),
    ).toMatchObject({ version: 'v9007199254740994', source: 'incremented', conflict: false });
  });

  it('falls back to release sequence numbering when the last version is unrecognized', () => {
    expect(
      recommendNextVersion({
        releaseCount: 2,
        lastVersion: 'spring',
        existingVersions: ['v1', 'spring'],
      }),
    ).toMatchObject({ version: 'v3', source: 'fallback', nextSeqNo: 3, conflict: false });

    expect(
      recommendNextVersion({
        releaseCount: 2,
        lastVersion: 'spring',
        lastSeqNo: 5,
        existingVersions: ['v1', 'spring'],
      }),
    ).toMatchObject({ version: 'v6', source: 'fallback', nextSeqNo: 6, conflict: false });

    expect(
      recommendNextVersion({ releaseCount: 1, lastVersion: '', existingVersions: ['v1'] }),
    ).toMatchObject({ version: 'v2', source: 'fallback', conflict: false });
  });

  it('flags conflicts when the recommended version is already used', () => {
    const result = recommendNextVersion({
      releaseCount: 2,
      lastVersion: 'spring',
      existingVersions: ['v3', 'spring'],
    });
    expect(result).toMatchObject({
      version: 'v3',
      source: 'fallback',
      nextSeqNo: 3,
      conflict: true,
      errorCode: 'VERSION_ALREADY_EXISTS',
    });
    expect(result.message).toContain('v3');
  });

  it('flags invalid generated candidates such as versions exceeding the length limit', () => {
    const result = recommendNextVersion({
      releaseCount: 1,
      lastVersion: `v${'9'.repeat(64)}`,
      existingVersions: [],
    });
    expect(result.source).toBe('incremented');
    expect(result.conflict).toBe(false);
    expect(result.errorCode).toBe('VALIDATION_ERROR');
    expect(result.message).toBeTruthy();
  });

  it('throws on invalid release counters', () => {
    expect(() => recommendNextVersion({ releaseCount: -1 })).toThrow(RangeError);
    expect(() => recommendNextVersion({ releaseCount: 1.5 })).toThrow(RangeError);
    expect(() =>
      recommendNextVersion({ releaseCount: 1, lastSeqNo: -1 }),
    ).toThrow(RangeError);
  });
});
