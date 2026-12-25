import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@src/web/api/client';
import {
  buildLoginLogsSearchParams,
  formatLoginLogClientField,
  formatLoginLogDisplayName,
  formatLoginLogFailureReason,
  formatLoginLogStatus,
  hasActiveLoginLogFilters,
  isLoginLogsAuthError,
  loginLogsApi,
  parseLocalDateEndExclusiveMs,
  parseLocalDateStartMs,
  validateLoginLogsDateRange,
} from '@src/web/api/login-logs';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('login-logs web api helpers', () => {
  it('converts local dates into inclusive start midnight and exclusive next-day midnight', () => {
    const start = parseLocalDateStartMs('2026-12-24');
    const endExclusive = parseLocalDateEndExclusiveMs('2026-12-24');
    expect(start).toBe(new Date(2026, 11, 24, 0, 0, 0, 0).getTime());
    expect(endExclusive).toBe(new Date(2026, 11, 25, 0, 0, 0, 0).getTime());
    expect(parseLocalDateStartMs('2026-02-30')).toBeNull();
    expect(parseLocalDateEndExclusiveMs('invalid')).toBeNull();
  });

  it('rejects inverted date ranges and allows single-ended or same-day ranges', () => {
    expect(validateLoginLogsDateRange('', '')).toBeNull();
    expect(validateLoginLogsDateRange('2026-12-24', '')).toBeNull();
    expect(validateLoginLogsDateRange('', '2026-12-24')).toBeNull();
    expect(validateLoginLogsDateRange('2026-12-24', '2026-12-24')).toBeNull();
    expect(validateLoginLogsDateRange('2026-12-20', '2026-12-24')).toBeNull();
    expect(validateLoginLogsDateRange('2026-12-25', '2026-12-24')).toBe(
      '开始日期不能晚于结束日期，请修正后重试',
    );
    expect(validateLoginLogsDateRange('2026/12/24', '')).toBe(
      '开始日期格式无效，请使用 YYYY-MM-DD',
    );
    expect(validateLoginLogsDateRange('', '2026-02-30')).toBe(
      '结束日期格式无效，请使用 YYYY-MM-DD',
    );
  });

  it('builds normalized query parameters and rejects before network call when date range is inverted', async () => {
    const built = buildLoginLogsSearchParams(
      {
        username: '  Alice  ',
        status: 'failed',
        startDate: '2026-12-24',
        endDate: '2026-12-24',
      },
      { limit: 50, offset: 50 },
    );
    expect(built.error).toBeNull();
    expect(built.params?.get('username')).toBe('alice');
    expect(built.params?.get('status')).toBe('failed');
    expect(built.params?.get('from')).toBe(String(new Date(2026, 11, 24, 0, 0, 0, 0).getTime()));
    expect(built.params?.get('to')).toBe(String(new Date(2026, 11, 25, 0, 0, 0, 0).getTime()));
    expect(built.params?.get('limit')).toBe('50');
    expect(built.params?.get('offset')).toBe('50');

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(
      loginLogsApi.list({
        username: '',
        status: 'all',
        startDate: '2026-12-25',
        endDate: '2026-12-24',
      }),
    ).rejects.toThrow('开始日期不能晚于结束日期');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('tracks active filter state, formats display values and classifies auth rejection errors', () => {
    expect(
      hasActiveLoginLogFilters({ username: '', status: 'all', startDate: '', endDate: '' }),
    ).toBe(false);
    expect(
      hasActiveLoginLogFilters({ username: 'admin', status: 'all', startDate: '', endDate: '' }),
    ).toBe(true);
    expect(
      hasActiveLoginLogFilters({ username: '', status: 'success', startDate: '', endDate: '' }),
    ).toBe(true);

    expect(formatLoginLogDisplayName('管理员')).toBe('管理员');
    expect(formatLoginLogDisplayName(null)).toBe('—');
    expect(formatLoginLogClientField('Mac 电脑')).toBe('Mac 电脑');
    expect(formatLoginLogClientField(null)).toBe('未知');
    expect(formatLoginLogStatus('success')).toBe('成功');
    expect(formatLoginLogStatus('failed')).toBe('失败');
    expect(formatLoginLogFailureReason('success', 'invalid_credentials')).toBe('—');
    expect(formatLoginLogFailureReason('failed', 'invalid_credentials')).toBe('凭据错误');
    expect(formatLoginLogFailureReason('failed', 'account_disabled')).toBe('账号停用');
    expect(formatLoginLogFailureReason('failed', 'rate_limited')).toBe('触发限流');

    expect(isLoginLogsAuthError(new ApiError(401, 'UNAUTHENTICATED', '未登录'))).toBe(true);
    expect(isLoginLogsAuthError(new ApiError(403, 'FORBIDDEN', '无权限'))).toBe(true);
    expect(isLoginLogsAuthError(new ApiError(500, 'INTERNAL_ERROR', '服务异常'))).toBe(false);
    expect(isLoginLogsAuthError(new Error('network'))).toBe(false);
  });
});
