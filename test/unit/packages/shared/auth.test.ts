import { describe, expect, it } from 'vitest';
import {
  MAX_SESSION_USER_AGENT_LENGTH,
  loginSchema,
  parseUserAgentSummary,
  sanitizeSessionUserAgent,
  setupSchema,
} from '@src/shared/auth.js';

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

describe('session user-agent parsing', () => {
  it('sanitizes control characters and truncates excessive user-agent strings', () => {
    const raw = `Mozilla/5.0\r\n\t(${'A'.repeat(600)})`;
    const sanitized = sanitizeSessionUserAgent(raw);
    expect(sanitized).not.toMatch(/[\r\n\t]/);
    expect(sanitized.length).toBe(MAX_SESSION_USER_AGENT_LENGTH);
  });

  it('recognizes common desktop and mobile OS / browser combinations', () => {
    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toEqual({
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: 'Chrome 131',
    });

    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
      ),
    ).toEqual({
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: 'Safari 18',
    });

    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86',
      ),
    ).toEqual({
      deviceName: 'Windows 电脑',
      osName: 'Windows 10/11',
      browserName: 'Edge 131',
    });

    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      ),
    ).toEqual({
      deviceName: 'Linux 设备',
      osName: 'Linux',
      browserName: 'Firefox 133',
    });

    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({
      deviceName: 'iPhone',
      osName: 'iOS 18',
      browserName: 'Safari 18',
    });
  });

  it('returns safe generic labels when user-agent is empty or unrecognized', () => {
    expect(parseUserAgentSummary('')).toEqual({
      deviceName: '通用登录设备',
      osName: '未知系统',
      browserName: '通用浏览器',
    });
    expect(parseUserAgentSummary('CustomInternalAgent/1.0')).toEqual({
      deviceName: '通用登录设备',
      osName: '未知系统',
      browserName: '通用浏览器',
    });
  });
});
