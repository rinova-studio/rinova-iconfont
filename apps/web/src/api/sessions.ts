import type { UserSessionItem } from '@rinova/shared';
import { formatErrorMessage } from '../utils/error-messages';
import { ApiError, apiDelete, apiGet } from './client';

export interface UserSessionsResponse {
  sessions: UserSessionItem[];
}

export interface RevokeSessionOutcome {
  kind: 'stale' | 'failed';
  shouldRefresh: boolean;
  message: string;
}

export function sortUserSessions(sessions: readonly UserSessionItem[]): UserSessionItem[] {
  return [...sessions].sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) {
      return a.isCurrent ? -1 : 1;
    }
    return b.lastSeenAt - a.lastSeenAt || b.createdAt - a.createdAt;
  });
}

export function resolveRevokeErrorOutcome(error: unknown): RevokeSessionOutcome {
  if (
    error instanceof ApiError &&
    (error.status === 404 || error.code === 'SESSION_NOT_FOUND')
  ) {
    return {
      kind: 'stale',
      shouldRefresh: true,
      message: '目标设备登录状态已变化，已刷新列表。',
    };
  }
  return {
    kind: 'failed',
    shouldRefresh: false,
    message: formatErrorMessage(
      error,
      '请求失败，未能确认退出。请刷新列表查看最新状态后再操作。',
    ),
  };
}

export const sessionsApi = {
  list(): Promise<UserSessionsResponse> {
    return apiGet<UserSessionsResponse>('/api/profile/sessions');
  },

  revoke(sessionId: string): Promise<void> {
    return apiDelete<void>(`/api/profile/sessions/${encodeURIComponent(sessionId)}`);
  },
};
