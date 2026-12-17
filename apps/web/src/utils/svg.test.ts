import { describe, expect, it } from 'vitest';
import { formatDateTime, formatUnicode } from './format';
import {
  parseKeywordsInput,
  prepareOriginalSvgForPreview,
  prepareSvgForPreview,
} from './svg';

describe('prepareSvgForPreview', () => {
  it('normalizes drawing attributes to currentColor and adds missing fills', () => {
    const svg = '<svg viewBox="0 0 24 24"><path d="M0 0h1" fill="#ff0000"/><circle cx="1" cy="1" r="1"/><path d="M0 0" fill="none" stroke="#000"/></svg>';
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
});
