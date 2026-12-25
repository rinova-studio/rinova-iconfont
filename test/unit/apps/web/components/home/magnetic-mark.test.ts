import { describe, expect, it } from 'vitest';
import {
  MAGNETIC_BATCH_COUNT,
  MAGNETIC_RAD_PER_MS,
  computeDotDeflection,
  generateMagneticGlyphDots,
  quinticEase,
} from '@src/web/components/home/magnetic-mark';

describe('magnetic mark geometry and motion helpers', () => {
  it('generates the 384 dot-matrix R coordinates across all 5 assembly batches', () => {
    const dots = generateMagneticGlyphDots();
    expect(dots).toHaveLength(384);

    const counts = [0, 0, 0, 0, 0];
    for (const dot of dots) {
      counts[dot.batch] = (counts[dot.batch] ?? 0) + 1;
    }
    expect(counts).toHaveLength(MAGNETIC_BATCH_COUNT);
    for (const count of counts) {
      expect(count).toBeGreaterThan(0);
    }
    expect(dots.some((d) => d.light)).toBe(true);
  });

  it('evaluates smooth quintic easing and 32s/rev angular velocity', () => {
    expect(quinticEase(-0.5)).toBe(0);
    expect(quinticEase(0)).toBe(0);
    expect(quinticEase(0.5)).toBeCloseTo(0.5, 5);
    expect(quinticEase(1)).toBe(1);
    expect(quinticEase(1.5)).toBe(1);

    // 32,000 ms completes one full 2π revolution
    expect(MAGNETIC_RAD_PER_MS * 32000).toBeCloseTo(Math.PI * 2, 6);
  });

  it('computes Gaussian pointer deflection only after dots assemble', () => {
    expect(computeDotDeflection(0, 0, 0, 4)).toBe(0);
    expect(computeDotDeflection(0, 0, 1, 2.5)).toBe(0);

    const near = computeDotDeflection(4, 4, 1, 4);
    const far = computeDotDeflection(60, 60, 1, 4);
    expect(near).toBeGreaterThan(1.2);
    expect(far).toBeLessThan(0.05);
  });
});
