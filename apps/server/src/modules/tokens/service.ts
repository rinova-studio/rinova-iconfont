import { createHash, randomBytes } from 'node:crypto';
import {
  ERROR_CODES,
  createUlid,
  type ApiTokenItem,
  type AuthUser,
  type CreateApiTokenInput,
  type CreateApiTokenResponse,
} from '@rinova/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { apiTokens, users } from '../../db/schema.js';
import { AppError } from '../../errors.js';

export interface ResolvedApiToken {
  tokenId: string;
  user: AuthUser;
  isActive: boolean;
}

export interface TokensService {
  listTokens(userId: string): ApiTokenItem[];
  createToken(actor: AuthUser, input: CreateApiTokenInput): CreateApiTokenResponse;
  revokeToken(userId: string, tokenId: string): void;
  resolveToken(plainToken: string): ResolvedApiToken | null;
}

export interface TokensServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

const TOKEN_PREFIX = 'rin_';

function hashToken(plainToken: string): string {
  return createHash('sha256').update(plainToken, 'utf8').digest('hex');
}

function toApiTokenItem(row: typeof apiTokens.$inferSelect): ApiTokenItem {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt ?? null,
    expiresAt: row.expiresAt ?? null,
  };
}

export function createTokensService(deps: TokensServiceDeps): TokensService {
  const { orm } = deps;

  return {
    listTokens(userId: string): ApiTokenItem[] {
      const rows = orm
        .select()
        .from(apiTokens)
        .where(eq(apiTokens.userId, userId))
        .orderBy(desc(apiTokens.createdAt))
        .all();
      return rows.map(toApiTokenItem);
    },

    createToken(actor: AuthUser, input: CreateApiTokenInput): CreateApiTokenResponse {
      const now = Date.now();
      const rawSecret = randomBytes(28).toString('base64url');
      const plainToken = `${TOKEN_PREFIX}${rawSecret}`;
      const tokenPrefix = plainToken.slice(0, 12);
      const tokenHash = hashToken(plainToken);
      const expiresAt =
        typeof input.expiresInDays === 'number'
          ? now + input.expiresInDays * 24 * 60 * 60 * 1000
          : null;

      const id = createUlid();
      orm
        .insert(apiTokens)
        .values({
          id,
          userId: actor.id,
          name: input.name,
          tokenPrefix,
          tokenHash,
          createdAt: now,
          lastUsedAt: null,
          expiresAt,
        })
        .run();

      const row = orm.select().from(apiTokens).where(eq(apiTokens.id, id)).get()!;
      return {
        token: toApiTokenItem(row),
        plainToken,
      };
    },

    revokeToken(userId: string, tokenId: string): void {
      const existing = orm
        .select({ id: apiTokens.id })
        .from(apiTokens)
        .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
        .get();
      if (!existing) {
        throw new AppError(404, ERROR_CODES.API_TOKEN_NOT_FOUND, '访问令牌不存在或已撤销');
      }
      orm
        .delete(apiTokens)
        .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
        .run();
    },

    resolveToken(plainToken: string): ResolvedApiToken | null {
      const trimmed = plainToken.trim();
      if (!trimmed.startsWith(TOKEN_PREFIX) || trimmed.length < 16) {
        return null;
      }
      const tokenHash = hashToken(trimmed);
      const row = orm
        .select({
          tokenId: apiTokens.id,
          expiresAt: apiTokens.expiresAt,
          userId: users.id,
          username: users.username,
          displayName: users.displayName,
          role: users.role,
          avatarPath: users.avatarPath,
          isActive: users.isActive,
        })
        .from(apiTokens)
        .innerJoin(users, eq(apiTokens.userId, users.id))
        .where(eq(apiTokens.tokenHash, tokenHash))
        .get();

      if (!row) {
        return null;
      }

      const now = Date.now();
      if (row.expiresAt !== null && row.expiresAt <= now) {
        return null;
      }

      if (row.isActive) {
        orm
          .update(apiTokens)
          .set({ lastUsedAt: now })
          .where(eq(apiTokens.id, row.tokenId))
          .run();
      }

      return {
        tokenId: row.tokenId,
        isActive: row.isActive,
        user: {
          id: row.userId,
          username: row.username,
          displayName: row.displayName,
          role: row.role,
          avatarPath: row.avatarPath ?? null,
        },
      };
    },
  };
}
