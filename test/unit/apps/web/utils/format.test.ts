import { describe, expect, it } from 'vitest';
import { formatClock, formatRecent, formatVersionLabel } from '@src/web/utils/format';

describe('formatVersionLabel', () => {
  it('keeps versions that already start with v/V unchanged', () => {
    expect(formatVersionLabel('v1')).toBe('v1');
    expect(formatVersionLabel('v1.2.3')).toBe('v1.2.3');
    expect(formatVersionLabel('V2.0')).toBe('V2.0');
  });

  it('prefixes numeric versions with v', () => {
    expect(formatVersionLabel('1.0.0')).toBe('v1.0.0');
    expect(formatVersionLabel('2')).toBe('v2');
  });

  it('handles empty or nullish values safely', () => {
    expect(formatVersionLabel('')).toBe('');
    expect(formatVersionLabel(null)).toBe('');
    expect(formatVersionLabel(undefined)).toBe('');
  });
});

describe('formatRecent', () => {
  // 按本地时区构造，结果不受运行环境时区影响。
  const at = (year: number, month: number, day: number, hour = 9, minute = 5) => new Date(year, month - 1, day, hour, minute).getTime();
  const now = at(2026, 12, 27, 0, 30);

  it('按自然日区分今天和昨天，不以 24 小时计算', () => {
    expect(formatRecent(at(2026, 12, 27, 0, 1), now)).toBe('今天 00:01');
    expect(formatRecent(at(2026, 12, 26, 23, 59), now)).toBe('昨天 23:59');
    expect(formatRecent(at(2026, 12, 26, 0, 0), now)).toBe('昨天 00:00');
    expect(formatRecent(at(2026, 12, 25, 23, 59), now)).toBe('12-25 23:59');
  });

  it('同年省略年份，跨年只写日期', () => {
    expect(formatRecent(at(2026, 1, 3), now)).toBe('01-03 09:05');
    expect(formatRecent(at(2025, 12, 31), now)).toBe('2025-12-31');
    expect(formatRecent(at(2025, 12, 31, 22, 8), at(2026, 1, 1, 8))).toBe('昨天 22:08');
  });

  it('时刻补齐两位', () => {
    expect(formatClock(at(2026, 5, 6, 7, 8))).toBe('07:08');
  });
});
