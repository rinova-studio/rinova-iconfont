import { describe, expect, it } from 'vitest';
import {
  EMPTY_SELECT_SENTINEL,
  fromInternalSelectValue,
  toInternalSelectValue,
} from '@src/web/components/base/select-value';

describe('select-value sentinel helpers', () => {
  it('maps empty/null/undefined values to sentinel and back to empty string', () => {
    expect(toInternalSelectValue('')).toBe(EMPTY_SELECT_SENTINEL);
    expect(toInternalSelectValue(null)).toBe(EMPTY_SELECT_SENTINEL);
    expect(toInternalSelectValue(undefined)).toBe(EMPTY_SELECT_SENTINEL);
    expect(fromInternalSelectValue(EMPTY_SELECT_SENTINEL)).toBe('');
    expect(fromInternalSelectValue('')).toBe('');
    expect(fromInternalSelectValue(null)).toBe('');
  });

  it('preserves non-empty option values verbatim', () => {
    expect(toInternalSelectValue('__all__')).toBe('__all__');
    expect(fromInternalSelectValue('__all__')).toBe('__all__');
    expect(toInternalSelectValue('group-01')).toBe('group-01');
    expect(fromInternalSelectValue('group-01')).toBe('group-01');
  });
});
