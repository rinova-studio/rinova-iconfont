import { describe, expect, it } from 'vitest';
import {
  buildCalendarMonthGrid,
  formatIsoDate,
  formatMonthHeading,
  normalizeDateInputText,
  parseIsoDateParts,
  shiftCalendarMonth,
} from '@src/web/components/base/date-input';

describe('date-input helpers', () => {
  it('formats and parses strict YYYY-MM-DD dates', () => {
    expect(formatIsoDate(2026, 12, 5)).toBe('2026-12-05');
    expect(parseIsoDateParts('2026-12-24')).toEqual({ year: 2026, month: 12, day: 24 });
    expect(parseIsoDateParts('2026-02-29')).toBeNull();
    expect(parseIsoDateParts('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseIsoDateParts('2026/12/24')).toBeNull();
  });

  it('normalizes flexible user inputs into strict YYYY-MM-DD', () => {
    expect(normalizeDateInputText('')).toBe('');
    expect(normalizeDateInputText('   ')).toBe('');
    expect(normalizeDateInputText('2026-12-24')).toBe('2026-12-24');
    expect(normalizeDateInputText('2026/1/5')).toBe('2026-01-05');
    expect(normalizeDateInputText('2026.9.8')).toBe('2026-09-08');
    expect(normalizeDateInputText('20261224')).toBe('2026-12-24');
    expect(normalizeDateInputText('2026-02-30')).toBeNull();
    expect(normalizeDateInputText('abc')).toBeNull();
  });

  it('builds a 42-cell Monday-first calendar grid and shifts months across year boundaries', () => {
    expect(formatMonthHeading(2026, 1)).toBe('2026-01');
    expect(shiftCalendarMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftCalendarMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });

    // 2026-12-01 is Tuesday -> Monday is 2026-11-30
    const grid = buildCalendarMonthGrid(2026, 12, '2026-12-24');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toMatchObject({ iso: '2026-11-30', inCurrentMonth: false, isToday: false });
    expect(grid[1]).toMatchObject({ iso: '2026-12-01', inCurrentMonth: true, isToday: false });
    expect(grid.find((cell) => cell.iso === '2026-12-24')).toMatchObject({
      inCurrentMonth: true,
      isToday: true,
    });
  });
});
