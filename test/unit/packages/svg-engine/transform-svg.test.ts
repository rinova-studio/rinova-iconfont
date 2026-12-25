import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSFORM } from '@rinova/shared';
import { transformToSvgAttribute } from '@rinova/shared';
import { applyTransformToSvg } from '@src/svg-engine/transform-svg.js';

describe('applyTransformToSvg', () => {
  it('returns the original SVG unchanged for the default transform', () => {
    const svg = '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="#f00"/></svg>';
    expect(applyTransformToSvg(svg, DEFAULT_TRANSFORM)).toBe(svg);
  });

  it('wraps children in a transformed group with the shared matrix', () => {
    const svg =
      '<svg viewBox="0 0 100 50"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
      '<path d="M10 10h20v20H10z" fill="#f00"/><path d="M50 10h20v20H50z" fill="url(#g)"/></svg>';
    const transform = { ...DEFAULT_TRANSFORM, offsetX: 10, offsetY: 10 };
    const output = applyTransformToSvg(svg, transform);

    expect(output).toContain(`transform="${transformToSvgAttribute('0 0 100 50', transform)}"`);
    expect(output).toContain('transform="matrix(1 0 0 1 10 5)"');
    expect(output).toContain('linearGradient');
    expect(output).toContain('fill="url(#g)"');
    expect(output).toContain('<path d="M10 10h20v20H10z" fill="#f00"/>');
    expect(output).toContain('viewBox="0 0 100 50"');
  });

  it('supports rotation, scale, flips and non-zero viewBox origin', () => {
    const svg = '<svg viewBox="10 10 20 20"><path d="M12 12h4v4h-4z" fill="#000"/></svg>';
    const transform = {
      scale: 50,
      offsetX: 0,
      offsetY: 0,
      rotate: 90 as const,
      flipH: true,
      flipV: false,
    };
    const output = applyTransformToSvg(svg, transform);
    expect(output).toContain(`transform="${transformToSvgAttribute('10 10 20 20', transform)}"`);
    expect(output).toContain('<g transform="');
    expect(output).toContain('</g>');
  });

  it('throws when the SVG has no usable viewBox', () => {
    expect(() => applyTransformToSvg('<svg><path d="M0 0h1"/></svg>', { ...DEFAULT_TRANSFORM, scale: 50 })).toThrow(
      'SVG 缺少有效的 viewBox',
    );
  });
});
