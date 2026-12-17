import type {
  UpdateSearchScopeInput,
  UserSearchScopeResponse,
} from './types.js';
import { ERROR_CODES } from '@rinova/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { iconSources, userSearchScopes, users } from '../../db/schema.js';
import { AppError } from '../../errors.js';
import { SOURCE_ERROR_CODES } from './adapter.js';

function parseSourceIds(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const ids: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && item.length > 0 && !ids.includes(item)) {
        ids.push(item);
      }
    }
    return ids;
  } catch {
    return [];
  }
}

function listTeamDefaultSourceIds(orm: OrmDatabase): string[] {
  return orm
    .select({ id: iconSources.id })
    .from(iconSources)
    .where(and(eq(iconSources.enabled, true), eq(iconSources.isDefaultScope, true)))
    .orderBy(asc(iconSources.code), asc(iconSources.id))
    .all()
    .map((row) => row.id);
}

function listEnabledSourceIdSet(orm: OrmDatabase): Set<string> {
  const rows = orm
    .select({ id: iconSources.id })
    .from(iconSources)
    .where(eq(iconSources.enabled, true))
    .all();
  return new Set(rows.map((row) => row.id));
}

export function filterEnabledSourceIds(orm: OrmDatabase, requestedIds: string[]): string[] {
  const enabled = listEnabledSourceIdSet(orm);
  const result: string[] = [];
  for (const id of requestedIds) {
    if (enabled.has(id) && !result.includes(id)) {
      result.push(id);
    }
  }
  return result;
}

export function getUserSearchScope(orm: OrmDatabase, userId: string): UserSearchScopeResponse {
  const teamDefaultSourceIds = listTeamDefaultSourceIds(orm);
  const row = orm
    .select()
    .from(userSearchScopes)
    .where(eq(userSearchScopes.userId, userId))
    .get();
  const useTeamDefault = row ? row.useTeamDefault : true;
  const sourceIds = row ? parseSourceIds(row.sourceIdsJson) : [];
  let effectiveSourceIds: string[];
  if (useTeamDefault) {
    effectiveSourceIds = teamDefaultSourceIds;
  } else {
    effectiveSourceIds = filterEnabledSourceIds(orm, sourceIds);
  }
  return {
    useTeamDefault,
    sourceIds,
    teamDefaultSourceIds,
    effectiveSourceIds,
  };
}

export function setUserSearchScope(
  orm: OrmDatabase,
  userId: string,
  input: UpdateSearchScopeInput,
  now: number = Date.now(),
): UserSearchScopeResponse {
  const user = orm.select({ id: users.id }).from(users).where(eq(users.id, userId)).get();
  if (!user) {
    throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, '用户不存在');
  }
  const existing = orm
    .select()
    .from(userSearchScopes)
    .where(eq(userSearchScopes.userId, userId))
    .get();
  const useTeamDefault = input.useTeamDefault === true;
  const desiredSourceIds =
    input.sourceIds ?? (existing ? parseSourceIds(existing.sourceIdsJson) : []);
  const deduped: string[] = [];
  for (const id of desiredSourceIds) {
    if (!deduped.includes(id)) {
      deduped.push(id);
    }
  }
  if (deduped.length > 0) {
    const found = orm
      .select({ id: iconSources.id })
      .from(iconSources)
      .where(inArray(iconSources.id, deduped))
      .all();
    const foundSet = new Set(found.map((row) => row.id));
    const unknownSourceIds = deduped.filter((id) => !foundSet.has(id));
    if (unknownSourceIds.length > 0) {
      throw new AppError(
        400,
        SOURCE_ERROR_CODES.SOURCE_NOT_FOUND,
        '搜索范围包含不存在的图标源',
        { unknownSourceIds },
      );
    }
  }
  const values = {
    useTeamDefault,
    sourceIdsJson: JSON.stringify(deduped),
    updatedAt: now,
  };
  orm
    .insert(userSearchScopes)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: userSearchScopes.userId,
      set: values,
    })
    .run();
  return getUserSearchScope(orm, userId);
}
