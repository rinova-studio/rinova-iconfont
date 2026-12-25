import { describe, expect, it } from 'vitest';
import { SvgEngineError } from '@src/svg-engine/errors.js';
import { canonicalizeSvg, computeGraphicHash } from '@src/svg-engine/fingerprint.js';

describe('canonicalizeSvg', () => {
  it('sorts attributes, normalizes colors and numeric formats, and strips editor attributes', () => {
    const canonical = canonicalizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" data-name="editor">' +
        '<title>Ignored</title>' +
        '<path d="M 1.500 2.0 L3 4" fill="#FFF" stroke="rgb(255, 0, 0)" class="lucide" data-layer="x"/>' +
        '</svg>',
    );

    expect(canonical).toBe(
      '<svg viewBox="0 0 24 24"><path d="M 1.5 2 L 3 4" fill="#ffffff" stroke="#ff0000"/></svg>',
    );
    expect(canonical).not.toContain('data-name');
    expect(canonical).not.toContain('class=');
    expect(canonical).not.toContain('<title');
  });

  it('normalizes style declarations and whitespace', () => {
    const canonical = canonicalizeSvg(
      '<svg viewBox="0 0 24 24"><path style="stroke-width: 2.0; fill: #ABC; opacity: 1.0" d="M0,0 L1,1"/></svg>',
    );
    expect(canonical).toContain('style="fill:#aabbcc;opacity:1;stroke-width:2"');
    expect(canonical).toContain('d="M 0 0 L 1 1"');
  });

  it('ignores comments and non-rendering metadata', () => {
    const a = canonicalizeSvg(
      '<svg viewBox="0 0 24 24"><!-- a --><desc>x</desc><metadata>{}</metadata><path d="M0 0h1"/></svg>',
    );
    const b = canonicalizeSvg('<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>');
    expect(a).toBe(b);
  });

  it('throws SVG_PARSE_ERROR for invalid input', () => {
    try {
      canonicalizeSvg('');
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(SvgEngineError);
      expect((error as SvgEngineError).code).toBe('SVG_PARSE_ERROR');
    }
    expect(() => canonicalizeSvg('<g/>')).toThrow(SvgEngineError);
  });
});

describe('computeGraphicHash', () => {
  it('produces identical hashes for equivalent graphics', () => {
    const first =
      '<svg viewBox="0 0 24 24"><path d="M 3 11 L 12 3 L 21 11 Z" fill="#FFF"/></svg>';
    const second =
      '<svg viewBox="0 0 24 24" data-name="a"><path fill="#ffffff" d="M3,11L12,3L21,11Z"/></svg>';
    const third =
      '<svg viewBox="0 0 24 24" class="x"><path fill="white" d="M3.0 11.000 L12 3 L21 11 Z"/></svg>';
    expect(computeGraphicHash(first)).toBe(computeGraphicHash(second));
    expect(computeGraphicHash(first)).toBe(computeGraphicHash(third));
  });

  it('produces different hashes for different geometry or colors', () => {
    const base = '<svg viewBox="0 0 24 24"><path d="M3 11 L12 3 Z" fill="#FFF"/></svg>';
    const moved = '<svg viewBox="0 0 24 24"><path d="M3 10 L12 3 Z" fill="#FFF"/></svg>';
    const colored = '<svg viewBox="0 0 24 24"><path d="M3 11 L12 3 Z" fill="#000"/></svg>';
    const hash = computeGraphicHash(base);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeGraphicHash(moved)).not.toBe(hash);
    expect(computeGraphicHash(colored)).not.toBe(hash);
  });
});
