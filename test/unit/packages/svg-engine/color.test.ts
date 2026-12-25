import { describe, expect, it } from 'vitest';
import { analyzeSvgColors, convertToMonochrome, detectMulticolor } from '@src/svg-engine/color.js';

describe('analyzeSvgColors / detectMulticolor', () => {
  it('treats currentColor stroke icons as monochrome', () => {
    const svg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 2h8v8H2z"/></svg>';
    expect(analyzeSvgColors(svg)).toEqual({ isMulticolor: false, hasGradient: false, colors: [] });
    expect(detectMulticolor(svg)).toBe(false);
  });

  it('detects multiple distinct fill colors and normalizes them', () => {
    const svg =
      '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="#FF0000"/><path d="M12 12h8v8h-8z" fill="rgb(0, 0, 255)"/></svg>';
    expect(analyzeSvgColors(svg)).toEqual({
      isMulticolor: true,
      hasGradient: false,
      colors: ['#0000ff', '#ff0000'],
    });
    expect(detectMulticolor(svg)).toBe(true);
  });

  it('detects a single fill color as monochrome', () => {
    const svg = '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="red"/></svg>';
    expect(analyzeSvgColors(svg)).toEqual({ isMulticolor: false, hasGradient: false, colors: ['#ff0000'] });
  });

  it('inherits fill/stroke from containers and lets style attributes override', () => {
    const svg =
      '<svg viewBox="0 0 24 24" fill="#111"><g stroke="#222" stroke-width="2">' +
      '<path d="M2 2h2"/><path d="M5 5h2" style="fill:#333;stroke:none"/>' +
      '</g></svg>';
    expect(analyzeSvgColors(svg)).toEqual({
      isMulticolor: true,
      hasGradient: false,
      colors: ['#111111', '#222222', '#333333'],
    });
  });

  it('ignores transparent, currentColor, zero-width strokes and fill-opacity 0', () => {
    const svg =
      '<svg viewBox="0 0 24 24"><path d="M2 2h2" fill="transparent" stroke="currentColor"/>' +
      '<path d="M5 5h2" fill="none" stroke="#f00" stroke-width="0"/>' +
      '<path d="M8 8h2" fill="#f00" fill-opacity="0"/></svg>';
    expect(analyzeSvgColors(svg)).toEqual({ isMulticolor: false, hasGradient: false, colors: [] });
  });

  it('detects gradients declared in defs or referenced by url()', () => {
    const declared =
      '<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
      '<path d="M2 2h8v8H2z" fill="url(#g)"/></svg>';
    expect(analyzeSvgColors(declared)).toMatchObject({ isMulticolor: true, hasGradient: true });

    const referencedOnly =
      '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="url(#missing)"/></svg>';
    expect(analyzeSvgColors(referencedOnly)).toMatchObject({ isMulticolor: true, hasGradient: true });
  });

  it('follows internal use references', () => {
    const svg =
      '<svg viewBox="0 0 24 24"><defs><path id="p" d="M2 2h4v4H2z"/></defs>' +
      '<use href="#p" fill="#f00"/><use href="#p" fill="#00f"/></svg>';
    expect(analyzeSvgColors(svg)).toMatchObject({ isMulticolor: true, colors: ['#0000ff', '#ff0000'] });
  });

  it('ignores hidden filter definitions when analyzing icon colors', () => {
    const svg =
      '<svg viewBox="0 0 24 24"><defs><filter id="f1"><feFlood flood-color="#ff0000"/><feGaussianBlur stdDeviation="1"/></filter></defs>' +
      '<g filter="url(#f1)"><path d="M2 2h10v10H2z" fill="#4285f4"/></g></svg>';
    expect(analyzeSvgColors(svg)).toMatchObject({ isMulticolor: false, colors: ['#4285f4'] });
  });

  it('throws for invalid SVG', () => {
    expect(() => analyzeSvgColors('')).toThrow();
    expect(() => analyzeSvgColors('<g/>')).toThrow();
  });
});

describe('convertToMonochrome', () => {
  it('flattens multi-color fills and gradients to currentColor while preserving holes and strokes', () => {
    const input =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#f00" stroke="#00f" stroke-width="2">' +
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#0f0"/></linearGradient></defs>' +
      '<g fill="#0f0" stroke="none">' +
      '<path d="M2 2h8v8H2z" fill-rule="evenodd"/>' +
      '<path d="M12 12h8v8h-8z" fill="url(#g)"/>' +
      '</g>' +
      '<line x1="1" y1="1" x2="5" y2="5" fill="none" stroke="#ff0" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>';
    const output = convertToMonochrome(input);

    expect(output).toContain('fill="currentColor"');
    expect(output).toContain('fill-rule="evenodd"');
    expect(output).toContain('stroke="currentColor"');
    expect(output).toContain('stroke-width="2"');
    expect(output).toContain('stroke-linecap="round"');
    expect(output).toContain('fill="none"');
    expect(output).toContain('viewBox="0 0 24 24"');
    expect(output).not.toContain('linearGradient');
    expect(output).not.toContain('<stop');
    expect(output).not.toContain('url(#g)');
    for (const color of ['#f00', '#00f', '#0f0', '#ff0']) {
      expect(output).not.toContain(color);
    }
    expect((output.match(/fill-rule="evenodd"/g) ?? []).length).toBe(1);
  });

  it('strips color declarations from style while keeping other style properties', () => {
    const output = convertToMonochrome(
      '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" style="fill:#f00;stroke-width:3;opacity:0.5"/></svg>',
    );
    expect(output).toContain('fill="currentColor"');
    expect(output).toContain('style="stroke-width:3;opacity:0.5"');
    expect(output).not.toContain('#f00');
  });

  it('drops invisible fills and strokes', () => {
    const output = convertToMonochrome(
      '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="#f00" fill-opacity="0" stroke="#0f0" stroke-opacity="0"/></svg>',
    );
    expect(output).toContain('fill="none"');
    expect(output).not.toContain('stroke=');
  });

  it('materializes paint on use elements and keeps href', () => {
    const output = convertToMonochrome(
      '<svg viewBox="0 0 24 24"><defs><path id="p" d="M2 2h4v4H2z"/></defs>' +
        '<use href="#p" fill="#f00" stroke="#00f"/></svg>',
    );
    expect(output).toContain('href="#p"');
    expect(output).toContain('fill="currentColor"');
    expect(output).toContain('stroke="currentColor"');
    expect(output).not.toContain('#f00');
    expect(output).not.toContain('#00f');
  });

  it('strips filter definitions and filter attributes during monochrome conversion', () => {
    const input =
      '<svg viewBox="0 0 24 24"><defs><filter id="f1"><feGaussianBlur stdDeviation="1"/></filter></defs>' +
      '<g filter="url(#f1)"><path d="M2 2h10v10H2z" fill="#4285f4" style="filter:url(#f1);opacity:0.9"/></g></svg>';
    const output = convertToMonochrome(input);
    expect(output).toContain('fill="currentColor"');
    expect(output).not.toContain('<filter');
    expect(output).not.toContain('filter=');
    expect(output).not.toContain('url(#f1)');
    expect(output).toContain('style="opacity:0.9"');
  });

  it('throws for invalid SVG', () => {
    expect(() => convertToMonochrome('<svg>')).toThrow();
  });
});
