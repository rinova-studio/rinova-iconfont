import { describe, expect, it } from 'vitest';
import { formatDateTime, formatUnicode } from '@src/web/utils/format';
import {
  isMulticolorAiSvg,
  isTransparentPaint,
  parseKeywordsInput,
  prepareOriginalSvgForPreview,
  prepareSvgForPreview,
  shouldPreserveAiSvgColor,
} from '@src/web/utils/svg';

describe('prepareSvgForPreview', () => {
  it('normalizes drawing attributes to currentColor and adds missing fills', () => {
    const svg =
      '<svg viewBox="0 0 24 24"><path d="M0 0h1" fill="#ff0000"/><circle cx="1" cy="1" r="1"/><path d="M0 0" fill="none" stroke="#000"/></svg>';
    const html = prepareSvgForPreview(svg);
    expect(html).toContain('<path d="M0 0h1" fill="currentColor"/>');
    expect(html).toContain('<circle cx="1" cy="1" r="1" fill="currentColor"/>');
    expect(html).toContain('fill="none" stroke="currentColor"');
    expect(html).toContain('style="width:100%;height:100%;display:block"');
  });

  it('applies an explicit foreground color via inline style', () => {
    const html = prepareSvgForPreview('<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>', '#0038FF');
    expect(html).toContain('color:#0038FF');
  });

  it('respects inherited fill="none" on parent <g> and <svg> without filling full-canvas paths', () => {
    const groupNoneSvg =
      '<svg viewBox="0 0 24 24"><g fill="none"><path d="M0 0h24v24H0z"/><path d="M4 12h16" stroke="#111"/></g></svg>';
    const groupHtml = prepareSvgForPreview(groupNoneSvg);
    expect(groupHtml).toContain('<g fill="none"><path d="M0 0h24v24H0z"/>');
    expect(groupHtml).not.toContain('<path d="M0 0h24v24H0z" fill="currentColor"/>');
    expect(groupHtml).toContain('<path d="M4 12h16" stroke="currentColor"/>');

    const rootStrokeSvg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="2"><path d="M0 0h24v24H0z" stroke="none"/><circle cx="12" cy="12" r="9"/></svg>';
    const rootHtml = prepareSvgForPreview(rootStrokeSvg);
    expect(rootHtml).toContain('fill="none" stroke="currentColor"');
    expect(rootHtml).toContain('<path d="M0 0h24v24H0z" stroke="none"/>');
    expect(rootHtml).toContain('<circle cx="12" cy="12" r="9"/>');
    expect(rootHtml).not.toContain('<circle cx="12" cy="12" r="9" fill="currentColor"/>');
  });

  it('keeps explicit transparent fills, zero-alpha colors, and zero-opacity paths transparent', () => {
    expect(isTransparentPaint('none')).toBe(true);
    expect(isTransparentPaint('transparent')).toBe(true);
    expect(isTransparentPaint('rgba(0, 0, 0, 0)')).toBe(true);
    expect(isTransparentPaint('rgb(0 0 0 / 0%)')).toBe(true);
    expect(isTransparentPaint('#00000000')).toBe(true);
    expect(isTransparentPaint('#0000')).toBe(true);
    expect(isTransparentPaint('#4285F4')).toBe(false);

    const transparentSvg =
      '<svg viewBox="0 0 24 24">' +
      '<path d="M0 0h24v24H0z" fill="transparent"/>' +
      '<rect width="24" height="24" fill="rgba(0,0,0,0)"/>' +
      '<rect width="24" height="24" fill="#00000000"/>' +
      '<path d="M0 0h24v24H0z" fill="#000" fill-opacity="0"/>' +
      '<path d="M0 0h24v24H0z" style="fill:none"/>' +
      '<path d="M5 5h14v14H5z" fill="#1a73e8"/>' +
      '</svg>';
    const html = prepareSvgForPreview(transparentSvg);
    expect(html).toContain('<path d="M0 0h24v24H0z" fill="none"/>');
    expect(html).toContain('<rect width="24" height="24" fill="none"/>');
    expect(html).toContain('<path d="M0 0h24v24H0z" fill="none" fill-opacity="0"/>');
    expect(html).toContain('<path d="M0 0h24v24H0z" style="fill:none"/>');
    expect(html).toContain('<path d="M5 5h14v14H5z" fill="currentColor"/>');
  });

  it('does not rewrite shapes inside <defs> / <mask>', () => {
    const maskedSvg =
      '<svg viewBox="0 0 24 24"><defs><mask id="m"><rect width="24" height="24" fill="#fff"/><circle cx="12" cy="12" r="4" fill="#000"/></mask></defs><rect width="24" height="24" fill="#333" mask="url(#m)"/></svg>';
    const html = prepareSvgForPreview(maskedSvg);
    expect(html).toContain('<rect width="24" height="24" fill="#fff"/><circle cx="12" cy="12" r="4" fill="#000"/>');
    expect(html).toContain('<rect width="24" height="24" fill="currentColor" mask="url(#m)"/>');
  });
});

