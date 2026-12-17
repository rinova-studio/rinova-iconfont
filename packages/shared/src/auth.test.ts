import { describe, expect, it } from 'vitest';
import { loginSchema, setupSchema } from './auth.js';

describe('auth schemas', () => {
  it('normalizes username to trimmed lowercase', () => {
    const parsed = setupSchema.parse({
      username: '  Admin.User  ',
      displayName: '  管理员  ',
      password: 'secret123',
    });
    expect(parsed.username).toBe('admin.user');
    expect(parsed.displayName).toBe('管理员');
  });

  it('rejects invalid usernames', () => {
    for (const username of ['a', '-admin', 'ad min', '管理员', 'a'.repeat(33)]) {
      expect(setupSchema.safeParse({ username, displayName: '测试', password: 'secret123' }).success).toBe(false);
    }
  });

  it('rejects short passwords on setup', () => {
    const result = setupSchema.safeParse({ username: 'admin', displayName: '管理员', password: '12345' });
    expect(result.success).toBe(false);
  });

  it('accepts any non-empty password on login for existing accounts', () => {
    const result = loginSchema.safeParse({ username: 'admin', password: 'x' });
    expect(result.success).toBe(true);
  });
});
