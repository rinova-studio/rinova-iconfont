import {
  ERROR_CODES,
  createUlid,
  sanitizeSessionUserAgent,
  type AuthUser,
  type LoginInput,
  type SetupInput,
} from '@rinova/shared';
import { eq, lt } from 'drizzle-orm';
import type { AppConfig } from '../../config.js';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { sessions, systemSettings, users } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import type { LoginLogsService } from '../login-logs/service.js';
import { hashPassword, verifyPassword } from './password.js';
import { createSessionToken, hashSessionToken } from './session.js';

const INITIALIZED_KEY = 'initialized';

export type UserRow = typeof users.$inferSelect;

export interface SessionClientMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface LoginBeforeCheckContext {
  username: string;
  ipAddress?: string;
  userAgent?: string;
}

export type LoginBeforeCheck = (context: LoginBeforeCheckContext) => void | Promise<void>;

export interface SessionResult {
  user: AuthUser;
  token: string;
  expiresAt: number;
}

export interface ResolvedSession {
  sessionId: string;
  user: AuthUser;
  isActive: boolean;
}

export interface AuthService {
  isInitialized(): boolean;
  setupAdmin(input: SetupInput, meta?: SessionClientMeta): Promise<SessionResult>;
  login(input: LoginInput, meta?: SessionClientMeta): Promise<SessionResult>;
  logout(sessionId: string): void;
  resolveSession(token: string, onExpired?: () => void, userAgent?: string): ResolvedSession | null;
}

export interface AuthServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  config: AppConfig;
  loginLogsService?: LoginLogsService;
  beforeLogin?: LoginBeforeCheck;
}

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    avatarPath: row.avatarPath ?? null,
  };
}

