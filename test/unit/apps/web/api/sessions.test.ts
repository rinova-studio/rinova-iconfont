import type { UserSessionItem } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@src/web/api/client';
import { resolveRevokeErrorOutcome, sortUserSessions } from '@src/web/api/sessions';

const makeSession = (
  id: string,
  isCurrent: boolean,
  lastSeenAt: number,
): UserSessionItem => ({
  id,
  isCurrent,
  deviceName: '办公电脑',
  osName: 'Windows',
  browserName: 'Chrome',
  createdAt: 1000,
  lastSeenAt,
  expiresAt: 9000,
});

describe('sessions client helpers', () => {
  it('将当前设备始终排在首位，其余设备按最近活跃倒序排列', () => {
    const sorted = sortUserSessions([
      makeSession('b', false, 5000),
      makeSession('a', true, 2000),
      makeSession('c', false, 8000),
    ]);
    expect(sorted.map((s) => s.id)).toEqual(['a', 'c', 'b']);
  });

  it('目标已过期或已退出（404 SESSION_NOT_FOUND）时标记状态已变化并要求刷新列表', () => {
    const err = new ApiError(404, 'SESSION_NOT_FOUND', '会话不存在');
    expect(resolveRevokeErrorOutcome(err)).toEqual({
      kind: 'stale',
      shouldRefresh: true,
      message: '目标设备登录状态已变化，已刷新列表。',
    });
  });

  it('网络或服务端异常时不误报成功、不强制遮蔽原列表，提示刷新后核对', () => {
    const err = new ApiError(503, 'INTERNAL_ERROR', '服务暂时不可用');
    const outcome = resolveRevokeErrorOutcome(err);
    expect(outcome.kind).toBe('failed');
    expect(outcome.shouldRefresh).toBe(false);
    expect(outcome.message).toContain('服务暂时不可用');
  });
});
