import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONT_CONFIG,
  DEFAULT_TRANSFORM,
  transformToSvgAttribute,
  type FontConfig,
  type FontFormat,
} from '@rinova/shared';
import { strFromU8, unzipSync } from 'fflate';
import {
  FontCompilerError,
  buildFontCss,
  compileFontFiles,
  compileReleaseArtifacts,
  prepareFontGlyph,
} from '@src/font-compiler/index.js';
import type { CompileReleaseInput, ReleaseIconSnapshot } from '@src/font-compiler/types.js';

const HOME_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 3h18v18H3z" fill="#111111"/></svg>';
const STROKE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 12h16" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round"/></svg>';
const MULTICOLOR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><rect x="2" y="2" width="20" height="20" fill="url(#g)"/></svg>';
const MONOCHROME_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" fill="currentColor"/></svg>';

const PROJECT = { id: 'proj-1', name: '管理后台', slug: 'admin-console' };
const GENERATED_AT = 1700000000000;

function makeConfig(overrides: Partial<FontConfig> = {}): FontConfig {
  return {
    fontName: DEFAULT_FONT_CONFIG.fontName,
    baseClass: DEFAULT_FONT_CONFIG.baseClass,
    prefix: DEFAULT_FONT_CONFIG.prefix,
    fontDir: DEFAULT_FONT_CONFIG.fontDir,
    fileName: DEFAULT_FONT_CONFIG.fileName,
    formats: [...DEFAULT_FONT_CONFIG.formats] as FontFormat[],
    ...overrides,
  };
}

