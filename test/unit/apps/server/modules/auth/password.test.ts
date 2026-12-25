import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '@src/server/modules/auth/password.js';

describe('password hashing', () => {
  it('hashes with scrypt N=16384 r=8 p=1 and a 16-byte salt', async () => {
    const hash = await hashPassword('secret123');
    const parts = hash.split('$');

    expect(parts).toHaveLength(6);
    expect(parts[0]).toBe('scrypt');
    expect(parts[1]).toBe('16384');
    expect(parts[2]).toBe('8');
    expect(parts[3]).toBe('1');
    expect(parts[4]).toMatch(/^[0-9a-f]{32}$/);
    expect(parts[5]).toMatch(/^[0-9a-f]{128}$/);
  });

  it('produces a different salt and hash for the same password', async () => {
    const first = await hashPassword('secret123');
    const second = await hashPassword('secret123');
    expect(first).not.toBe(second);
  });

  it('verifies the correct password and rejects a wrong password', async () => {
    const hash = await hashPassword('secret123');
    expect(await verifyPassword('secret123', hash)).toBe(true);
    expect(await verifyPassword('secret124', hash)).toBe(false);
  });

  it('returns false for malformed stored hashes', async () => {
    expect(await verifyPassword('secret123', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('secret123', 'bcrypt$16384$8$1$aa$bb')).toBe(false);
    expect(await verifyPassword('secret123', 'scrypt$abc$8$1$aa$bb')).toBe(false);
    expect(await verifyPassword('secret123', 'scrypt$16384$8$1$$')).toBe(false);
  });
});
