import { createHash, randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ERROR_CODES,
  createUlid,
  parseUserAgentSummary,
  type AdminCreateUserInput,
  type AdminUser,
  type AuthUser,
  type ChangePasswordInput,
  type UpdateProfileInput,
  type UserSessionItem,
} from '@rinova/shared';
import { and, asc, eq, gt, lte } from 'drizzle-orm';
import type { AppConfig } from '../../config.js';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { sessions, users } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { getDataPaths } from '../../storage/paths.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { createSessionToken } from '../auth/session.js';
import { insertSession, toAuthUser, type SessionClientMeta, type UserRow } from '../auth/service.js';
import { AVATAR_MAX_BYTES, detectAvatarType } from './avatar.js';

const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export interface PasswordChangeResult {
  user: AuthUser;
  token: string;
  expiresAt: number;
}

export interface CreateUserResult {
  user: AdminUser;
  temporaryPassword: string;
}

export interface ResetPasswordResult {
  user: AdminUser;
  temporaryPassword: string;
}

export interface UsersService {
  updateProfile(userId: string, input: UpdateProfileInput): AuthUser;
  updateAvatar(userId: string, buffer: Buffer): AuthUser;
  removeAvatar(userId: string): AuthUser;
  changePassword(
    userId: string,
    input: ChangePasswordInput,
    meta?: SessionClientMeta,
  ): Promise<PasswordChangeResult>;
  listSessions(userId: string, currentSessionId: string): UserSessionItem[];
  revokeSession(userId: string, currentSessionId: string, targetSessionId: string): void;
  listUsers(): AdminUser[];
  createUser(input: AdminCreateUserInput): Promise<CreateUserResult>;
  setUserActive(adminId: string, targetId: string, isActive: boolean): AdminUser;
  resetPassword(targetId: string): Promise<ResetPasswordResult>;
}

export interface UsersServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  config: AppConfig;
}

