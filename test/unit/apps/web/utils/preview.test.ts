import { DEFAULT_TRANSFORM, type FontConfig, type IconItem, type IconTransform } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import {
  applyTransformToSvgSource,
  buildFontFaceCss,
  formatTransformSummary,
  getDrawerPreview,
  getIconPreview,
  isDefaultTransform,
  isSameTransform,
} from '@src/web/utils/preview';

const SINGLE_SVG =
  '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M2 2 L10 2 L10 10 L2 10 Z" fill="#FF0000"/></svg>';
const MULTI_SVG =
  '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M1 1 L4 1 L4 4 L1 4 Z" fill="#FF0000"/><path d="M12 12 L18 12 L18 18 L12 18 Z" fill="#0000FF"/></svg>';
const MONO_SVG =
  '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M1 1 L4 1 L4 4 L1 4 Z" fill="currentColor"/></svg>';

function makeIcon(overrides: Partial<IconItem> = {}): IconItem {
  return {
    id: 'i1',
    projectId: 'p1',
    groupId: null,
    slug: 'home',
    displayName: '首页',
    keywords: [],
    mode: 'font',
    unicode: 0xe001,
    isMulticolor: false,
    originalSvg: SINGLE_SVG,
    monochromeSvg: null,
    monochromeStale: false,
    transform: { ...DEFAULT_TRANSFORM },
    sourceMeta: { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' },
    version: 1,
    updatedBy: null,
    updatedByName: '管理员',
    updatedAt: 1000,
    createdAt: 1000,
    ...overrides,
  };
}

describe('preview transform helpers', () => {
  it('returns original source for the default transform', () => {
    expect(applyTransformToSvgSource(SINGLE_SVG, DEFAULT_TRANSFORM)).toBe(SINGLE_SVG);
  });

  it('wraps root content in a matrix group for non-default transforms', () => {
    const transform: IconTransform = {
      scale: 120,
      offsetX: 10,
      offsetY: -5,
      rotate: 90,
      flipH: true,
      flipV: false,
    };
    const output = applyTransformToSvgSource(SINGLE_SVG, transform);
    expect(output).toContain('<g transform="matrix(');
    expect(output).toContain('#FF0000');
    expect(output).toContain('viewBox="0 0 24 24"');
  });

  it('compares and summarizes transforms', () => {
    expect(isDefaultTransform({ ...DEFAULT_TRANSFORM })).toBe(true);
    expect(isSameTransform({ ...DEFAULT_TRANSFORM }, { ...DEFAULT_TRANSFORM })).toBe(true);
    expect(
      isSameTransform(
        { ...DEFAULT_TRANSFORM, scale: 110 },
        { ...DEFAULT_TRANSFORM, scale: 100 },
      ),
    ).toBe(false);
    expect(
      formatTransformSummary({
        ...DEFAULT_TRANSFORM,
        scale: 120,
        offsetX: 5,
        offsetY: -3,
        rotate: 180,
        flipH: true,
      }),
    ).toContain('120%');
    expect(
      formatTransformSummary({ ...DEFAULT_TRANSFORM, flipV: true }),
    ).toContain('翻转 V');
  });
});

describe('icon preview selection', () => {
  it('uses original colors for svg-only icons and currentColor for font icons', () => {
    const fontIcon = makeIcon();
    expect(getIconPreview(fontIcon)).toMatchObject({
      preserveColor: false,
      svg: SINGLE_SVG,
    });

    const svgOnly = makeIcon({ mode: 'svg-only', unicode: null, isMulticolor: true, originalSvg: MULTI_SVG });
    expect(getIconPreview(svgOnly)).toMatchObject({
      preserveColor: true,
      svg: MULTI_SVG,
    });
  });

  it('uses confirmed monochrome result for multicolor font icons', () => {
    const icon = makeIcon({
      mode: 'font',
      isMulticolor: true,
      originalSvg: MULTI_SVG,
      monochromeSvg: MONO_SVG,
    });
    expect(getIconPreview(icon)).toMatchObject({
      preserveColor: false,
      svg: MONO_SVG,
    });
    expect(getDrawerPreview(icon, icon.transform, 'original')).toMatchObject({
      preserveColor: true,
      svg: MULTI_SVG,
    });
    expect(getIconPreview(makeIcon({ isMulticolor: true, monochromeSvg: MONO_SVG }))).toMatchObject({
      preserveColor: false,
    });
  });

  it('applies draft transform only to adjusted drawer view', () => {
    const icon = makeIcon();
    const draft = { ...DEFAULT_TRANSFORM, scale: 130 };
    const adjusted = getDrawerPreview(icon, draft, 'font');
    expect(adjusted.svg).toContain('<g transform="matrix(');
    expect(adjusted.preserveColor).toBe(false);
    const original = getDrawerPreview(icon, draft, 'original');
    expect(original.svg).toBe(SINGLE_SVG);
    expect(original.preserveColor).toBe(true);
  });
});

describe('buildFontFaceCss', () => {
  const config: FontConfig = {
    fontName: 'MyIcons',
    baseClass: 'my-icons',
    prefix: 'mi-',
    fontDir: 'assets/fonts/',
    fileName: 'my-icons',
    formats: ['woff2', 'ttf'],
  };

  it('renders @font-face sources only for selected formats in canonical order', () => {
    const css = buildFontFaceCss(config, {
      hasFontIcons: true,
      sampleSlug: 'home',
      sampleUnicode: 0xe001,
    });
    expect(css).toContain('font-family: "MyIcons";');
    expect(css).toContain('url("assets/fonts/my-icons.woff2") format("woff2")');
    expect(css).toContain('url("assets/fonts/my-icons.ttf") format("truetype")');
    expect(css).not.toContain('my-icons.woff"');
    expect(css.indexOf('woff2')).toBeLessThan(css.indexOf('truetype'));
    expect(css).toContain('.my-icons { font-family: "MyIcons" !important; }');
    expect(css).toContain('.mi-home::before { content: "\\e001"; }');
    expect(css).toContain('<i class="my-icons mi-home"></i>');
  });

  it('normalizes missing trailing slash and comments when no formats are selected', () => {
    expect(
      buildFontFaceCss(
        { ...config, fontDir: 'fonts', formats: [] },
        { hasFontIcons: true },
      ),
    ).toContain('请至少选择一种输出字体格式');
    expect(
      buildFontFaceCss(
        { ...config, fontDir: '' },
        { hasFontIcons: true },
      ),
    ).toContain('url("my-icons.woff2")');
  });

  it('returns only a comment for all-svg-only projects', () => {
    const css = buildFontFaceCss(config, { hasFontIcons: false });
    expect(css).toContain('不生成字体文件与字体 CSS');
    expect(css).not.toContain('@font-face');
  });
});
