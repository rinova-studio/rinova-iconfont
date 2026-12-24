export interface CalendarDayCell {
  iso: string;
  year: number;
  month: number;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export const CALENDAR_WEEKDAYS_ZH = ['一', '二', '三', '四', '五', '六', '日'] as const;

const STRICT_ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FLEXIBLE_DATE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const COMPACT_DATE = /^(\d{4})(\d{2})(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

export function formatLocalTodayIso(now: Date = new Date()): string {
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function parseIsoDateParts(
  value: string,
): { year: number; month: number; day: number } | null {
  const match = STRICT_ISO_DATE.exec(value.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * 将用户手工输入的日期文本规范化为 YYYY-MM-DD。
 * 接受 YYYY-MM-DD、YYYY/M/D、YYYY.M.D、YYYYMMDD；空串返回 ''；无法解析返回 null。
 */
export function normalizeDateInputText(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  const flex = FLEXIBLE_DATE.exec(trimmed) ?? COMPACT_DATE.exec(trimmed);
  if (!flex) {
    return null;
  }
  const year = Number(flex[1]);
  const month = Number(flex[2]);
  const day = Number(flex[3]);
  const iso = formatIsoDate(year, month, day);
  return parseIsoDateParts(iso) ? iso : null;
}

export function formatMonthHeading(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}`;
}

export function shiftCalendarMonth(
  year: number,
  month: number,
  deltaMonths: number,
): { year: number; month: number } {
  const next = new Date(year, month - 1 + deltaMonths, 1);
  return {
    year: next.getFullYear(),
    month: next.getMonth() + 1,
  };
}

/**
 * 构建 6 周 × 7 列的本地月历网格（周一为一周起始）。
 */
export function buildCalendarMonthGrid(
  year: number,
  month: number,
  todayIso: string = formatLocalTodayIso(),
): CalendarDayCell[] {
  const firstDay = new Date(year, month - 1, 1);
  const mondayBasedOffset = (firstDay.getDay() + 6) % 7;
  const cells: CalendarDayCell[] = [];

  for (let index = 0; index < 42; index += 1) {
    const cellDate = new Date(year, month - 1, 1 - mondayBasedOffset + index);
    const cellYear = cellDate.getFullYear();
    const cellMonth = cellDate.getMonth() + 1;
    const cellDay = cellDate.getDate();
    const iso = formatIsoDate(cellYear, cellMonth, cellDay);
    cells.push({
      iso,
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      inCurrentMonth: cellYear === year && cellMonth === month,
      isToday: iso === todayIso,
    });
  }

  return cells;
}