describe('parseKeywordsInput', () => {
  it('splits on English and Chinese commas, trims and deduplicates', () => {
    expect(parseKeywordsInput(' 主页, 房子，主页,house,, ')).toEqual(['主页', '房子', 'house']);
    expect(parseKeywordsInput('')).toEqual([]);
  });
});

describe('format helpers', () => {
  it('formats unicode codepoints and minutes', () => {
    expect(formatUnicode(null)).toBe('SVG');
    expect(formatUnicode(0xe001)).toBe('U+E001');
    const formatted = formatDateTime(new Date(2026, 11, 17, 9, 5).getTime());
    expect(formatted).toBe('2026-12-17 09:05');
  });
});

describe('prepareOriginalSvgForPreview', () => {
  it('keeps original fills and gradients while applying viewport style', () => {
    const svg =
      '<svg viewBox="0 0 24 24" style="opacity:0.5"><path d="M0 0h1" fill="#FF0000" stroke="#00AA00"/></svg>';
    const html = prepareOriginalSvgForPreview(svg, '#0038FF');
    expect(html).toContain('fill="#FF0000"');
    expect(html).toContain('stroke="#00AA00"');
    expect(html).not.toContain('fill="currentColor"');
    expect(html).toContain('style="width:100%;height:100%;display:block;color:#0038FF"');
    expect(html).not.toContain('opacity:0.5');
  });

  it('preserves multicolor shades and transparent background for Google-style icons', () => {
    const googleAgentSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style="fill:none">' +
      '<g fill="none">' +
      '<path d="M0 0h24v24H0z"/>' +
      '<path d="M3 3h8v8H3z" fill="#4285F4"/>' +
      '<path d="M13 3h8v8h-8z" fill="#669DF6"/>' +
      '<path d="M3 13h18v8H3z" fill="#AECBFA"/>' +
      '</g>' +
      '</svg>';
    const html = prepareOriginalSvgForPreview(googleAgentSvg);
    expect(html).toContain('fill="none"');
    expect(html).toContain('<path d="M0 0h24v24H0z"/>');
    expect(html).toContain('fill="#4285F4"');
    expect(html).toContain('fill="#669DF6"');
    expect(html).toContain('fill="#AECBFA"');
    expect(html).not.toContain('fill="currentColor"');
  });
});

describe('shouldPreserveAiSvgColor / isMulticolorAiSvg', () => {
  it('preserves multicolor, gradient, and explicit chromatic icons while letting neutral monochrome follow currentColor', () => {
    const monoCurrent =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>';
    expect(shouldPreserveAiSvgColor(monoCurrent)).toBe(false);
    expect(isMulticolorAiSvg(monoCurrent)).toBe(false);

    const monoBlackWithTransparent =
      '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="transparent"/><path d="M4 4h16v16H4z" fill="#000000"/></svg>';
    expect(shouldPreserveAiSvgColor(monoBlackWithTransparent)).toBe(false);
    expect(isMulticolorAiSvg(monoBlackWithTransparent)).toBe(false);

    const singleChromatic =
      '<svg viewBox="0 0 24 24" fill="none"><path d="M12 20l-7-7a4 4 0 0 1 6-5l1 1 1-1a4 4 0 0 1 6 5z" fill="#EF4444"/></svg>';
    expect(shouldPreserveAiSvgColor(singleChromatic)).toBe(true);
    expect(isMulticolorAiSvg(singleChromatic)).toBe(false);

    const multicolor =
      '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="5" fill="#F97316"/><path d="M12 2v3M12 19v3" stroke="#FACC15" stroke-width="2"/></svg>';
    expect(shouldPreserveAiSvgColor(multicolor)).toBe(true);
    expect(isMulticolorAiSvg(multicolor)).toBe(true);

    const gradient =
      '<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0%" stop-color="#3B82F6"/><stop offset="100%" stop-color="#10B981"/></linearGradient></defs><circle cx="12" cy="12" r="8" fill="url(#g)"/></svg>';
    expect(shouldPreserveAiSvgColor(gradient)).toBe(true);
    expect(isMulticolorAiSvg(gradient)).toBe(true);
  });
});
