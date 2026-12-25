import { describe, expect, it } from 'vitest';
import { adminCreateUserSchema, changePasswordSchema, setUserStatusSchema, updateProfileSchema } from '@src/shared/auth.js';

describe('profile and admin schemas', () => {
  it('defaults new admin-created accounts to the member role', () => {
    const parsed = adminCreateUserSchema.parse({ username: 'LinXi', displayName: ' 林溪 ' });
    expect(parsed).toEqual({ username: 'linxi', displayName: '林溪', role: 'member' });
  });

  it('accepts an explicit admin role and optional initial password, and rejects invalid inputs', () => {
    expect(adminCreateUserSchema.parse({ username: 'root', displayName: '管理员', role: 'admin' }).role).toBe('admin');
    expect(
      adminCreateUserSchema.parse({
        username: 'linxi',
        displayName: '林溪',
        password: 'InitPassword12',
      }).password,
    ).toBe('InitPassword12');
    expect(
      adminCreateUserSchema.safeParse({
        username: 'linxi',
        displayName: '林溪',
        password: '123',
      }).success,
    ).toBe(false);
    expect(adminCreateUserSchema.safeParse({ username: 'root', displayName: '管理员', role: 'owner' }).success).toBe(false);
  });

  it('validates profile, password and status payloads', () => {
    expect(updateProfileSchema.safeParse({ displayName: '' }).success).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'oldpass', newPassword: 'newpass1' }).success,
    ).toBe(true);
    expect(
      changePasswordSchema.safeParse({ currentPassword: '', newPassword: '123' }).success,
    ).toBe(false);
    expect(setUserStatusSchema.safeParse({ isActive: true }).success).toBe(true);
    expect(setUserStatusSchema.safeParse({ isActive: 'true' }).success).toBe(false);
  });
});
