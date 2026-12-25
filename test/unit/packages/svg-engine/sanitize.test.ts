import { describe, expect, it } from 'vitest';
import { computeGraphicHash, sanitizeSvg, SvgEngineError } from '@src/svg-engine/sanitize.js';

function expectSvgError(input: string, code: SvgEngineError['code']): void {
  try {
    sanitizeSvg(input);
  } catch (error) {
    expect(error).toBeInstanceOf(SvgEngineError);
    expect((error as SvgEngineError).code).toBe(code);
    return;
  }
  throw new Error(`Expected ${code} but sanitizeSvg succeeded`);
}

describe('sanitizeSvg', () => {
  it('returns a safe SVG with normalized viewBox and xmlns', () => {
    const result = sanitizeSvg(
      '<svg viewBox="0 0 24,24"><title>Home</title><desc>x</desc><!-- note --><path d="M3 11 12 3l9 8v9z"/></svg>',
    );
    expect(result.viewBox).toBe('0 0 24 24');
    expect(result.width).toBe(24);
    expect(result.height).toBe(24);
    expect(result.sanitizedSvg).toContain('<path d="M3 11 12 3l9 8v9z"/>');
    expect(result.sanitizedSvg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(result.sanitizedSvg).not.toContain('<title');
    expect(result.sanitizedSvg).not.toContain('<desc');
    expect(result.sanitizedSvg).not.toContain('note');
  });

  it('keeps whitelisted gradient, defs and internal use elements', () => {
    const svg = `<svg viewBox="0 0 24 24">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/></linearGradient>
        <path id="p" d="M2 2h20v20H2z"/>
      </defs>
      <g clip-path="url(#clip)"><use href="#p" fill="url(#g)"/></g>
    </svg>`;
    const result = sanitizeSvg(svg);
    expect(result.sanitizedSvg).toContain('<linearGradient');
    expect(result.sanitizedSvg).toContain('href="#p"');
  });

  it('derives viewBox from positive width and height', () => {
    const result = sanitizeSvg('<svg width="24px" height="16"><rect width="10" height="10"/></svg>');
    expect(result.viewBox).toBe('0 0 24 16');
    expect(result.sanitizedSvg).toContain('viewBox="0 0 24 16"');
  });

  it('falls back to width/height when viewBox is invalid', () => {
    const result = sanitizeSvg('<svg viewBox="0 0 -1 24" width="32" height="32"><circle cx="16" cy="16" r="4"/></svg>');
    expect(result.viewBox).toBe('0 0 32 32');
  });

  it('accepts safe pure-graphics SVG filters and internal gradient href references', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24">
      <defs>
        <filter id="f1" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
          <feFlood flood-opacity="0" result="BackgroundImageFix"/>
          <feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"/>
          <feOffset dy="1"/>
          <feGaussianBlur stdDeviation="1"/>
          <feComposite in2="hardAlpha" operator="out"/>
          <feBlend mode="normal" in2="BackgroundImageFix" result="effect1_dropShadow"/>
          <feBlend mode="normal" in="SourceGraphic" in2="effect1_dropShadow" result="shape"/>
        </filter>
        <linearGradient id="g0"><stop offset="0" stop-color="#4285f4"/></linearGradient>
        <linearGradient id="g1" xlink:href="#g0" x1="0" y1="0" x2="24" y2="24"/>
      </defs>
      <g filter="url(#f1)"><path d="M2 2h20v20H2z" fill="url(#g1)"/></g>
    </svg>`;
    const result = sanitizeSvg(svg);
    expect(result.sanitizedSvg).toContain('<filter');
    expect(result.sanitizedSvg).toContain('<feGaussianBlur');
    expect(result.sanitizedSvg).toContain('xlink:href="#g0"');
  });

  it('accepts circle, ellipse, rect, line, polyline and polygon with geometry', () => {
    for (const shape of [
      '<circle cx="12" cy="12" r="5"/>',
      '<ellipse cx="12" cy="12" rx="5" ry="3"/>',
      '<rect x="2" y="2" width="8" height="8"/>',
      '<line x1="0" y1="0" x2="10" y2="0"/>',
      '<polyline points="0,0 10,10 20,0"/>',
      '<polygon points="0,0 10,10 20,0"/>',
    ]) {
      const result = sanitizeSvg(`<svg viewBox="0 0 24 24">${shape}</svg>`);
      expect(result.sanitizedSvg).toContain(shape.slice(0, 5).replace('<', '<'));
    }
  });
});

describe('sanitizeSvg safety rejection', () => {
  it('rejects multiple svg roots and mixed sibling content', () => {
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg><svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>', 'MULTIPLE_SVGS_NOT_ALLOWED');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg><g/>', 'MULTIPLE_SVGS_NOT_ALLOWED');
    expectSvgError('hello<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>', 'MULTIPLE_SVGS_NOT_ALLOWED');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>tail', 'MULTIPLE_SVGS_NOT_ALLOWED');
  });

  it('rejects scripts, foreignObject, event handlers and dangerous protocols', () => {
    expectSvgError('<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><foreignObject><div/></foreignObject><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" onclick="alert(1)"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" ONLOAD="x()"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" fill="javascript:alert(1)"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" style="fill:url(java\nscript:alert(1))"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" style="fill:url(java\tscript:alert(1))"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" fill="java&#10;script:alert(1)"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" fill="vbscript:msgbox(1)"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><use href="javascript:alert(1)"/></svg>', 'UNSAFE_SVG_CONTENT');
  });

  it('rejects external references and non-whitelisted elements', () => {
    expectSvgError('<svg viewBox="0 0 24 24"><use href="https://example.com/a.svg#x"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"><use xlink:href="http://example.com/a.svg#x"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><image href="https://example.com/a.png"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" style="fill:url(https://example.com/a)"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1" style="@import url(x.css)"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><style>.a{fill:red}</style><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><text>x</text></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><iframe/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><defs><filter id="f"><feImage href="https://example.com/a.png"/></filter></defs><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><defs><filter id="f"><feGaussianBlur onload="alert(1)"/></filter></defs><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<svg viewBox="0 0 24 24"><defs><linearGradient id="g" href="https://example.com/g.svg#a"/></defs><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
    expectSvgError('<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>', 'UNSAFE_SVG_CONTENT');
  });

  it('rejects malformed XML and non-svg roots', () => {
    expectSvgError('', 'SVG_PARSE_ERROR');
    expectSvgError('not xml', 'SVG_PARSE_ERROR');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M0 0h1"></svg>', 'SVG_PARSE_ERROR');
    expectSvgError('<g><path d="M0 0h1"/></g>', 'SVG_PARSE_ERROR');
  });

  it('rejects empty canvases and missing dimensions', () => {
    expectSvgError('<svg viewBox="0 0 24 24"></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><path d=""/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><path d="M"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="0"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><rect width="0" height="10"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><ellipse rx="5" ry="0"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><line x1="1" y1="1" x2="1" y2="1"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><polygon points="0,0 1,1"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><defs><path d="M0 0h10v10z"/></defs></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg viewBox="0 0 24 24"><defs><filter id="f"><feGaussianBlur stdDeviation="2"/></filter></defs></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg><path d="M0 0h1"/></svg>', 'EMPTY_SVG_CANVAS');
    expectSvgError('<svg width="0" height="10"><path d="M0 0h1"/></svg>', 'EMPTY_SVG_CANVAS');
  });
});

describe('computeGraphicHash', () => {
  it('returns a stable sha256 hex digest', () => {
    const { sanitizedSvg } = sanitizeSvg('<svg viewBox="0 0 24 24"><path d="M0 0h10v10z"/></svg>');
    const hash = computeGraphicHash(sanitizedSvg);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeGraphicHash(sanitizedSvg)).toBe(hash);
    expect(computeGraphicHash(`  ${sanitizedSvg}  `)).toBe(hash);
    expect(computeGraphicHash(sanitizeSvg('<svg viewBox="0 0 24 24"><path d="M0 0h11v10z"/></svg>').sanitizedSvg)).not.toBe(hash);
  });
});
