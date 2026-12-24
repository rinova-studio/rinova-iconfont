export interface MagneticGlyphDot {
  a: number;
  b: number;
  radiusDist: number;
  light: boolean;
  batch: 0 | 1 | 2 | 3 | 4;
}

export const MAGNETIC_BATCH_COUNT = 5;
export const MAGNETIC_FULL_STAGE_SEC = 4;
export const MAGNETIC_RAD_PER_MS = Math.PI / 16000;

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function quinticEase(value: number): number {
  const v = clamp01(value);
  return v * v * v * (10 + v * (-15 + 6 * v));
}

export function resolveDotBatch(a: number, b: number, light: boolean): 0 | 1 | 2 | 3 | 4 {
  if (a < -48) return 0;
  if (light) return 2;
  if (b < -40) return 1;
  if (b > 48) return 4;
  return 3;
}

export function generateMagneticGlyphDots(): MagneticGlyphDot[] {
  const dots: MagneticGlyphDot[] = [];
  for (let j = 0; j < 24; j += 1) {
    for (let i = 0; i < 24; i += 1) {
      const u = i - 11.5;
      const v = j - 11.5;
      const light = i >= 19 && j < 17;
      const solid =
        i < 6 ||
        (i >= 8 && i < 17 && (j < 6 || (j >= 11 && j < 17))) ||
        light ||
        (j >= 19 && i >= 8 + 1.2 * (j - 19) && i < 17 + 1.4 * (j - 19));
      if (solid) {
        const a = u * 8;
        const b = v * 8;
        dots.push({
          a,
          b,
          radiusDist: Math.hypot(u, v) * 8,
          light,
          batch: resolveDotBatch(a, b, light),
        });
      }
    }
  }
  return dots;
}

export function computeDotDeflection(
  du: number,
  dv: number,
  hoverWeight: number,
  stage: number,
): number {
  if (hoverWeight <= 0) return 0;
  return (
    hoverWeight *
    quinticEase((stage - 2.9) / 0.86) *
    1.4 *
    Math.exp(-(du * du + dv * dv) / 1080)
  );
}
