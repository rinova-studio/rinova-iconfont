import { describe, expect, it } from 'vitest';
import {
  LOGIN_LOG_DEFAULT_LIMIT,
  LOGIN_LOG_MAX_LIMIT,
  LOGIN_LOG_RETENTION_DAYS,
  LOGIN_LOG_RETENTION_MS,
  loginLogsQuerySchema,
  normalizeLoginLogUsernameFilter,
  parseLoginClientInfo,
} from '@src/shared/login-logs.js';

describe('login-logs shared helpers', () => {
  it('defines 90-day retention constants', () => {
    expect(LOGIN_LOG_RETENTION_DAYS).toBe(90);
    expect(LOGIN_LOG_RETENTION_MS).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it('normalizes username filters by trimming and lowercasing', () => {
    expect(normalizeLoginLogUsernameFilter('  Alice  ')).toBe('alice');
    expect(normalizeLoginLogUsernameFilter('   ')).toBeUndefined();
    expect(normalizeLoginLogUsernameFilter(null)).toBeUndefined();
  });

  it('parses desktop, mobile and CLI user-agents with independent null fields when unrecognized', () => {
    expect(
      parseLoginClientInfo(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toEqual({
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: 'Chrome 131',
    });

    expect(
      parseLoginClientInfo(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86',
      ),
    ).toEqual({
      deviceName: 'Windows 电脑',
      osName: 'Windows 10/11',
      browserName: 'Edge 131',
    });

    expect(
      parseLoginClientInfo(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({
      deviceName: 'iPhone',
      osName: 'iOS 18',
      browserName: 'Safari 18',
    });

    expect(parseLoginClientInfo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) CustomApp/1.0')).toEqual({
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: null,
    });

    expect(parseLoginClientInfo('Chrome/131.0.0.0')).toEqual({
      deviceName: null,
      osName: null,
      browserName: 'Chrome 131',
    });

    expect(parseLoginClientInfo('curl/8.7.0')).toEqual({
      deviceName: '命令行 / 脚本客户端',
      osName: null,
      browserName: 'curl 8',
    });

    expect(parseLoginClientInfo('')).toEqual({
      deviceName: null,
      osName: null,
      browserName: null,
    });

    expect(parseLoginClientInfo('CustomInternalAgent/1.0')).toEqual({
      deviceName: null,
      osName: null,
      browserName: null,
    });
  });

  it('validates login log query parameters and rejects inverted time bounds', () => {
    const defaults = loginLogsQuerySchema.parse({});
    expect(defaults).toEqual({
      username: undefined,
      status: 'all',
      from: undefined,
      to: undefined,
      limit: LOGIN_LOG_DEFAULT_LIMIT,
      offset: 0,
    });

    const filtered = loginLogsQuerySchema.parse({
      username: '  Alice  ',
      status: 'failed',
      from: '1700000000000',
      to: '1700086400000',
      limit: '25',
      offset: '10',
    });
    expect(filtered).toEqual({
      username: 'alice',
      status: 'failed',
      from: 1700000000000,
      to: 1700086400000,
      limit: 25,
      offset: 10,
    });

    const equalBounds = loginLogsQuerySchema.safeParse({
      from: '1700000000000',
      to: '1700000000000',
    });
    expect(equalBounds.success).toBe(false);

    const invertedBounds = loginLogsQuerySchema.safeParse({
      from: '1700086400000',
      to: '1700000000000',
    });
    expect(invertedBounds.success).toBe(false);

    const tooLargeLimit = loginLogsQuerySchema.safeParse({
      limit: String(LOGIN_LOG_MAX_LIMIT + 1),
    });
    expect(tooLargeLimit.success).toBe(false);
  });
});
