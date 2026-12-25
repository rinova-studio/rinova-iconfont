import { describe, expect, it } from 'vitest';
import { createUlid } from '@src/shared/id.js';

describe('createUlid', () => {
  it('produces a 26-character Crockford base32 identifier', () => {
    const id = createUlid();
    expect(id).toHaveLength(26);
    expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('encodes the timestamp as the sortable prefix', () => {
    const earlier = createUlid(1_700_000_000_000);
    const later = createUlid(1_700_000_000_001);
    expect(earlier < later).toBe(true);
  });

  it('uses fresh randomness for identifiers created at the same millisecond', () => {
    const first = createUlid(1_700_000_000_000);
    const second = createUlid(1_700_000_000_000);
    expect(first).not.toBe(second);
  });
});
