import { describe, expect, it } from 'vitest';
import { formatVersionLabel } from '@src/web/utils/format';

describe('formatVersionLabel', () => {
  it('keeps versions that already start with v/V unchanged', () => {
    expect(formatVersionLabel('v1')).toBe('v1');
    expect(formatVersionLabel('v1.2.3')).toBe('v1.2.3');
    expect(formatVersionLabel('V2.0')).toBe('V2.0');
  });

  it('prefixes numeric versions with v', () => {
    expect(formatVersionLabel('1.0.0')).toBe('v1.0.0');
    expect(formatVersionLabel('2')).toBe('v2');
  });

  it('handles empty or nullish values safely', () => {
    expect(formatVersionLabel('')).toBe('');
    expect(formatVersionLabel(null)).toBe('');
    expect(formatVersionLabel(undefined)).toBe('');
  });
});
