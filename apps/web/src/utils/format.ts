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
