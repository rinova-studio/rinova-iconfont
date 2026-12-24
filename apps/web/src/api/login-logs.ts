import {
  LOGIN_FAILURE_REASON_LABELS,
  LOGIN_STATUS_LABELS,
  normalizeLoginLogUsernameFilter,
  type LoginFailureReason,
  type LoginLogStatus,
  type LoginLogsResponse,
} from '@rinova/shared';
import { ApiError, apiGet } from './client';

export type LoginLogStatusFilter = 'all' | LoginLogStatus;

export interface LoginLogsFilterDraft {
  username: string;
  status: LoginLogStatusFilter;
  startDate: string;
  endDate: string;
}

export interface LoginLogsPagination {
  limit?: number;
  offset?: number;
}

const DATE_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseCalendarDate(value: string): { year: number; month: number; day: number } | null {
  const trimmed = value.trim();
  const match = DATE_INPUT_PATTERN.exec(trimmed);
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
 * 解析查看者本地时区开始日期的零点毫秒时间戳（含当天）。
 */
export function parseLocalDateStartMs(dateStr: string): number | null {
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) {
    return null;
  }
  return new Date(parsed.year, parsed.month - 1, parsed.day, 0, 0, 0, 0).getTime();
}

/**
 * 解析查看者本地时区结束日期次日零点毫秒时间戳（作为开区间上界，含结束日全天、排除次日零点）。
 */
export function parseLocalDateEndExclusiveMs(dateStr: string): number | null {
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) {
    return null;
  }
  return new Date(parsed.year, parsed.month - 1, parsed.day + 1, 0, 0, 0, 0).getTime();
}

export function validateLoginLogsDateRange(startDate: string, endDate: string): string | null {
  const hasStart = startDate.trim().length > 0;
  const hasEnd = endDate.trim().length > 0;
  const startMs = hasStart ? parseLocalDateStartMs(startDate) : null;
  const endStartMs = hasEnd ? parseLocalDateStartMs(endDate) : null;

  if (hasStart && startMs === null) {
    return '开始日期格式无效，请使用 YYYY-MM-DD';
  }
  if (hasEnd && endStartMs === null) {
    return '结束日期格式无效，请使用 YYYY-MM-DD';
  }
  if (startMs !== null && endStartMs !== null && startMs > endStartMs) {
    return '开始日期不能晚于结束日期，请修正后重试';
  }
  return null;
}

export function hasActiveLoginLogFilters(filters: LoginLogsFilterDraft): boolean {
  return (
    filters.username.trim().length > 0 ||
    filters.status !== 'all' ||
    filters.startDate.trim().length > 0 ||
    filters.endDate.trim().length > 0
  );
}

export function buildLoginLogsSearchParams(
  filters: LoginLogsFilterDraft,
  pagination: LoginLogsPagination = {},
): { params: URLSearchParams | null; error: string | null } {
  const dateError = validateLoginLogsDateRange(filters.startDate, filters.endDate);
  if (dateError) {
    return { params: null, error: dateError };
  }

  const params = new URLSearchParams();
  const normalizedUsername = normalizeLoginLogUsernameFilter(filters.username);
  if (normalizedUsername) {
    params.set('username', normalizedUsername);
  }
  if (filters.status !== 'all') {
    params.set('status', filters.status);
  }
  if (filters.startDate.trim()) {
    const from = parseLocalDateStartMs(filters.startDate);
    if (from !== null) {
      params.set('from', String(from));
    }
  }
  if (filters.endDate.trim()) {
    const to = parseLocalDateEndExclusiveMs(filters.endDate);
    if (to !== null) {
      params.set('to', String(to));
    }
  }
  if (pagination.limit !== undefined) {
    params.set('limit', String(pagination.limit));
  }
  if (pagination.offset !== undefined && pagination.offset > 0) {
    params.set('offset', String(pagination.offset));
  }

  return { params, error: null };
}

export function formatLoginLogDisplayName(displayName: string | null): string {
  const trimmed = displayName?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : '—';
}

export function formatLoginLogClientField(value: string | null): string {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : '未知';
}

export function formatLoginLogStatus(status: LoginLogStatus): string {
  return LOGIN_STATUS_LABELS[status];
}

export function formatLoginLogFailureReason(
  status: LoginLogStatus,
  reason: LoginFailureReason | null,
): string {
  if (status === 'success' || !reason) {
    return '—';
  }
  return LOGIN_FAILURE_REASON_LABELS[reason] ?? '—';
}

export function isLoginLogsAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export const loginLogsApi = {
  list(
    filters: LoginLogsFilterDraft,
    pagination: LoginLogsPagination = {},
  ): Promise<LoginLogsResponse> {
    const { params, error } = buildLoginLogsSearchParams(filters, pagination);
    if (error || !params) {
      return Promise.reject(new Error(error ?? '筛选条件无效'));
    }
    const query = params.toString();
    return apiGet<LoginLogsResponse>(`/api/admin/login-logs${query ? `?${query}` : ''}`);
  },
};
