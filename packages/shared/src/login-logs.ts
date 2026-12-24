import { z } from 'zod';
import { sanitizeSessionUserAgent } from './auth.js';

export const LOGIN_LOG_RETENTION_DAYS = 90;
export const LOGIN_LOG_RETENTION_MS = LOGIN_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const LOGIN_LOG_DEFAULT_LIMIT = 50;
export const LOGIN_LOG_MAX_LIMIT = 100;

export const loginLogStatusSchema = z.enum(['success', 'failed']);
export type LoginLogStatus = z.infer<typeof loginLogStatusSchema>;

export const loginFailureReasonSchema = z.enum([
  'invalid_credentials',
  'account_disabled',
  'rate_limited',
]);
export type LoginFailureReason = z.infer<typeof loginFailureReasonSchema>;

export const LOGIN_STATUS_LABELS: Readonly<Record<LoginLogStatus, string>> = {
  success: '成功',
  failed: '失败',
};

export const LOGIN_FAILURE_REASON_LABELS: Readonly<Record<LoginFailureReason, string>> = {
  invalid_credentials: '凭据错误',
  account_disabled: '账号停用',
  rate_limited: '触发限流',
};

export interface LoginClientInfo {
  deviceName: string | null;
  osName: string | null;
  browserName: string | null;
}

export interface LoginLogItem {
  id: string;
  userId: string | null;
  username: string;
  displayName: string | null;
  ipAddress: string | null;
  deviceName: string | null;
  osName: string | null;
  browserName: string | null;
  status: LoginLogStatus;
  failureReason: LoginFailureReason | null;
  createdAt: number;
}

export interface LoginLogsResponse {
  logs: LoginLogItem[];
  total: number;
  hasAny: boolean;
  retentionDays: number;
  limit: number;
  offset: number;
}

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

export function normalizeLoginLogUsernameFilter(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  return normalized.length > 0 ? normalized : undefined;
}

export const loginLogsQuerySchema = z
  .object({
    username: z.preprocess(
      (value) => {
        if (typeof value !== 'string') {
          return value === undefined ? undefined : value;
        }
        return normalizeLoginLogUsernameFilter(value);
      },
      z.string().max(64, '账号筛选长度不能超过 64 个字符').optional(),
    ),
    status: z.preprocess(emptyToUndefined, z.enum(['all', 'success', 'failed']).default('all')),
    from: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int('开始时间格式无效').min(0, '开始时间格式无效').optional(),
    ),
    to: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int('结束时间格式无效').min(0, '结束时间格式无效').optional(),
    ),
    limit: z.preprocess(
      emptyToUndefined,
      z.coerce
        .number()
        .int('分页大小格式无效')
        .min(1, '分页大小至少为 1')
        .max(LOGIN_LOG_MAX_LIMIT, `分页大小不能超过 ${LOGIN_LOG_MAX_LIMIT}`)
        .default(LOGIN_LOG_DEFAULT_LIMIT),
    ),
    offset: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int('偏移量格式无效').min(0, '偏移量不能为负数').default(0),
    ),
  })
  .refine(
    (value) => value.from === undefined || value.to === undefined || value.from < value.to,
    {
      path: ['from'],
      message: '开始时间不能晚于结束时间',
    },
  );

export type LoginLogsQueryInput = z.infer<typeof loginLogsQuerySchema>;

function extractMajorVersion(ua: string, pattern: RegExp): string | null {
  const match = pattern.exec(ua);
  const major = match?.[1]?.trim();
  return major && /^\d+$/.test(major) ? major : null;
}

/**
 * 独立解析登录日志所需的设备、操作系统与浏览器展示信息。
 * 无法识别的字段返回 null（前端展示为「未知」），不以占位文案掩盖，也不影响其余字段。
 */
export function parseLoginClientInfo(raw?: string | null): LoginClientInfo {
  const ua = sanitizeSessionUserAgent(raw);
  if (!ua) {
    return {
      deviceName: null,
      osName: null,
      browserName: null,
    };
  }

  let deviceName: string | null = null;
  let osName: string | null = null;

  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\//i.test(ua))) {
    deviceName = 'iPad';
    const ver = extractMajorVersion(ua, /OS (\d+)[._]/i);
    osName = ver ? `iPadOS ${ver}` : 'iPadOS';
  } else if (/iPhone|iPod/i.test(ua)) {
    deviceName = 'iPhone';
    const ver =
      extractMajorVersion(ua, /iPhone OS (\d+)[._]|OS (\d+)[._]/i) ??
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
  } else if (
    /curl|Wget|HTTPie|python-requests|undici|node-fetch|PostmanRuntime/i.test(ua)
  ) {
    deviceName = '命令行 / 脚本客户端';
  }

  let browserName: string | null = null;
  if (/Edg(?:e|A|iOS)?\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /Edg(?:e|A|iOS)?\/(\d+)/i);
    browserName = ver ? `Edge ${ver}` : 'Edge';
  } else if (/OPR\/(\d+)|Opera\/(\d+)/i.test(ua)) {
    const ver =
      extractMajorVersion(ua, /OPR\/(\d+)/i) ?? extractMajorVersion(ua, /Opera\/(\d+)/i);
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
    const ver = extractMajorVersion(ua, /curl\/(\d+)/i);
    browserName = ver ? `curl ${ver}` : 'curl';
  } else if (/Wget\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /Wget\/(\d+)/i);
    browserName = ver ? `Wget ${ver}` : 'Wget';
  } else if (/HTTPie\/(\d+)/i.test(ua)) {
    const ver = extractMajorVersion(ua, /HTTPie\/(\d+)/i);
    browserName = ver ? `HTTPie ${ver}` : 'HTTPie';
  } else if (/PostmanRuntime/i.test(ua)) {
    browserName = 'Postman';
  }

  return {
    deviceName,
    osName,
    browserName,
  };
}
