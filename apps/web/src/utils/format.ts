export function formatDate(value: number): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDateTime(value: number): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDateTimeSeconds(value: number): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatClock(value: number): string {
  const date = new Date(value);
  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
}

// 列表里的最近时间。当天和昨天直接写明，其余显示日期。
export function formatRecent(value: number, now = Date.now()): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(value)) / 86_400_000);
  if (days === 0) return `今天 ${formatClock(value)}`;
  if (days === 1) return `昨天 ${formatClock(value)}`;
  const date = formatDate(value);
  return new Date(value).getFullYear() === new Date(now).getFullYear() ? `${date.slice(5)} ${formatClock(value)}` : date;
}

export function formatUnicode(unicode: number | null): string {
  if (unicode === null) {
    return 'SVG';
  }
  return `U+${unicode.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function formatVersionLabel(version: string | null | undefined): string {
  const trimmed = (version ?? '').trim();
  if (!trimmed) {
    return '';
  }
  return /^v/i.test(trimmed) ? trimmed : `v${trimmed}`;
}
