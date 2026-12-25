import { describe, expect, it } from 'vitest';
import {
  INSPECTOR_OFFSET_DEFAULT_BOUND_PX,
  INSPECTOR_SCALE_MAX,
  INSPECTOR_SCALE_MIN,
  normalizeInspectorRotate,
  normalizeInspectorScale,
  pctToPx,
  pxToPct,
  resolveInspectorOffsetBound,
} from '@src/web/components/workbench/inspector-optical';

describe('inspector-optical helpers', () => {
  it('preserves full shared schema scale range 60..140 without clamping at 130', () => {
    expect(INSPECTOR_SCALE_MIN).toBe(60);
    expect(INSPECTOR_SCALE_MAX).toBe(140);
    expect(normalizeInspectorScale(140)).toBe(140);
    expect(normalizeInspectorScale(135)).toBe(135);
    expect(normalizeInspectorScale(60)).toBe(60);
    expect(normalizeInspectorScale(undefined)).toBe(100);
    expect(normalizeInspectorScale(45)).toBe(60);
    expect(normalizeInspectorScale(180)).toBe(140);
  });

  it('preserves saved offsets beyond +-4px and expands slider bounds dynamically', () => {
    expect(pctToPx(25)).toBe(6);
    expect(pxToPct(6)).toBe(25);
    expect(pctToPx(-50)).toBe(-12);
    expect(pctToPx(75)).toBe(18);
    expect(resolveInspectorOffsetBound(25, 6)).toBe(INSPECTOR_OFFSET_DEFAULT_BOUND_PX);
    expect(resolveInspectorOffsetBound(75, 18)).toBe(18);
    expect(resolveInspectorOffsetBound(-60, -14.4)).toBe(15);
  });

  it('normalizes rotation angles to 0/90/180/270', () => {
    expect(normalizeInspectorRotate(undefined)).toBe(0);
    expect(normalizeInspectorRotate(90)).toBe(90);
    expect(normalizeInspectorRotate(-90)).toBe(270);
    expect(normalizeInspectorRotate(450)).toBe(90);
    expect(normalizeInspectorRotate(45)).toBe(0);
  });
});
