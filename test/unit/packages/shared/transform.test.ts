import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSFORM } from '@src/shared/icons.js';
import {
  applyMatrix,
  composeTransformMatrix,
  iconTransformSchema,
  identityMatrix,
  isIdentityMatrix,
  matrixScaleFactor,
  matrixToSvgString,
  multiplyMatrices,
  parseSvgTransform,
  parseViewBox,
  transformToSvgAttribute,
} from '@src/shared/transform.js';

describe('parseViewBox', () => {
  it('parses valid viewBox values with spaces or commas', () => {
    expect(parseViewBox('0 0 24 24')).toEqual({ x: 0, y: 0, width: 24, height: 24 });
    expect(parseViewBox('10, 20 30 40')).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  it('rejects malformed or non-positive sizes', () => {
    expect(parseViewBox('0 0 24')).toBeNull();
    expect(parseViewBox('0 0 0 24')).toBeNull();
    expect(parseViewBox('0 0 -1 24')).toBeNull();
    expect(parseViewBox('a b c d')).toBeNull();
  });
});

describe('composeTransformMatrix', () => {
  it('returns identity for the default transform', () => {
    const matrix = composeTransformMatrix('0 0 24 24', DEFAULT_TRANSFORM);
    expect(isIdentityMatrix(matrix)).toBe(true);
    expect(matrixToSvgString(matrix)).toBe('matrix(1 0 0 1 0 0)');
  });

  it('scales around the viewBox center', () => {
    const matrix = composeTransformMatrix('0 0 24 24', { ...DEFAULT_TRANSFORM, scale: 50 });
    expect(applyMatrix(matrix, 12, 12)).toEqual({ x: 12, y: 12 });
    expect(applyMatrix(matrix, 24, 12)).toEqual({ x: 18, y: 12 });
    expect(matrixScaleFactor(matrix)).toBeCloseTo(0.5);
  });

  it('rotates clockwise around the center and flips axes', () => {
    const rotated = composeTransformMatrix('0 0 24 24', { ...DEFAULT_TRANSFORM, rotate: 90 });
    const point = applyMatrix(rotated, 24, 12);
    expect(point.x).toBeCloseTo(12);
    expect(point.y).toBeCloseTo(24);

    const flipped = composeTransformMatrix('0 0 24 24', {
      ...DEFAULT_TRANSFORM,
      flipH: true,
      flipV: true,
    });
    expect(applyMatrix(flipped, 0, 0)).toEqual({ x: 24, y: 24 });
    expect(applyMatrix(flipped, 24, 24)).toEqual({ x: 0, y: 0 });
  });

  it('interprets offsets as percentages of the viewBox size', () => {
    const matrix = composeTransformMatrix('0 0 100 50', {
      ...DEFAULT_TRANSFORM,
      offsetX: 10,
      offsetY: 10,
    });
    expect(matrix.e).toBeCloseTo(10);
    expect(matrix.f).toBeCloseTo(5);
    expect(applyMatrix(matrix, 50, 25)).toEqual({ x: 60, y: 30 });
    expect(transformToSvgAttribute('0 0 100 50', { ...DEFAULT_TRANSFORM, offsetX: 10, offsetY: 10 })).toBe(
      'matrix(1 0 0 1 10 5)',
    );
  });

  it('respects a non-zero viewBox origin', () => {
    const matrix = composeTransformMatrix('10 10 20 20', { ...DEFAULT_TRANSFORM, scale: 50 });
    expect(applyMatrix(matrix, 20, 20)).toEqual({ x: 20, y: 20 });
    expect(applyMatrix(matrix, 30, 20)).toEqual({ x: 25, y: 20 });
  });

  it('applies translate, rotate, scale and translate-back in order', () => {
    const matrix = composeTransformMatrix('0 0 24 24', {
      scale: 50,
      offsetX: 0,
      offsetY: 0,
      rotate: 90,
      flipH: false,
      flipV: false,
    });
    expect(matrixToSvgString(matrix)).toBe('matrix(0 0.5 -0.5 0 18 6)');
  });

  it('throws for an invalid viewBox', () => {
    expect(() => composeTransformMatrix('bad', DEFAULT_TRANSFORM)).toThrow('无效的 viewBox');
  });
});

describe('matrix helpers and SVG transform parsing', () => {
  it('multiplies and applies matrices', () => {
    const translate = parseSvgTransform('translate(10 20)');
    const scale = parseSvgTransform('scale(2)');
    const combined = multiplyMatrices(translate, scale);
    expect(applyMatrix(combined, 1, 1)).toEqual({ x: 12, y: 22 });
    expect(isIdentityMatrix(identityMatrix())).toBe(true);
  });

  it('parses all standard transform functions', () => {
    expect(parseSvgTransform('')).toEqual(identityMatrix());
    expect(parseSvgTransform('translate(5)')).toMatchObject({ e: 5, f: 0 });
    expect(parseSvgTransform('scale(2 3)')).toMatchObject({ a: 2, d: 3 });
    expect(parseSvgTransform('rotate(90)').a).toBeCloseTo(0);
    const rotatedAround = parseSvgTransform('rotate(90 10 10)');
    const center = applyMatrix(rotatedAround, 10, 10);
    expect(center.x).toBeCloseTo(10);
    expect(center.y).toBeCloseTo(10);
    expect(parseSvgTransform('matrix(1 2 3 4 5 6)')).toEqual({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 });
    expect(parseSvgTransform('skewX(45)').c).toBeCloseTo(1);
    expect(parseSvgTransform('skewY(45)').b).toBeCloseTo(1);
  });

  it('composes transform lists and rejects invalid input', () => {
    const matrix = parseSvgTransform('translate(2 0) scale(2)');
    expect(applyMatrix(matrix, 3, 1)).toEqual({ x: 8, y: 2 });
    expect(() => parseSvgTransform('translate()')).toThrow();
    expect(() => parseSvgTransform('unknown(1)')).toThrow();
    expect(() => parseSvgTransform('translate(1) junk')).toThrow();
  });
});

describe('iconTransformSchema', () => {
  it('accepts the default transform and valid rotations', () => {
    expect(iconTransformSchema.safeParse(DEFAULT_TRANSFORM).success).toBe(true);
    for (const rotate of [0, 90, 180, 270]) {
      expect(iconTransformSchema.safeParse({ ...DEFAULT_TRANSFORM, rotate }).success).toBe(true);
    }
  });

  it('rejects out-of-range scales, invalid rotations and non-finite offsets', () => {
    expect(iconTransformSchema.safeParse({ ...DEFAULT_TRANSFORM, scale: 59 }).success).toBe(false);
    expect(iconTransformSchema.safeParse({ ...DEFAULT_TRANSFORM, scale: 141 }).success).toBe(false);
    expect(iconTransformSchema.safeParse({ ...DEFAULT_TRANSFORM, rotate: 45 }).success).toBe(false);
    expect(iconTransformSchema.safeParse({ ...DEFAULT_TRANSFORM, offsetX: Number.NaN }).success).toBe(false);
    expect(iconTransformSchema.safeParse({ ...DEFAULT_TRANSFORM, offsetY: Number.POSITIVE_INFINITY }).success).toBe(
      false,
    );
  });
});
