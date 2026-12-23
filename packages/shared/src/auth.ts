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

export const roleSchema = z.enum(['admin', 'member']);

export const updateProfileSchema = z.object({
  displayName: displayNameSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请填写当前密码'),
  newPassword: passwordSchema,
});

export const adminCreateUserSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  role: roleSchema.default('member'),
  password: passwordSchema.optional(),
});

export const setUserStatusSchema = z.object({
  isActive: z.boolean(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;
export type SetUserStatusInput = z.infer<typeof setUserStatusSchema>;

export const AVATAR_UPLOAD_MAX_BYTES = 1_000_000;
export const MAX_SESSION_USER_AGENT_LENGTH = 512;

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  avatarPath: string | null;
}

export interface AdminUser extends AuthUser {
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserSessionSummary {
  deviceName: string;
  osName: string;
  browserName: string;
}

export interface UserSessionItem extends UserSessionSummary {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  isCurrent: boolean;
}

export function sanitizeSessionUserAgent(raw?: string | null): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SESSION_USER_AGENT_LENGTH);
}

function extractMajorVersion(ua: string, pattern: RegExp): string | null {
  const match = pattern.exec(ua);
  const major = match?.[1]?.trim();
  return major && /^\d+$/.test(major) ? major : null;
}

export function parseUserAgentSummary(raw?: string | null): UserSessionSummary {
  const ua = sanitizeSessionUserAgent(raw);
  if (!ua) {
    return {
      deviceName: '通用登录设备',
      osName: '未知系统',
      browserName: '通用浏览器',
    };
  }

  let deviceName = '通用登录设备';
  let osName = '未知系统';

  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\//i.test(ua))) {
    deviceName = 'iPad';
    const ver = extractMajorVersion(ua, /OS (\d+)[._]/i);
    osName = ver ? `iPadOS ${ver}` : 'iPadOS';
  } else if (/iPhone|iPod/i.test(ua)) {
    deviceName = 'iPhone';
    const ver = extractMajorVersion(ua, /iPhone OS (\d+)[._]|OS (\d+)[._]/i) ??
      (/OS (\d+)[._]/i.exec(ua)?.[1] ?? null);
    osName = ver ? `iOS ${ver}` : 'iOS';
  } else if (/Android/i.test(ua)) {
    deviceName = /Mobile/i.test(ua) ? 'Android 手机' : 'Android 设备';
    const ver = extractMajorVersion(ua, /Android (\d+)/i);
    osName = ver ? `Android ${ver}` : 'Android';
  } else if (/CrOS/i.test(ua)) {
    deviceName = 'Chromebook';
    osName = 'ChromeOS';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    deviceName = 'Mac 电脑';
    osName = 'macOS';
  } else if (/Windows NT/i.test(ua)) {
    deviceName = 'Windows 电脑';
    if (/Windows NT 10\.0/i.test(ua)) {
      osName = 'Windows 10/11';
    } else if (/Windows NT 6\.3/i.test(ua)) {
      osName = 'Windows 8.1';
    } else if (/Windows NT 6\.1/i.test(ua)) {
      osName = 'Windows 7';
    } else {
      osName = 'Windows';
    }
  } else if (/Linux|X11/i.test(ua)) {
    deviceName = 'Linux 设备';
    osName = 'Linux';
  } else if (/curl|Wget|HTTPie|python-requests|undici|node-fetch|PostmanRuntime/i.test(ua)) {
    deviceName = '命令行 / 脚本客户端';
    osName = '通用环境';
  }

  let browserName = '通用浏览器';
  if (/Edg(?:e|A|iOS)?\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /Edg(?:e|A|iOS)?\/(\d+)/i);
    browserName = ver ? `Edge ${ver}` : 'Edge';
  } else if (/OPR\/(\d+)|Opera\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /OPR\/(\d+)/i) ?? extractMajorVersion(ua, /Opera\/(\d+)/i);
    browserName = ver ? `Opera ${ver}` : 'Opera';
  } else if (/Firefox\/(\d+)|FxiOS\/(\d+)/i.test(ua)) {
    const ver =
      extractMajorVersion(ua, /Firefox\/(\d+)/i) ?? extractMajorVersion(ua, /FxiOS\/(\d+)/i);
    browserName = ver ? `Firefox ${ver}` : 'Firefox';
  } else if (/Electron\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /Electron\/(\d+)/i);
    browserName = ver ? `Electron ${ver}` : 'Electron';
  } else if (/CriOS\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /CriOS\/(\d+)/i);
    browserName = ver ? `Chrome ${ver}` : 'Chrome';
  } else if (/Chrome\/(\d+)/i.test(ua) && !/Chromium\//i.test(ua)) {
    const ver = extractMajorVersion(ua, /Chrome\/(\d+)/i);
    browserName = ver ? `Chrome ${ver}` : 'Chrome';
  } else if (/Chromium\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /Chromium\/(\d+)/i);
    browserName = ver ? `Chromium ${ver}` : 'Chromium';
  } else if (/Safari\//i.test(ua) && /Version\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /Version\/(\d+)/i);
    browserName = ver ? `Safari ${ver}` : 'Safari';
  } else if (/Safari\//i.test(ua) && /AppleWebKit\//i.test(ua)) {
    browserName = 'Safari';
  } else if (/curl\/(\d+)/i.test(ua)) {
    browserName = 'curl';
  } else if (/PostmanRuntime/i.test(ua)) {
    browserName = 'Postman';
  }

  return {
    deviceName,
    osName,
    browserName,
  };
}
