import {
  ERROR_CODES,
  createUlid,
  type CreateGroupInput,
  type GroupItem,
  type GroupsResponse,
  type UpdateGroupInput,
} from '@rinova/shared';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectGroups, projectIcons, projects } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { assertProjectActive, requireProjectRow } from '../projects/service.js';

export type GroupRow = typeof projectGroups.$inferSelect;

export interface GroupsService {
  listGroups(projectId: string): GroupsResponse;
  createGroup(projectId: string, input: CreateGroupInput): GroupItem;
  renameGroup(projectId: string, groupId: string, input: UpdateGroupInput): GroupItem;
  deleteGroup(projectId: string, groupId: string): void;
}

export interface GroupsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

function requireGroupRow(orm: OrmDatabase, projectId: string, groupId: string): GroupRow {
  const row = orm
    .select()
    .from(projectGroups)
    .where(and(eq(projectGroups.id, groupId), eq(projectGroups.projectId, projectId)))
    .get();
  if (!row) {
    throw new AppError(404, ERROR_CODES.GROUP_NOT_FOUND, '分组不存在');
  }
  return row;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

function countGroupIcons(orm: OrmDatabase, projectId: string, groupId: string): number {
  const row = orm
    .select({ count: sql<number>`count(*)` })
    .from(projectIcons)
    .where(and(eq(projectIcons.projectId, projectId), eq(projectIcons.groupId, groupId)))
    .get();
  return row?.count ?? 0;
}

export function createGroupsService(deps: GroupsServiceDeps): GroupsService {
  const { sqlite, orm } = deps;

  function touchProject(projectId: string, now: number): void {
    orm
      .update(projects)
      .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
      .where(eq(projects.id, projectId))
      .run();
  }

  return {
    listGroups(projectId: string): GroupsResponse {
      requireProjectRow(orm, projectId);
      const rows = orm
        .select()
        .from(projectGroups)
        .where(eq(projectGroups.projectId, projectId))
        .orderBy(asc(projectGroups.sortOrder), asc(projectGroups.createdAt), asc(projectGroups.id))
        .all();

      const countRows = orm
        .select({ groupId: projectIcons.groupId, count: sql<number>`count(*)` })
        .from(projectIcons)
        .where(eq(projectIcons.projectId, projectId))
        .groupBy(projectIcons.groupId)
        .all();
      const counts = new Map<string | null, number>(
        countRows.map((row) => [row.groupId ?? null, row.count]),
      );

      const groups: GroupItem[] = rows.map((row) => ({
        id: row.id,
        projectId: row.projectId,
        name: row.name,
        sortOrder: row.sortOrder,
        iconCount: counts.get(row.id) ?? 0,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
      return { groups, ungroupedCount: counts.get(null) ?? 0 };
    },

    createGroup(projectId: string, input: CreateGroupInput): GroupItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);

        const duplicate = orm
          .select({ id: projectGroups.id })
          .from(projectGroups)
          .where(and(eq(projectGroups.projectId, projectId), eq(projectGroups.name, input.name)))
          .get();
        if (duplicate) {
          throw new AppError(409, ERROR_CODES.GROUP_NAME_TAKEN, '分组名称已存在');
        }

        const maxRow = orm
          .select({ max: sql<number>`coalesce(max(${projectGroups.sortOrder}), -1)` })
          .from(projectGroups)
          .where(eq(projectGroups.projectId, projectId))
          .get();
        const now = Date.now();
        const row: GroupRow = {
          id: createUlid(now),
          projectId,
          name: input.name,
          sortOrder: (maxRow?.max ?? -1) + 1,
          createdAt: now,
          updatedAt: now,
        };
        try {
          orm.insert(projectGroups).values(row).run();
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new AppError(409, ERROR_CODES.GROUP_NAME_TAKEN, '分组名称已存在');
          }
          throw error;
        }
        touchProject(projectId, now);
        return { ...row, iconCount: 0 };
      });
    },

    renameGroup(projectId: string, groupId: string, input: UpdateGroupInput): GroupItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const group = requireGroupRow(orm, projectId, groupId);

        const duplicate = orm
          .select({ id: projectGroups.id })
          .from(projectGroups)
          .where(
            and(
              eq(projectGroups.projectId, projectId),
              eq(projectGroups.name, input.name),
              ne(projectGroups.id, groupId),
            ),
          )
          .get();
        if (duplicate) {
          throw new AppError(409, ERROR_CODES.GROUP_NAME_TAKEN, '分组名称已存在');
        }

        const now = Date.now();
        try {
          orm
            .update(projectGroups)
            .set({ name: input.name, updatedAt: now })
            .where(eq(projectGroups.id, groupId))
            .run();
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new AppError(409, ERROR_CODES.GROUP_NAME_TAKEN, '分组名称已存在');
          }
          throw error;
        }
        touchProject(projectId, now);
        return {
          ...group,
          name: input.name,
          updatedAt: now,
          iconCount: countGroupIcons(orm, projectId, groupId),
        };
      });
    },

    deleteGroup(projectId: string, groupId: string): void {
      withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        requireGroupRow(orm, projectId, groupId);

        const now = Date.now();
        orm
          .update(projectIcons)
          .set({ groupId: null })
          .where(and(eq(projectIcons.projectId, projectId), eq(projectIcons.groupId, groupId)))
          .run();
        orm.delete(projectGroups).where(eq(projectGroups.id, groupId)).run();
        touchProject(projectId, now);
      });
    },
  };
}
