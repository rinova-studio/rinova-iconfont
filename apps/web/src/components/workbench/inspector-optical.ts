export const INSPECTOR_SCALE_MIN = 60;
export const INSPECTOR_SCALE_MAX = 140;
export const INSPECTOR_OFFSET_DEFAULT_BOUND_PX = 12;

export type InspectorRotate = 0 | 90 | 180 | 270;

export function pctToPx(pct: number): number {
  if (!Number.isFinite(pct)) {
    return 0;
  }
  return Number(((pct / 100) * 24).toFixed(2));
}

export function pxToPct(px: number): number {
  if (!Number.isFinite(px)) {
    return 0;
  }
  return Number(((px / 24) * 100).toFixed(2));
}

export function normalizeInspectorRotate(deg: number | undefined): InspectorRotate {
  const mod = ((((deg ?? 0) % 360) + 360) % 360);
  if (mod === 90 || mod === 180 || mod === 270) {
    return mod;
  }
  return 0;
}

export function normalizeInspectorScale(scale: number | undefined): number {
  const value = typeof scale === 'number' && Number.isFinite(scale) ? Math.round(scale) : 100;
  return Math.min(INSPECTOR_SCALE_MAX, Math.max(INSPECTOR_SCALE_MIN, value));
}

export function resolveInspectorOffsetBound(
  savedOffsetPct: number | undefined,
  draftOffsetPx: number,
): number {
  const savedPx = Math.abs(pctToPx(savedOffsetPct ?? 0));
  const draftPx = Number.isFinite(draftOffsetPx) ? Math.abs(draftOffsetPx) : 0;
  return Math.max(
    INSPECTOR_OFFSET_DEFAULT_BOUND_PX,
    Math.ceil(savedPx),
    Math.ceil(draftPx),
  );
}
