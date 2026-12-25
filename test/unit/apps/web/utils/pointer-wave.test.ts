import { describe, expect, it } from 'vitest';
import { computePointerHit } from '@src/web/utils/pointer-wave';

describe('computePointerHit', () => {
  const rect = { left: 100, top: 200, width: 120, height: 80 };

  it('computes relative entry coordinates inside the element bounds', () => {
    expect(computePointerHit(130, 225, rect)).toBe('30.0px 25.0px');
    expect(computePointerHit(220, 280, rect)).toBe('120.0px 80.0px');
  });

  it('clamps out-of-bounds pointer coordinates cleanly to [0, width/height]', () => {
    expect(computePointerHit(50, 150, rect)).toBe('0.0px 0.0px');
    expect(computePointerHit(400, 500, rect)).toBe('120.0px 80.0px');
  });
});
