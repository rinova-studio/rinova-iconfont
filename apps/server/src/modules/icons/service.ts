import {
  DEFAULT_TRANSFORM,
  ERROR_CODES,
  createUlid,
  suggestDisplayNameFromFileName,
  suggestSlugFromFileName,
  type AuthUser,
  type IconItem,
  type IconSourceMeta,
  type IconTransform,
  type ImportAnalysis,
  type ImportAnalyzeInput,
  type ImportCommitInput,
  type ListIconsQuery,
} from '@rinova/shared';
import { computeGraphicHash, sanitizeSvg, SvgEngineError } from '@rinova/svg-engine';
import { and, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectGroups, projectIcons, projects } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { assertProjectActive, requireProjectRow } from '../projects/service.js';

export type IconRow = typeof projectIcons.$inferSelect;

export interface IconsService {
  analyzeImport(projectId: string, input: ImportAnalyzeInput): ImportAnalysis;
  commitImport(projectId: string, actor: AuthUser, input: ImportCommitInput): IconItem;
  listIcons(projectId: string, query: ListIconsQuery): {
    icons: IconItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  getIcon(projectId: string, iconId: string): IconItem;
}

export interface IconsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

function sanitizeOrThrow(svg: string): ReturnType<typeof sanitizeSvg> {
  try {
    return sanitizeSvg(svg);
  } catch (error) {
    if (error instanceof SvgEngineError) {
      throw new AppError(400, error.code, error.message);
    }
    throw error;
  }
}

function parseKeywords(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function parseTransform(json: string): IconTransform {
  try {
    const parsed = JSON.parse(json) as Partial<IconTransform>;
    return { ...DEFAULT_TRANSFORM, ...parsed };
  } catch {
    return { ...DEFAULT_TRANSFORM };
  }
}

function parseSourceMeta(json: string): IconSourceMeta {
  try {
    const parsed = JSON.parse(json) as IconSourceMeta;
    if (parsed && typeof parsed === 'object' && typeof parsed.kind === 'string') {
      return parsed;
    }
  } catch {
    void 0;
  }
  return { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' };
}

export function toIconItem(row: IconRow): IconItem {
  return {
    id: row.id,
    projectId: row.projectId,
    groupId: row.groupId ?? null,
    slug: row.slug,
    displayName: row.displayName,
    keywords: parseKeywords(row.keywordsJson),
    mode: row.mode,
    unicode: row.unicode ?? null,
    isMulticolor: row.isMulticolor,
    originalSvg: row.originalSvg,
    transform: parseTransform(row.transformJson),
    sourceMeta: parseSourceMeta(row.sourceMetaJson),
    version: row.version,
    updatedBy: row.updatedBy ?? null,
    updatedByName: row.updatedByName ?? null,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export function createIconsService(deps: IconsServiceDeps): IconsService {
  const { sqlite, orm } = deps;

  function slugExists(projectId: string, slug: string): boolean {
    const row = orm
      .select({ id: projectIcons.id })
      .from(projectIcons)
      .where(and(eq(projectIcons.projectId, projectId), eq(projectIcons.slug, slug)))
      .get();
    return row !== undefined;
  }

  function requireGroupInProject(projectId: string, groupId: string): void {
    const group = orm
      .select({ id: projectGroups.id })
      .from(projectGroups)
      .where(and(eq(projectGroups.id, groupId), eq(projectGroups.projectId, projectId)))
      .get();
    if (!group) {
      throw new AppError(404, ERROR_CODES.GROUP_NOT_FOUND, '分组不存在');
    }
  }

  return {
    analyzeImport(projectId: string, input: ImportAnalyzeInput): ImportAnalysis {
      const project = requireProjectRow(orm, projectId);
      assertProjectActive(project);

      const result = sanitizeOrThrow(input.svg);
      const suggestedSlug = input.fileName ? suggestSlugFromFileName(input.fileName) : null;
      const suggestedDisplayName = input.fileName
        ? suggestDisplayNameFromFileName(input.fileName)
        : null;
      const candidateSlug = input.slug ?? suggestedSlug;
      const slugAvailable = candidateSlug ? !slugExists(projectId, candidateSlug) : null;

      return {
        sanitizedSvg: result.sanitizedSvg,
        viewBox: result.viewBox,
        suggestedSlug,
        suggestedDisplayName,
        slugAvailable,
      };
    },

    commitImport(projectId: string, actor: AuthUser, input: ImportCommitInput): IconItem {
      const result = sanitizeOrThrow(input.svg);
      const graphicHash = computeGraphicHash(result.sanitizedSvg);

      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);

        if (slugExists(projectId, input.slug)) {
          throw new AppError(409, ERROR_CODES.ICON_SLUG_CONFLICT, '英文标识已存在');
        }

        const groupId = input.groupId ?? null;
        if (groupId) {
          requireGroupInProject(projectId, groupId);
        }

        const now = Date.now();
        const sourceMeta: IconSourceMeta = input.fileName
          ? { kind: 'local_file', sourceName: input.fileName, license: '团队自有' }
          : { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' };
        const row: IconRow = {
          id: createUlid(now),
          projectId,
          groupId,
          slug: input.slug,
          displayName: input.displayName ?? '',
          keywordsJson: JSON.stringify(input.keywords ?? []),
          mode: 'font',
          unicode: null,
          isMulticolor: false,
          monochromeStale: false,
          originalSvg: result.sanitizedSvg,
          monochromeSvg: null,
          graphicHash,
          transformJson: JSON.stringify(DEFAULT_TRANSFORM),
          sourceMetaJson: JSON.stringify(sourceMeta),
          version: 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
          createdAt: now,
        };

        try {
          orm.insert(projectIcons).values(row).run();
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new AppError(409, ERROR_CODES.ICON_SLUG_CONFLICT, '英文标识已存在');
          }
          throw error;
        }

        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();

        return toIconItem(row);
      });
    },

    listIcons(projectId: string, query: ListIconsQuery) {
      requireProjectRow(orm, projectId);

      const conditions: SQL[] = [eq(projectIcons.projectId, projectId)];

      if (query.groupId) {
        if (query.groupId === 'ungrouped') {
          conditions.push(isNull(projectIcons.groupId));
        } else {
          requireGroupInProject(projectId, query.groupId);
          conditions.push(eq(projectIcons.groupId, query.groupId));
        }
      }

      if (query.q) {
        const pattern = `%${escapeLike(query.q.toLowerCase())}%`;
        const searchCondition = or(
          sql`lower(${projectIcons.slug}) like ${pattern} escape '\\'`,
          sql`lower(${projectIcons.displayName}) like ${pattern} escape '\\'`,
          sql`lower(${projectIcons.keywordsJson}) like ${pattern} escape '\\'`,
        );
        if (searchCondition) {
          conditions.push(searchCondition);
        }
      }

      const where = and(...conditions);
      const totalRow = orm
        .select({ count: sql<number>`count(*)` })
        .from(projectIcons)
        .where(where)
        .get();
      const total = totalRow?.count ?? 0;

      const rows = orm
        .select()
        .from(projectIcons)
        .where(where)
        .orderBy(desc(projectIcons.createdAt), desc(projectIcons.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .all();

      return {
        icons: rows.map(toIconItem),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.ceil(total / query.pageSize),
      };
    },

    getIcon(projectId: string, iconId: string): IconItem {
      requireProjectRow(orm, projectId);
      const row = orm
        .select()
        .from(projectIcons)
        .where(and(eq(projectIcons.id, iconId), eq(projectIcons.projectId, projectId)))
        .get();
      if (!row) {
        throw new AppError(404, ERROR_CODES.ICON_NOT_FOUND, '图标不存在');
      }
      return toIconItem(row);
    },
  };
}
