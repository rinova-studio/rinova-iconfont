import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from '@src/server/modules/auth/session.js';

describe('session tokens', () => {
  it('uses the documented cookie name', () => {
    expect(SESSION_COOKIE_NAME).toBe('rinova_session');
  });

  it('generates 32-byte base64url tokens with fresh entropy', () => {
    const first = createSessionToken();
    const second = createSessionToken();
    expect(first).not.toBe(second);
    expect(Buffer.from(first, 'base64url')).toHaveLength(32);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('hashes tokens with SHA-256 hex', () => {
    const token = 'sample-token';
    const expected = createHash('sha256').update(token).digest('hex');
    expect(hashSessionToken(token)).toBe(expected);
    expect(hashSessionToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });
});