function makeIcon(overrides: Partial<ReleaseIconSnapshot> = {}): ReleaseIconSnapshot {
  return {
    id: 'icon-1',
    slug: 'home',
    displayName: '首页',
    keywords: ['导航'],
    mode: 'font',
    unicode: 0xe001,
    isMulticolor: false,
    originalSvg: HOME_SVG,
    monochromeSvg: null,
    monochromeStale: false,
    transform: { ...DEFAULT_TRANSFORM },
    sourceMeta: { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' },
    ...overrides,
  };
}

function makeMulticolorSvgOnly(overrides: Partial<ReleaseIconSnapshot> = {}): ReleaseIconSnapshot {
  return makeIcon({
    id: 'icon-2',
    slug: 'brand-badge',
    displayName: '品牌徽标',
    keywords: ['品牌'],
    mode: 'svg-only',
    unicode: null,
    isMulticolor: true,
    originalSvg: MULTICOLOR_SVG,
    monochromeSvg: null,
    sourceMeta: {
      kind: 'iconify',
      sourceName: 'Test Icons',
      collectionName: 'test',
      originalId: 'badge',
      author: 'Tester',
      license: 'MIT',
      licenseUrl: 'https://example.com/mit',
      sourceUrl: 'https://example.com/badge',
    },
    ...overrides,
  });
}

function makeInput(overrides: Partial<CompileReleaseInput> = {}): CompileReleaseInput {
  return {
    project: PROJECT,
    version: 'v2',
    fontConfig: makeConfig(),
    icons: [makeIcon(), makeMulticolorSvgOnly()],
    generatedAt: GENERATED_AT,
    ...overrides,
  };
}

async function captureFailure(input: CompileReleaseInput): Promise<FontCompilerError> {
  try {
    await compileReleaseArtifacts(input);
  } catch (error) {
    expect(error).toBeInstanceOf(FontCompilerError);
    return error as FontCompilerError;
  }
  throw new Error('预期编译失败，但编译成功');
}

function magic(bytes: Uint8Array, length = 4): string {
  return String.fromCharCode(...bytes.slice(0, length));
}

describe('compileReleaseArtifacts', () => {
  it('compiles fonts, CSS, svgs, manifest, demo, licenses and zip with default config', async () => {
    const home = makeIcon();
    const badge = makeMulticolorSvgOnly();
    const result = await compileReleaseArtifacts(makeInput({ icons: [home, badge] }));

    expect(result.zipFileName).toBe('admin-console-v2.zip');
    expect(result.hasFontIcons).toBe(true);
    expect(result.cssPath).toBe('iconfont.css');
    expect(result.fontFiles).toEqual([
      'fonts/iconfont.woff2',
      'fonts/iconfont.woff',
      'fonts/iconfont.ttf',
    ]);
    expect(result.filePaths).toEqual([
      'fonts/iconfont.woff2',
      'fonts/iconfont.woff',
      'fonts/iconfont.ttf',
      'iconfont.css',
      'svg/home.svg',
      'svg/brand-badge.svg',
      'manifest.json',
      'demo.html',
      'THIRD_PARTY_LICENSES.txt',
    ]);

    const woff2 = result.files['fonts/iconfont.woff2']!;
    const woff = result.files['fonts/iconfont.woff']!;
    const ttf = result.files['fonts/iconfont.ttf']!;
    expect(woff2.length).toBeGreaterThan(100);
    expect(woff.length).toBeGreaterThan(100);
    expect(ttf.length).toBeGreaterThan(500);
    expect(magic(woff2)).toBe('wOF2');
    expect(magic(woff)).toBe('wOFF');
    expect(Array.from(ttf.slice(0, 4))).toEqual([0, 1, 0, 0]);

    const unzipped = unzipSync(result.zip);
    expect(Object.keys(unzipped).sort()).toEqual([...result.filePaths].sort());
    for (const path of result.filePaths) {
      expect(Array.from(unzipped[path]!)).toEqual(Array.from(result.files[path]!));
    }

    const css = strFromU8(result.files['iconfont.css']!);
    expect(css).toContain('@font-face {');
    expect(css).toContain('font-family: "iconfont";');
    expect(css).toContain('url("fonts/iconfont.woff2") format("woff2")');
    expect(css).toContain('url("fonts/iconfont.woff") format("woff")');
    expect(css).toContain('url("fonts/iconfont.ttf") format("truetype")');
    expect(css.indexOf('iconfont.woff2')).toBeLessThan(css.indexOf('iconfont.woff"'));
    expect(css.indexOf('iconfont.woff"')).toBeLessThan(css.indexOf('iconfont.ttf'));
    expect(css).toContain('.iconfont {');
    expect(css).toContain('.icon-home::before { content: "\\e001"; }');
    expect(css).not.toContain('brand-badge');

    expect(strFromU8(result.files['svg/home.svg']!)).toBe(HOME_SVG);
    const badgeSvg = strFromU8(result.files['svg/brand-badge.svg']!);
    expect(badgeSvg).toContain('linearGradient');
    expect(badgeSvg).toContain('fill="url(#g)"');

    const manifest = JSON.parse(strFromU8(result.files['manifest.json']!));
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.generator).toBe('rinova-iconfont');
    expect(manifest.project).toEqual(PROJECT);
    expect(manifest.version).toBe('v2');
    expect(manifest.hasFontIcons).toBe(true);
    expect(manifest.fontConfig).toEqual({
      ...makeConfig(),
      cssPath: 'iconfont.css',
      fontFiles: ['fonts/iconfont.woff2', 'fonts/iconfont.woff', 'fonts/iconfont.ttf'],
    });
    expect(manifest.icons).toHaveLength(2);
    expect(manifest.icons[0]).toMatchObject({
      slug: 'home',
      displayName: '首页',
      keywords: ['导航'],
      mode: 'font',
      svgPath: 'svg/home.svg',
      className: 'icon-home',
      unicode: 0xe001,
      unicodeLabel: 'U+E001',
      isMulticolor: false,
      source: home.sourceMeta,
    });
    expect(manifest.icons[1]).toMatchObject({
      slug: 'brand-badge',
      displayName: '品牌徽标',
      mode: 'svg-only',
      svgPath: 'svg/brand-badge.svg',
      className: null,
      unicode: null,
      unicodeLabel: null,
    });

    const demo = strFromU8(result.files['demo.html']!);
    expect(demo).toContain('管理后台');
    expect(demo).toContain('./iconfont.css');
    expect(demo).toContain('iconfont icon-home');
    expect(demo).toContain('./svg/home.svg');
    expect(demo).toContain('./svg/brand-badge.svg');
    expect(demo).not.toContain('icon-brand-badge');
    expect(demo).not.toContain('https://');
    expect(demo).not.toContain('http://');
    expect(demo).not.toContain('<script');

    const licenses = strFromU8(result.files['THIRD_PARTY_LICENSES.txt']!);
    expect(licenses).toContain('admin-console');
    expect(licenses).toContain('v2');
    expect(licenses).toContain('MIT');
    expect(licenses).toContain('Tester');
    expect(licenses).toContain('badge');
    expect(licenses).toContain('团队自有');
  });

  it('respects selected formats, custom font directory and file name', async () => {
    const config = makeConfig({
      fontName: 'Admin Icons',
      baseClass: 'admin-icon',
      prefix: 'adm-',
      fontDir: 'assets/fonts',
      fileName: 'admin-icons',
      formats: ['woff2'],
    });
    const result = await compileReleaseArtifacts(makeInput({ fontConfig: config }));

    expect(result.fontFiles).toEqual(['assets/fonts/admin-icons.woff2']);
    expect(result.cssPath).toBe('admin-icons.css');
    expect(result.files['assets/fonts/admin-icons.woff2']).toBeDefined();
    expect(result.files['assets/fonts/admin-icons.woff']).toBeUndefined();
    expect(result.files['assets/fonts/admin-icons.ttf']).toBeUndefined();
    expect(result.filePaths).not.toContain('fonts/iconfont.woff2');

    const css = strFromU8(result.files['admin-icons.css']!);
    expect(css).toContain('font-family: "Admin Icons";');
    expect(css).toContain('url("assets/fonts/admin-icons.woff2") format("woff2")');
    expect(css).not.toContain('admin-icons.woff"');
    expect(css).not.toContain('admin-icons.ttf');
    expect(css).not.toContain('format("woff")');
    expect(css).not.toContain('truetype');
    expect(css).toContain('.admin-icon {');
    expect(css).toContain('.adm-home::before { content: "\\e001"; }');

    const manifest = JSON.parse(strFromU8(result.files['manifest.json']!));
    expect(manifest.fontConfig).toMatchObject({
      fontDir: 'assets/fonts/',
      fileName: 'admin-icons',
      formats: ['woff2'],
      cssPath: 'admin-icons.css',
      fontFiles: ['assets/fonts/admin-icons.woff2'],
    });
    expect(manifest.icons[0].className).toBe('adm-home');
  });

  it('supports empty font directory and ttf-only output at package root', async () => {
    const config = makeConfig({ fontDir: '', fileName: 'rootfont', formats: ['ttf'] });
    const result = await compileReleaseArtifacts(makeInput({ fontConfig: config }));
    expect(result.fontFiles).toEqual(['rootfont.ttf']);
    expect(result.files['rootfont.ttf']).toBeDefined();
    const css = strFromU8(result.files['rootfont.css']!);
    expect(css).toContain('url("rootfont.ttf") format("truetype")');
    expect(css).not.toContain('woff');
    const manifest = JSON.parse(strFromU8(result.files['manifest.json']!));
    expect(manifest.fontConfig.fontDir).toBe('');
    expect(manifest.fontConfig.fontFiles).toEqual(['rootfont.ttf']);
  });

  it('short-circuits svg-only projects without fonts or font CSS', async () => {
    const badge = makeMulticolorSvgOnly({ unicode: 0xe009 });
    const result = await compileReleaseArtifacts(
      makeInput({ fontConfig: makeConfig({ formats: [] }), icons: [badge] }),
    );

    expect(result.hasFontIcons).toBe(false);
    expect(result.fontFiles).toEqual([]);
    expect(result.cssPath).toBeNull();
    expect(result.filePaths).toEqual([
      'svg/brand-badge.svg',
      'manifest.json',
      'demo.html',
      'THIRD_PARTY_LICENSES.txt',
    ]);
    expect(result.files['iconfont.css']).toBeUndefined();
    expect(Object.keys(result.files).some((path) => path.startsWith('fonts/'))).toBe(false);

    const manifest = JSON.parse(strFromU8(result.files['manifest.json']!));
    expect(manifest.hasFontIcons).toBe(false);
    expect(manifest.fontConfig.formats).toEqual([]);
    expect(manifest.fontConfig.cssPath).toBeNull();
    expect(manifest.fontConfig.fontFiles).toEqual([]);
    expect(manifest.icons[0]).toMatchObject({
      slug: 'brand-badge',
      mode: 'svg-only',
      className: null,
      unicode: null,
      unicodeLabel: null,
    });

    const demo = strFromU8(result.files['demo.html']!);
    expect(demo).not.toContain('<link rel="stylesheet"');
    expect(demo).toContain('./svg/brand-badge.svg');
    expect(demo).toContain('仅 SVG');

    const configured = await compileReleaseArtifacts(
      makeInput({ fontConfig: makeConfig(), icons: [badge] }),
    );
    expect(configured.hasFontIcons).toBe(false);
    expect(configured.fontFiles).toEqual([]);
    expect(configured.cssPath).toBeNull();
    expect(configured.files['iconfont.css']).toBeUndefined();
    expect(configured.filePaths).toEqual([
      'svg/brand-badge.svg',
      'manifest.json',
      'demo.html',
      'THIRD_PARTY_LICENSES.txt',
    ]);
  });

  it('keeps original multicolor svg in zip while font glyph uses confirmed monochrome result', async () => {
    const badge = makeIcon({
      id: 'icon-badge',
      slug: 'brand-badge',
      displayName: '品牌徽标',
      keywords: ['品牌'],
      mode: 'font',
      unicode: 0xe002,
      isMulticolor: true,
      originalSvg: MULTICOLOR_SVG,
      monochromeSvg: MONOCHROME_SVG,
    });
    const result = await compileReleaseArtifacts(makeInput({ icons: [makeIcon(), badge] }));

    const badgeSvg = strFromU8(result.files['svg/brand-badge.svg']!);
    expect(badgeSvg).toContain('linearGradient');
    expect(badgeSvg).toContain('fill="url(#g)"');
    expect(badgeSvg).not.toContain('currentColor');

    const css = strFromU8(result.files['iconfont.css']!);
    expect(css).toContain('.icon-home::before { content: "\\e001"; }');
    expect(css).toContain('.icon-brand-badge::before { content: "\\e002"; }');

    const manifest = JSON.parse(strFromU8(result.files['manifest.json']!));
    expect(manifest.icons[1]).toMatchObject({
      slug: 'brand-badge',
      mode: 'font',
      svgPath: 'svg/brand-badge.svg',
      className: 'icon-brand-badge',
      unicode: 0xe002,
      unicodeLabel: 'U+E002',
      isMulticolor: true,
    });

    const demo = strFromU8(result.files['demo.html']!);
    expect(demo).toContain('iconfont icon-brand-badge');
    expect(demo).toContain('./svg/brand-badge.svg');
  });

  it('reports multicolor font icons without confirmed monochrome result', async () => {
    const problem = makeIcon({
      id: 'icon-badge',
      slug: 'brand-badge',
      mode: 'font',
      unicode: 0xe002,
      isMulticolor: true,
      originalSvg: MULTICOLOR_SVG,
      monochromeSvg: null,
    });
    const error = await captureFailure(makeInput({ icons: [makeIcon(), problem] }));
    expect(error.code).toBe('ICON_COMPILE_FAILED');
    expect(error.failures).toHaveLength(1);
    expect(error.failures[0]).toMatchObject({ iconId: 'icon-badge', slug: 'brand-badge' });
    expect(error.failures[0]!.reason).toContain('单色');
  });

  it('reports stale monochrome conversion results', async () => {
    const problem = makeIcon({
      id: 'icon-badge',
      slug: 'brand-badge',
      mode: 'font',
      unicode: 0xe002,
      isMulticolor: true,
      originalSvg: MULTICOLOR_SVG,
      monochromeSvg: MONOCHROME_SVG,
      monochromeStale: true,
    });
    const error = await captureFailure(makeInput({ icons: [problem] }));
    expect(error.code).toBe('ICON_COMPILE_FAILED');
    expect(error.failures).toHaveLength(1);
    expect(error.failures[0]!.reason).toContain('过期');
  });

  it('collects precise failures with iconId, slug and reason for each failing icon', async () => {
    const noUnicode = makeIcon({ id: 'icon-nocode', slug: 'no-code', unicode: null });
    const broken = makeIcon({
      id: 'icon-broken',
      slug: 'broken',
      unicode: 0xe003,
      originalSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    });
    const error = await captureFailure(makeInput({ icons: [makeIcon(), noUnicode, broken] }));
    expect(error.code).toBe('ICON_COMPILE_FAILED');
    expect(error.failures.map((item) => [item.iconId, item.slug])).toEqual([
      ['icon-nocode', 'no-code'],
      ['icon-broken', 'broken'],
    ]);
    expect(error.failures[0]!.reason).toContain('Unicode');
    expect(error.failures[1]!.reason).toContain('SVG 缺少有效的 viewBox');
  });

  it('reports duplicate slugs and duplicate unicode code points', async () => {
    const duplicate = makeIcon({ id: 'icon-dup', slug: 'home', unicode: 0xe001 });
    const error = await captureFailure(makeInput({ icons: [makeIcon(), duplicate] }));
    expect(error.failures).toHaveLength(1);
    expect(error.failures[0]).toMatchObject({ iconId: 'icon-dup', slug: 'home' });
    expect(error.failures[0]!.reason).toContain('英文标识');
    expect(error.failures[0]!.reason).toContain('Unicode');
  });

  it('rejects invalid font config and empty formats when font icons exist', async () => {
    await expect(
      compileReleaseArtifacts(
        makeInput({ fontConfig: makeConfig({ formats: [] }), icons: [makeIcon()] }),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_FONT_CONFIG', failures: [] });
    await expect(
      compileReleaseArtifacts(makeInput({ fontConfig: makeConfig({ fontDir: '../fonts' }) })),
    ).rejects.toMatchObject({ code: 'INVALID_FONT_CONFIG', failures: [] });
    await expect(
      compileReleaseArtifacts(
        makeInput({ fontConfig: makeConfig({ fontDir: 'https://cdn.example.com/fonts' }) }),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_FONT_CONFIG', failures: [] });
    await expect(
      compileReleaseArtifacts(makeInput({ fontConfig: makeConfig({ formats: ['eot' as FontFormat] }) })),
    ).rejects.toMatchObject({ code: 'INVALID_FONT_CONFIG', failures: [] });
  });

  it('bakes saved transform into exported svg while preserving original colors', async () => {
    const transform = { ...DEFAULT_TRANSFORM, scale: 120 };
    const home = makeIcon({ transform });
    const badge = makeMulticolorSvgOnly({ transform: { ...DEFAULT_TRANSFORM, rotate: 90 as const } });
    const result = await compileReleaseArtifacts(makeInput({ icons: [home, badge] }));

    const homeSvg = strFromU8(result.files['svg/home.svg']!);
    expect(homeSvg).toContain('transform="matrix(');
    expect(homeSvg).toContain(transformToSvgAttribute('0 0 24 24', transform));
    expect(homeSvg).toContain('fill="#111111"');

    const badgeSvg = strFromU8(result.files['svg/brand-badge.svg']!);
    expect(badgeSvg).toContain('transform="matrix(');
    expect(badgeSvg).toContain('linearGradient');
    expect(badgeSvg).toContain('fill="url(#g)"');
  });
});

describe('prepareFontGlyph', () => {
  it('uses confirmed monochrome SVG for multicolor font icons and normalizes to 1000 UPM', async () => {
    const icon = makeIcon({
      slug: 'brand-badge',
      isMulticolor: true,
      originalSvg: MULTICOLOR_SVG,
      monochromeSvg: MONOCHROME_SVG,
    });
    const glyph = await prepareFontGlyph(icon);
    expect(glyph.source).toBe('monochrome');
    expect(glyph.viewBox).toBe('0 0 1000 1000');
    expect(glyph.unicode).toBe(0xe001);
    expect(glyph.svg).toContain('viewBox="0 0 1000 1000"');
    expect(glyph.svg).toContain('<path');
    expect(glyph.svg).toContain('fill="currentColor"');
    expect(glyph.svg).not.toContain('linearGradient');
    expect(glyph.svg).not.toContain('url(#g)');
  });

  it('converts strokes to filled absolute paths', async () => {
    const glyph = await prepareFontGlyph(makeIcon({ slug: 'stroke', originalSvg: STROKE_SVG }));
    expect(glyph.source).toBe('original');
    expect(glyph.svg).toContain('<path');
    expect(glyph.svg).not.toContain('stroke=');
    expect(glyph.svg).not.toContain('<line');
    expect(glyph.svg).toContain('viewBox="0 0 1000 1000"');
    expect(glyph.svg).toContain('matrix(');
  });

  it('applies saved transform before outlining and normalization', async () => {
    const base = await prepareFontGlyph(makeIcon());
    const moved = await prepareFontGlyph(
      makeIcon({
        transform: {
          ...DEFAULT_TRANSFORM,
          scale: 120,
          offsetX: 10,
          offsetY: -5,
          rotate: 90,
          flipH: true,
        },
      }),
    );
    expect(moved.svg).not.toBe(base.svg);
    expect(moved.svg).toContain('viewBox="0 0 1000 1000"');
    expect(moved.svg).toContain('<path');
  });
});

describe('compileFontFiles', () => {
  it('short-circuits svg-only inputs and allows empty formats', async () => {
    const badge = makeMulticolorSvgOnly();
    const result = await compileFontFiles({
      fontConfig: makeConfig({ formats: [] }),
      icons: [badge],
      generatedAt: GENERATED_AT,
    });
    expect(result.hasFontIcons).toBe(false);
    expect(result.files).toEqual({});
    expect(result.css).toBeNull();
    expect(result.cssPath).toBeNull();
    expect(result.svgFont).toBeNull();
    expect(result.ttf).toBeNull();
  });

  it('builds SVG font metadata and selected binaries', async () => {
    const result = await compileFontFiles({
      fontConfig: makeConfig(),
      icons: [makeIcon(), makeMulticolorSvgOnly()],
      generatedAt: GENERATED_AT,
    });
    expect(result.hasFontIcons).toBe(true);
    expect(result.cssPath).toBe('iconfont.css');
    expect(result.svgFont).toContain('units-per-em="1000"');
    expect(result.svgFont).toContain('ascent="850"');
    expect(result.svgFont).toContain('descent="150"');
    expect(result.svgFont).toContain('glyph-name="home"');
    expect(result.svgFont).toContain('&#xE001;');
    expect(result.svgFont).not.toContain('brand-badge');
    expect(result.filePaths).toEqual([
      'fonts/iconfont.woff2',
      'fonts/iconfont.woff',
      'fonts/iconfont.ttf',
    ]);
    expect(magic(result.files['fonts/iconfont.woff2']!)).toBe('wOF2');
    expect(magic(result.files['fonts/iconfont.woff']!)).toBe('wOFF');
    expect(Array.from(result.files['fonts/iconfont.ttf']!.slice(0, 4))).toEqual([0, 1, 0, 0]);
  });

  it('reports failing font icons without producing partial fonts', async () => {
    const problem = makeIcon({ id: 'icon-bad', slug: 'bad', unicode: null });
    try {
      await compileFontFiles({
        fontConfig: makeConfig(),
        icons: [makeIcon(), problem],
        generatedAt: GENERATED_AT,
      });
      throw new Error('预期编译失败');
    } catch (error) {
      expect(error).toBeInstanceOf(FontCompilerError);
      const compilerError = error as FontCompilerError;
      expect(compilerError.code).toBe('ICON_COMPILE_FAILED');
      expect(compilerError.failures).toEqual([
        expect.objectContaining({ iconId: 'icon-bad', slug: 'bad' }),
      ]);
    }
  });
});

describe('buildFontCss', () => {
  it('generates @font-face sources only for selected formats and icon selectors', () => {
    const css = buildFontCss(
      makeConfig({
        fontName: 'Admin Icons',
        baseClass: 'ai',
        prefix: 'ai-',
        fontDir: 'assets/fonts/',
        fileName: 'admin-icons',
        formats: ['woff', 'ttf'],
      }),
      [
        { slug: 'home', unicode: 0xe001 },
        { slug: 'search', unicode: 0xe010 },
      ],
    );
    expect(css).toContain('font-family: "Admin Icons";');
    expect(css).toContain('url("assets/fonts/admin-icons.woff") format("woff")');
    expect(css).toContain('url("assets/fonts/admin-icons.ttf") format("truetype")');
    expect(css.indexOf('admin-icons.woff"')).toBeLessThan(css.indexOf('admin-icons.ttf'));
    expect(css).not.toContain('woff2');
    expect(css).toContain('.ai {');
    expect(css).toContain('.ai-home::before { content: "\\e001"; }');
    expect(css).toContain('.ai-search::before { content: "\\e010"; }');
  });
});
