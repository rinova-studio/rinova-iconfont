export const EMPTY_SELECT_SENTINEL = '__RINOVA_EMPTY_SELECT__';

export function toInternalSelectValue(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return EMPTY_SELECT_SENTINEL;
  }
  return value;
}

export function fromInternalSelectValue(value: string | null | undefined): string {
  if (!value || value === EMPTY_SELECT_SENTINEL) {
    return '';
  }
  return value;
}
