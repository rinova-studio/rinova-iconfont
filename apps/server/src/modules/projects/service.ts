import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_FONT_CONFIG,
  ERROR_CODES,
  createUlid,
  type AuthUser,
  type CreateProjectInput,
  type DeleteProjectInput,
  type FontConfig,
  type FontConfigInput,
  type ProjectPreviewIcon,
  type ProjectStatus,
  type ProjectSummary,
  type UpdateProjectInput,
} from '@rinova/shared';
import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectIcons, projects, releaseIcons, releases } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { isProjectDraftChanged } from '../releases/draft-status.js';

export type ProjectRow = typeof projects.$inferSelect;

export interface ListProjectsQuery {
  q?: string;
  status?: ProjectStatus;
}

export interface ProjectsService {
  listProjects(query: ListProjectsQuery): ProjectSummary[];
  createProject(actor: AuthUser, input: CreateProjectInput): ProjectSummary;
  getProject(projectId: string): ProjectSummary;
  renameProject(projectId: string, input: UpdateProjectInput): ProjectSummary;
  updateFontConfig(projectId: string, actor: AuthUser, input: FontConfigInput): ProjectSummary;
  archiveProject(projectId: string, actor: AuthUser): ProjectSummary;
  unarchiveProject(projectId: string, actor: AuthUser): ProjectSummary;
  deleteProject(projectId: string, actor: AuthUser, input: DeleteProjectInput): void;
}

export interface ProjectsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  releasesDir?: string;
}

export function requireProjectRow(orm: OrmDatabase, projectId: string): ProjectRow {
  const row = orm.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!row) {
    throw new AppError(404, ERROR_CODES.PROJECT_NOT_FOUND, '项目不存在');
  }
  return row;
}

export function assertProjectActive(project: ProjectRow): void {
  if (project.status === 'archived') {
    throw new AppError(403, ERROR_CODES.PROJECT_ARCHIVED, '项目已归档，只读');
  }
}

export function parseFontConfig(json: string): FontConfig {
  try {
    const parsed = JSON.parse(json) as Partial<FontConfig>;
    return {
      ...DEFAULT_FONT_CONFIG,
      ...parsed,
      formats: Array.isArray(parsed.formats) ? parsed.formats : DEFAULT_FONT_CONFIG.formats,
    };
  } catch {
    return { ...DEFAULT_FONT_CONFIG, formats: [...DEFAULT_FONT_CONFIG.formats] };
  }
}

interface ProjectEnrichment {
  latestReleaseVersion: string | null;
  latestReleasePublishedAt: number | null;
  previewIcons: ProjectPreviewIcon[];
}