export function generateTemporaryPassword(length = 12): string {
  let password = '';
  for (let i = 0; i < length; i += 1) {
    password += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return password;
}

export function toAdminUser(row: UserRow): AdminUser {
  return {
    ...toAuthUser(row),
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export function createUsersService(deps: UsersServiceDeps): UsersService {
  const { sqlite, orm, config } = deps;
  const paths = getDataPaths(config.dataDir);

  function findUser(userId: string): UserRow {
    const row = orm.select().from(users).where(eq(users.id, userId)).get();
    if (!row) {
      throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, '用户不存在');
    }
    return row;
  }

  return {
    updateProfile(userId: string, input: UpdateProfileInput): AuthUser {
      findUser(userId);
      const now = Date.now();
      orm
        .update(users)
        .set({ displayName: input.displayName, updatedAt: now })
        .where(eq(users.id, userId))
        .run();
      return toAuthUser(findUser(userId));
    },

    updateAvatar(userId: string, buffer: Buffer): AuthUser {
      if (buffer.length > AVATAR_MAX_BYTES) {
        throw new AppError(413, ERROR_CODES.AVATAR_TOO_LARGE, '头像文件不能超过 1 MB');
      }
      const extension = detectAvatarType(buffer);
      if (!extension) {
        throw new AppError(400, ERROR_CODES.INVALID_AVATAR, '头像仅支持 PNG、JPEG、WebP 格式');
      }
      const user = findUser(userId);
      const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
      const filename = `${userId}-${hash}.${extension}`;
      const relativePath = `avatars/${filename}`;
      const absolutePath = path.join(paths.avatarsDir, filename);

      fs.mkdirSync(paths.avatarsDir, { recursive: true });
      fs.writeFileSync(absolutePath, buffer);

      const now = Date.now();
      orm
        .update(users)
        .set({ avatarPath: relativePath, updatedAt: now })
        .where(eq(users.id, userId))
        .run();

      if (user.avatarPath && user.avatarPath !== relativePath && user.avatarPath.startsWith('avatars/')) {
        const oldFile = path.join(paths.avatarsDir, path.basename(user.avatarPath));
        try {
          fs.rmSync(oldFile, { force: true });
        } catch {
          void 0;
        }
      }

      return toAuthUser({ ...user, avatarPath: relativePath, updatedAt: now });
    },

    removeAvatar(userId: string): AuthUser {
      const user = findUser(userId);
      const now = Date.now();
      orm
        .update(users)
        .set({ avatarPath: null, updatedAt: now })
        .where(eq(users.id, userId))
        .run();

      if (user.avatarPath && user.avatarPath.startsWith('avatars/')) {
        const oldFile = path.join(paths.avatarsDir, path.basename(user.avatarPath));
        try {
          fs.rmSync(oldFile, { force: true });
        } catch {
          void 0;
        }
      }

      return toAuthUser({ ...user, avatarPath: null, updatedAt: now });
    },

    async changePassword(
      userId: string,
      input: ChangePasswordInput,
      meta?: SessionClientMeta,
    ): Promise<PasswordChangeResult> {
      const row = findUser(userId);
      const valid = await verifyPassword(input.currentPassword, row.passwordHash);
      if (!valid) {
        throw new AppError(400, ERROR_CODES.INVALID_CURRENT_PASSWORD, '当前密码错误，修改失败');
      }

      const passwordHash = await hashPassword(input.newPassword);
      const now = Date.now();
      const token = createSessionToken();

      return withImmediateTransaction(sqlite, () => {
        const current = findUser(userId);
        if (current.passwordHash !== row.passwordHash) {
          throw new AppError(400, ERROR_CODES.INVALID_CURRENT_PASSWORD, '当前密码错误，修改失败');
        }
        orm
          .update(users)
          .set({ passwordHash, updatedAt: now })
          .where(eq(users.id, userId))
          .run();
        orm.delete(sessions).where(eq(sessions.userId, userId)).run();
        const expiresAt = insertSession(
          orm,
          userId,
          token,
          config.sessionTtlHours,
          now,
          meta?.userAgent,
        );
        return {
          user: toAuthUser({ ...current, updatedAt: now }),
          token,
          expiresAt,
        };
      });
    },

    listSessions(userId: string, currentSessionId: string): UserSessionItem[] {
      findUser(userId);
      const now = Date.now();
      orm
        .delete(sessions)
        .where(and(eq(sessions.userId, userId), lte(sessions.expiresAt, now)))
        .run();

      const rows = orm
        .select()
        .from(sessions)
        .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
        .all();

      return rows
        .map((row): UserSessionItem => {
          const summary = parseUserAgentSummary(row.userAgent);
          return {
            id: row.id,
            deviceName: summary.deviceName,
            osName: summary.osName,
            browserName: summary.browserName,
            createdAt: row.createdAt,
            lastSeenAt: row.lastSeenAt,
            expiresAt: row.expiresAt,
            isCurrent: row.id === currentSessionId,
          };
        })
        .sort(
          (left, right) =>
            Number(right.isCurrent) - Number(left.isCurrent) ||
            right.lastSeenAt - left.lastSeenAt ||
            right.createdAt - left.createdAt ||
            right.id.localeCompare(left.id),
        );
    },

    revokeSession(userId: string, currentSessionId: string, targetSessionId: string): void {
      const normalizedTarget = targetSessionId.trim();
      if (!normalizedTarget) {
        throw new AppError(404, ERROR_CODES.SESSION_NOT_FOUND, '目标设备登录状态已变化或已退出');
      }
      if (normalizedTarget === currentSessionId) {
        throw new AppError(
          400,
          ERROR_CODES.CANNOT_REVOKE_CURRENT_SESSION,
          '不能在此退出当前登录设备，请使用退出登录按钮',
        );
      }

      withImmediateTransaction(sqlite, () => {
        findUser(userId);
        const existing = orm
          .select({ id: sessions.id, expiresAt: sessions.expiresAt })
          .from(sessions)
          .where(and(eq(sessions.id, normalizedTarget), eq(sessions.userId, userId)))
          .get();

        if (!existing) {
          throw new AppError(404, ERROR_CODES.SESSION_NOT_FOUND, '目标设备登录状态已变化或已退出');
        }

        const now = Date.now();
        orm
          .delete(sessions)
          .where(and(eq(sessions.id, normalizedTarget), eq(sessions.userId, userId)))
          .run();

        if (existing.expiresAt <= now) {
          throw new AppError(404, ERROR_CODES.SESSION_NOT_FOUND, '目标设备登录状态已过期或已退出');
        }
      });
    },

    listUsers(): AdminUser[] {
      return orm
        .select()
        .from(users)
        .orderBy(asc(users.createdAt), asc(users.id))
        .all()
        .map(toAdminUser);
    },

    async createUser(input: AdminCreateUserInput): Promise<CreateUserResult> {
      const temporaryPassword = input.password ?? generateTemporaryPassword();
      const passwordHash = await hashPassword(temporaryPassword);
      const now = Date.now();

      return withImmediateTransaction(sqlite, () => {
        const existing = orm
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, input.username))
          .get();
        if (existing) {
          throw new AppError(409, ERROR_CODES.USERNAME_TAKEN, '登录名已存在');
        }

        const id = createUlid(now);
        try {
          orm
            .insert(users)
            .values({
              id,
              username: input.username,
              passwordHash,
              displayName: input.displayName,
              avatarPath: null,
              role: input.role,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            })
            .run();
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new AppError(409, ERROR_CODES.USERNAME_TAKEN, '登录名已存在');
          }
          throw error;
        }

        return { user: toAdminUser(findUser(id)), temporaryPassword };
      });
    },

    setUserActive(adminId: string, targetId: string, isActive: boolean): AdminUser {
      return withImmediateTransaction(sqlite, () => {
        const target = findUser(targetId);
        if (target.id === adminId && !isActive) {
          throw new AppError(400, ERROR_CODES.CANNOT_DISABLE_SELF, '不能停用当前登录的账号');
        }
        const now = Date.now();
        orm
          .update(users)
          .set({ isActive, updatedAt: now })
          .where(eq(users.id, targetId))
          .run();
        if (!isActive) {
          orm.delete(sessions).where(eq(sessions.userId, targetId)).run();
        }
        return toAdminUser({ ...target, isActive, updatedAt: now });
      });
    },

    async resetPassword(targetId: string): Promise<ResetPasswordResult> {
      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await hashPassword(temporaryPassword);
      const now = Date.now();

      return withImmediateTransaction(sqlite, () => {
        const target = findUser(targetId);
        orm
          .update(users)
          .set({ passwordHash, updatedAt: now })
          .where(eq(users.id, targetId))
          .run();
        orm.delete(sessions).where(eq(sessions.userId, targetId)).run();
        return { user: toAdminUser({ ...target, updatedAt: now }), temporaryPassword };
      });
    },
  };
}