export function insertSession(
  orm: OrmDatabase,
  userId: string,
  token: string,
  ttlHours: number,
  now: number,
  userAgent?: string,
): number {
  const expiresAt = now + ttlHours * 60 * 60 * 1000;
  orm
    .insert(sessions)
    .values({
      id: createUlid(now),
      userId,
      tokenHash: hashSessionToken(token),
      userAgent: sanitizeSessionUserAgent(userAgent),
      expiresAt,
      createdAt: now,
      lastSeenAt: now,
    })
    .run();
  return expiresAt;
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const { sqlite, orm, config, loginLogsService, beforeLogin } = deps;

  function recordLoginSafely(
    input: Parameters<LoginLogsService['recordAttempt']>[0],
  ): void {
    if (!loginLogsService) {
      return;
    }
    try {
      loginLogsService.recordAttempt(input);
    } catch {
      // 日志写入失败不应改变登录认证结果或对外提示。
    }
  }

  function isRateLimitError(error: unknown): boolean {
    if (!(error instanceof AppError)) {
      return false;
    }
    return error.statusCode === 429 || error.code === ERROR_CODES.RATE_LIMITED;
  }

  function isInitialized(): boolean {
    const row = orm
      .select({ key: systemSettings.key })
      .from(systemSettings)
      .where(eq(systemSettings.key, INITIALIZED_KEY))
      .get();
    return row !== undefined;
  }

  return {
    isInitialized,

    async setupAdmin(input: SetupInput, meta?: SessionClientMeta): Promise<SessionResult> {
      const passwordHash = await hashPassword(input.password);
      const now = Date.now();
      const token = createSessionToken();

      return withImmediateTransaction(sqlite, () => {
        if (isInitialized()) {
          throw new AppError(
            409,
            ERROR_CODES.ALREADY_INITIALIZED,
            '系统已完成初始化，无法重复创建管理员',
          );
        }

        const userId = createUlid(now);
        orm
          .insert(users)
          .values({
            id: userId,
            username: input.username,
            passwordHash,
            displayName: input.displayName,
            avatarPath: null,
            role: 'admin',
            isActive: true,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        orm
          .insert(systemSettings)
          .values({
            key: INITIALIZED_KEY,
            valueJson: JSON.stringify(true),
            updatedAt: now,
          })
          .run();
        const expiresAt = insertSession(
          orm,
          userId,
          token,
          config.sessionTtlHours,
          now,
          meta?.userAgent,
        );

        return {
          user: {
            id: userId,
            username: input.username,
            displayName: input.displayName,
            role: 'admin',
            avatarPath: null,
          },
          token,
          expiresAt,
        };
      });
    },

    async login(input: LoginInput, meta?: SessionClientMeta): Promise<SessionResult> {
      if (beforeLogin) {
        try {
          await beforeLogin({
            username: input.username,
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          });
        } catch (error) {
          if (isRateLimitError(error)) {
            const matched = orm
              .select({ id: users.id, username: users.username, displayName: users.displayName })
              .from(users)
              .where(eq(users.username, input.username))
              .get();
            recordLoginSafely({
              userId: matched?.id ?? null,
              username: matched?.username ?? input.username,
              displayName: matched?.displayName ?? null,
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
              status: 'failed',
              failureReason: 'rate_limited',
            });
          }
          throw error;
        }
      }

      const row = orm.select().from(users).where(eq(users.username, input.username)).get();
      if (!row) {
        recordLoginSafely({
          userId: null,
          username: input.username,
          displayName: null,
          ipAddress: meta?.ipAddress,
          userAgent: meta?.userAgent,
          status: 'failed',
          failureReason: 'invalid_credentials',
        });
        throw new AppError(401, ERROR_CODES.INVALID_CREDENTIALS, '账号或密码错误');
      }

      const valid = await verifyPassword(input.password, row.passwordHash);
      if (!valid) {
        recordLoginSafely({
          userId: row.id,
          username: row.username,
          displayName: row.displayName,
          ipAddress: meta?.ipAddress,
          userAgent: meta?.userAgent,
          status: 'failed',
          failureReason: 'invalid_credentials',
        });
        throw new AppError(401, ERROR_CODES.INVALID_CREDENTIALS, '账号或密码错误');
      }

      if (!row.isActive) {
        recordLoginSafely({
          userId: row.id,
          username: row.username,
          displayName: row.displayName,
          ipAddress: meta?.ipAddress,
          userAgent: meta?.userAgent,
          status: 'failed',
          failureReason: 'account_disabled',
        });
        throw new AppError(
          403,
          ERROR_CODES.ACCOUNT_DISABLED,
          '该账号已被管理员停用，无法查看项目或下载历史包',
        );
      }

      const now = Date.now();
      const token = createSessionToken();
      const expiresAt = withImmediateTransaction(sqlite, () => {
        orm.delete(sessions).where(lt(sessions.expiresAt, now)).run();
        const nextExpiresAt = insertSession(
          orm,
          row.id,
          token,
          config.sessionTtlHours,
          now,
          meta?.userAgent,
        );
        recordLoginSafely({
          userId: row.id,
          username: row.username,
          displayName: row.displayName,
          ipAddress: meta?.ipAddress,
          userAgent: meta?.userAgent,
          status: 'success',
          failureReason: null,
        });
        return nextExpiresAt;
      });

      return { user: toAuthUser(row), token, expiresAt };
    },

    logout(sessionId: string): void {
      orm.delete(sessions).where(eq(sessions.id, sessionId)).run();
    },

    resolveSession(
      token: string,
      onExpired?: () => void,
      userAgent?: string,
    ): ResolvedSession | null {
      const tokenHash = hashSessionToken(token);
      const row = orm
        .select({ session: sessions, user: users })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(eq(sessions.tokenHash, tokenHash))
        .get();

      if (!row) {
        return null;
      }

      const now = Date.now();
      if (row.session.expiresAt <= now) {
        orm.delete(sessions).where(eq(sessions.id, row.session.id)).run();
        onExpired?.();
        return null;
      }

      const sanitizedUa = sanitizeSessionUserAgent(userAgent);
      const shouldTouch = now - row.session.lastSeenAt > 60_000;
      const shouldBackfillUa = !row.session.userAgent && sanitizedUa.length > 0;
      if (shouldTouch || shouldBackfillUa) {
        orm
          .update(sessions)
          .set({
            ...(shouldTouch ? { lastSeenAt: now } : {}),
            ...(shouldBackfillUa ? { userAgent: sanitizedUa } : {}),
          })
          .where(eq(sessions.id, row.session.id))
          .run();
      }

      return {
        sessionId: row.session.id,
        user: toAuthUser(row.user),
        isActive: row.user.isActive,
      };
    },
  };
}