function buildProjectEnrichments(
  orm: OrmDatabase,
  rows: ProjectRow[],
): Map<string, ProjectEnrichment> {
  const result = new Map<string, ProjectEnrichment>();
  if (rows.length === 0) {
    return result;
  }

  const releaseIds = rows
    .map((row) => row.latestReleaseId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const releaseMetaById = new Map<string, { version: string; publishedAt: number }>();
  const releaseIconsByReleaseId = new Map<string, ProjectPreviewIcon[]>();

  if (releaseIds.length > 0) {
    const releaseRows = orm
      .select({
        id: releases.id,
        version: releases.version,
        publishedAt: releases.publishedAt,
      })
      .from(releases)
      .where(inArray(releases.id, releaseIds))
      .all();
    for (const rel of releaseRows) {
      releaseMetaById.set(rel.id, { version: rel.version, publishedAt: rel.publishedAt });
    }

    const relIconRows = orm
      .select({
        releaseId: releaseIcons.releaseId,
        slug: releaseIcons.slug,
        displayName: releaseIcons.displayName,
        mode: releaseIcons.mode,
        isMulticolor: releaseIcons.isMulticolor,
        originalSvg: releaseIcons.originalSvg,
        monochromeSvg: releaseIcons.monochromeSvg,
      })
      .from(releaseIcons)
      .where(inArray(releaseIcons.releaseId, releaseIds))
      .orderBy(asc(releaseIcons.slug))
      .all();
    for (const item of relIconRows) {
      const list = releaseIconsByReleaseId.get(item.releaseId) ?? [];
      if (list.length >= 12) {
        continue;
      }
      const useMono = Boolean(item.monochromeSvg) && item.mode === 'font';
      list.push({
        slug: item.slug,
        displayName: item.displayName || item.slug,
        svg: useMono ? item.monochromeSvg! : item.originalSvg,
        preserveColor: item.isMulticolor && !useMono,
      });
      releaseIconsByReleaseId.set(item.releaseId, list);
    }
  }

  const unreleasedProjectIds = rows
    .filter((row) => !row.latestReleaseId)
    .map((row) => row.id);
  const draftIconsByProjectId = new Map<string, ProjectPreviewIcon[]>();

  if (unreleasedProjectIds.length > 0) {
    const draftRows = orm
      .select({
        projectId: projectIcons.projectId,
        slug: projectIcons.slug,
        displayName: projectIcons.displayName,
        mode: projectIcons.mode,
        isMulticolor: projectIcons.isMulticolor,
        monochromeStale: projectIcons.monochromeStale,
        originalSvg: projectIcons.originalSvg,
        monochromeSvg: projectIcons.monochromeSvg,
      })
      .from(projectIcons)
      .where(inArray(projectIcons.projectId, unreleasedProjectIds))
      .orderBy(asc(projectIcons.slug))
      .all();
    for (const item of draftRows) {
      const list = draftIconsByProjectId.get(item.projectId) ?? [];
      if (list.length >= 5) {
        continue;
      }
      const useMono =
        Boolean(item.monochromeSvg) && !item.monochromeStale && item.mode === 'font';
      list.push({
        slug: item.slug,
        displayName: item.displayName || item.slug,
        svg: useMono ? item.monochromeSvg! : item.originalSvg,
        preserveColor: item.isMulticolor && !useMono,
      });
      draftIconsByProjectId.set(item.projectId, list);
    }
  }

  for (const row of rows) {
    if (row.latestReleaseId) {
      const meta = releaseMetaById.get(row.latestReleaseId);
      result.set(row.id, {
        latestReleaseVersion: meta?.version ?? null,
        latestReleasePublishedAt: meta?.publishedAt ?? null,
        previewIcons: releaseIconsByReleaseId.get(row.latestReleaseId) ?? [],
      });
    } else {
      result.set(row.id, {
        latestReleaseVersion: null,
        latestReleasePublishedAt: null,
        previewIcons: draftIconsByProjectId.get(row.id) ?? [],
      });
    }
  }

  return result;
}

function toProjectSummary(
  row: ProjectRow,
  iconCount: number,
  draftChanged = false,
  enrichment?: ProjectEnrichment,
): ProjectSummary {
  const draftStatus =
    row.latestReleaseId === null
      ? iconCount > 0
        ? 'unreleased'
        : 'empty'
      : draftChanged
        ? 'changed'
        : 'synced';
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    creatorId: row.creatorId ?? null,
    creatorName: row.creatorName,
    status: row.status,
    isPublishing: row.isPublishing,
    draftRevision: row.draftRevision,
    iconCount,
    latestReleaseId: row.latestReleaseId ?? null,
    latestReleaseVersion: enrichment?.latestReleaseVersion ?? null,
    latestReleasePublishedAt: enrichment?.latestReleasePublishedAt ?? null,
    previewIcons: enrichment?.previewIcons ?? [],
    releaseCount: row.releaseCount,
    draftStatus,
    fontConfig: parseFontConfig(row.fontConfigJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function countIcons(orm: OrmDatabase, projectId: string): number {
  const row = orm
    .select({ count: sql<number>`count(*)` })
    .from(projectIcons)
    .where(eq(projectIcons.projectId, projectId))
    .get();
  return row?.count ?? 0;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function deriveSlug(name: string, now: number): string {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  if (base) {
    return base;
  }
  return `project-${createUlid(now).slice(-6).toLowerCase()}`;
}

function assertCanManageArchive(project: ProjectRow, actor: AuthUser): void {
  if (actor.role !== 'admin' && project.creatorId !== actor.id) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, '仅项目创建者或管理员可归档或解除归档');
  }
}

export function createProjectsService(deps: ProjectsServiceDeps): ProjectsService {
  const { sqlite, orm } = deps;

  return {
    listProjects(query: ListProjectsQuery): ProjectSummary[] {
      const conditions: SQL[] = [];
      if (query.status) {
        conditions.push(eq(projects.status, query.status));
      }
      if (query.q) {
        const pattern = `%${escapeLike(query.q.toLowerCase())}%`;
        const searchCondition = or(
          sql`lower(${projects.name}) like ${pattern} escape '\\'`,
          sql`lower(${projects.slug}) like ${pattern} escape '\\'`,
        );
        if (searchCondition) {
          conditions.push(searchCondition);
        }
      }
      const where = conditions.length > 0 ? and(...conditions) : undefined;
      const rows = orm
        .select()
        .from(projects)
        .where(where)
        .orderBy(desc(projects.updatedAt), desc(projects.createdAt), desc(projects.id))
        .all();

      const countRows = orm
        .select({ projectId: projectIcons.projectId, count: sql<number>`count(*)` })
        .from(projectIcons)
        .groupBy(projectIcons.projectId)
        .all();
      const counts = new Map(countRows.map((row) => [row.projectId, row.count]));
      const enrichments = buildProjectEnrichments(orm, rows);

      return rows.map((row) =>
        toProjectSummary(
          row,
          counts.get(row.id) ?? 0,
          isProjectDraftChanged(orm, row),
          enrichments.get(row.id),
        ),
      );
    },

    createProject(actor: AuthUser, input: CreateProjectInput): ProjectSummary {
      const now = Date.now();
      const row: ProjectRow = {
        id: createUlid(now),
        name: input.name,
        slug: input.slug ?? deriveSlug(input.name, now),
        description: input.description ?? '',
        creatorId: actor.id,
        creatorName: actor.displayName,
        status: 'active',
        isPublishing: false,
        draftRevision: 0,
        fontConfigJson: JSON.stringify(DEFAULT_FONT_CONFIG),
        fontConfigUpdatedBy: null,
        fontConfigUpdatedByName: null,
        fontConfigUpdatedAt: null,
        latestReleaseId: null,
        releaseCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      orm.insert(projects).values(row).run();
      return toProjectSummary(row, 0);
    },

    getProject(projectId: string): ProjectSummary {
      const row = requireProjectRow(orm, projectId);
      const enrichments = buildProjectEnrichments(orm, [row]);
      return toProjectSummary(
        row,
        countIcons(orm, projectId),
        isProjectDraftChanged(orm, row),
        enrichments.get(row.id),
      );
    },

    renameProject(projectId: string, input: UpdateProjectInput): ProjectSummary {
      return withImmediateTransaction(sqlite, () => {
        const row = requireProjectRow(orm, projectId);
        assertProjectActive(row);
        const now = Date.now();
        const nextDescription =
          input.description !== undefined ? input.description : row.description;
        orm
          .update(projects)
          .set({ name: input.name, description: nextDescription, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        const updatedRow = { ...row, name: input.name, description: nextDescription, updatedAt: now };
        const enrichments = buildProjectEnrichments(orm, [updatedRow]);
        return toProjectSummary(
          updatedRow,
          countIcons(orm, projectId),
          isProjectDraftChanged(orm, updatedRow),
          enrichments.get(updatedRow.id),
        );
      });
    },

    updateFontConfig(
      projectId: string,
      actor: AuthUser,
      input: FontConfigInput,
    ): ProjectSummary {
      return withImmediateTransaction(sqlite, () => {
        const row = requireProjectRow(orm, projectId);
        assertProjectActive(row);
        const fontIconRow = orm
          .select({ count: sql<number>`count(*)` })
          .from(projectIcons)
          .where(and(eq(projectIcons.projectId, projectId), eq(projectIcons.mode, 'font')))
          .get();
        const fontIconCount = fontIconRow?.count ?? 0;
        if (fontIconCount > 0 && input.formats.length === 0) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            '项目含字体图标时，至少选择一种输出字体格式',
            [{ path: 'formats', message: '至少选择 WOFF2、WOFF、TTF 中的一种' }],
          );
        }
        const now = Date.now();
        const fontConfigJson = JSON.stringify(input);
        orm
          .update(projects)
          .set({
            fontConfigJson,
            fontConfigUpdatedBy: actor.id,
            fontConfigUpdatedByName: actor.displayName,
            fontConfigUpdatedAt: now,
            draftRevision: sql`${projects.draftRevision} + 1`,
            updatedAt: now,
          })
          .where(eq(projects.id, projectId))
          .run();
        const updatedRow = {
          ...row,
          fontConfigJson,
          fontConfigUpdatedBy: actor.id,
          fontConfigUpdatedByName: actor.displayName,
          fontConfigUpdatedAt: now,
          draftRevision: row.draftRevision + 1,
          updatedAt: now,
        };
        return toProjectSummary(
          updatedRow,
          countIcons(orm, projectId),
          isProjectDraftChanged(orm, updatedRow),
        );
      });
    },

    archiveProject(projectId: string, actor: AuthUser): ProjectSummary {
      return withImmediateTransaction(sqlite, () => {
        const row = requireProjectRow(orm, projectId);
        assertCanManageArchive(row, actor);
        if (row.isPublishing) {
          throw new AppError(409, ERROR_CODES.PROJECT_PUBLISHING, '项目正在发布中，暂不能归档');
        }
        if (row.status === 'archived') {
          return toProjectSummary(
            row,
            countIcons(orm, projectId),
            isProjectDraftChanged(orm, row),
          );
        }
        const now = Date.now();
        orm
          .update(projects)
          .set({ status: 'archived', updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        const updatedRow = { ...row, status: 'archived' as const, updatedAt: now };
        return toProjectSummary(
          updatedRow,
          countIcons(orm, projectId),
          isProjectDraftChanged(orm, updatedRow),
        );
      });
    },

    unarchiveProject(projectId: string, actor: AuthUser): ProjectSummary {
      return withImmediateTransaction(sqlite, () => {
        const row = requireProjectRow(orm, projectId);
        assertCanManageArchive(row, actor);
        if (row.isPublishing) {
          throw new AppError(409, ERROR_CODES.PROJECT_PUBLISHING, '项目正在发布中，暂不能解除归档');
        }
        if (row.status === 'active') {
          return toProjectSummary(
            row,
            countIcons(orm, projectId),
            isProjectDraftChanged(orm, row),
          );
        }
        const now = Date.now();
        orm
          .update(projects)
          .set({ status: 'active', updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        const updatedRow = { ...row, status: 'active' as const, updatedAt: now };
        return toProjectSummary(
          updatedRow,
          countIcons(orm, projectId),
          isProjectDraftChanged(orm, updatedRow),
        );
      });
    },

    deleteProject(projectId: string, actor: AuthUser, input: DeleteProjectInput): void {
      if (actor.role !== 'admin') {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, '仅管理员可永久删除项目');
      }
      withImmediateTransaction(sqlite, () => {
        const row = requireProjectRow(orm, projectId);
        if (row.status !== 'archived') {
          throw new AppError(409, ERROR_CODES.PROJECT_NOT_ARCHIVED, '仅已归档项目可永久删除');
        }
        if (input.confirmName.trim() !== row.name) {
          throw new AppError(400, ERROR_CODES.PROJECT_NAME_MISMATCH, '输入的项目名称与当前项目不一致');
        }
        orm.delete(projects).where(eq(projects.id, projectId)).run();
      });
      if (deps.releasesDir) {
        try {
          fs.rmSync(path.join(deps.releasesDir, projectId), { recursive: true, force: true });
        } catch {
          void 0;
        }
      }
    },
  };
}
