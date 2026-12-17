import { z } from 'zod';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, '登录名长度需为 2–32 个字符')
  .max(32, '登录名长度需为 2–32 个字符')
  .regex(
    /^[a-z0-9][a-z0-9._-]*$/,
    '登录名仅支持小写字母、数字、点、下划线和连字符，且需以字母或数字开头',
  );

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, '请填写显示昵称')
  .max(40, '显示昵称不能超过 40 个字符');

export const passwordSchema = z
  .string()
  .min(6, '密码长度至少 6 位')
  .max(128, '密码长度不能超过 128 位');

export const setupSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1, '请填写密码'),
});

export type SetupInput = z.infer<typeof setupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export type UserRole = 'admin' | 'member';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  avatarPath: string | null;
}
