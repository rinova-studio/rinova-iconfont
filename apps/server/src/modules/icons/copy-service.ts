import {
  DEFAULT_TRANSFORM,
  ERROR_CODES,
  createUlid,
  type AuthUser,
  type CopyAnalyzeInput,
  type CopyAnalyzeItemResult,
  type CopyAnalyzeResponse,
  type CopyCommitInput,
  type CopyCommitItemResult,
  type CopyCommitResponse,
  type CopyIconSourceItem,
  type IconItem,
  type IconMode,
  type IconSourceMeta,
  type IconTransform,
} from '@rinova/shared';
import {
  analyzeSvgColors,
  computeGraphicHash,
  sanitizeSvg,
  SvgEngineError,
} from '@rinova/svg-engine';
import { and, eq, sql } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectIcons, projects, releaseIcons, releases } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { assertProjectActive, requireProjectRow } from '../projects/service.js';
import { findLatestSlugHistory } from './slug-history.js';
import {
  allocateUnicodes,
  UNICODE_RANGE_LABEL,
  UnicodeExhaustedError,
} from './unicode-allocator.js';

export interface CopyIconsService {
  analyzeCopy(targetProjectId: string, input: CopyAnalyzeInput): CopyAnalyzeResponse;
  commitCopy(targetProjectId: string, actor: AuthUser, input: CopyCommitInput): CopyCommitResponse;
}

export interface CopyIconsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

interface ResolvedSourceIcon {
  sourceProjectId: string;
  sourceProjectName: string;
  sourceType: 'draft' | 'release';
  sourceReleaseId: string | null;
  sourceReleaseVersion: string | null;
  sourceIconId: string;
  slug: string;
  displayName: string;
  keywords: string[];
  mode: IconMode;
  isMulticolor: boolean;
  originalSvg: string;
  monochromeSvg: string | null;
  monochromeStale: boolean;
  transform: IconTransform;
  sourceMeta: IconSourceMeta;
  graphicHash: string;
  updatedAt: number;
}

function parseKeywords(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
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
  return { kind: 'paste', sourceName: '跨项目复用', license: '团队自有' };
}

function toIconItem(row: typeof projectIcons.$inferSelect): IconItem {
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
    monochromeSvg: row.monochromeSvg ?? null,
    monochromeStale: row.monochromeStale,
    transform: parseTransform(row.transformJson),
    sourceMeta: parseSourceMeta(row.sourceMetaJson),
    version: row.version,
    updatedBy: row.updatedBy ?? null,
    updatedByName: row.updatedByName ?? null,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
  };
}

function resolveSourceIcon(orm: OrmDatabase, item: CopyIconSourceItem): ResolvedSourceIcon | null {
  const sourceProject = orm
    .select()
    .from(projects)
    .where(eq(projects.id, item.sourceProjectId))
    .get();
  if (!sourceProject) {
    return null;
  }

  if (item.sourceType === 'draft') {
    const row = orm
      .select()
      .from(projectIcons)
      .where(
        and(eq(projectIcons.id, item.sourceIconId), eq(projectIcons.projectId, sourceProject.id)),
      )
      .get();
    if (!row) {
      return null;
    }
    return {
      sourceProjectId: sourceProject.id,
      sourceProjectName: sourceProject.name,
      sourceType: 'draft',
      sourceReleaseId: null,
      sourceReleaseVersion: null,
      sourceIconId: row.id,
      slug: row.slug,
      displayName: row.displayName || row.slug,
      keywords: parseKeywords(row.keywordsJson),
      mode: row.mode,
      isMulticolor: row.isMulticolor,
      originalSvg: row.originalSvg,
      monochromeSvg: row.monochromeSvg ?? null,
      monochromeStale: row.monochromeStale,
      transform: parseTransform(row.transformJson),
      sourceMeta: parseSourceMeta(row.sourceMetaJson),
      graphicHash: row.graphicHash,
      updatedAt: row.updatedAt,
    };
  }

  if (!item.sourceReleaseId) {
    return null;
  }
  const rel = orm
    .select()
    .from(releases)
    .where(and(eq(releases.id, item.sourceReleaseId), eq(releases.projectId, sourceProject.id)))
    .get();
  if (!rel) {
    return null;
  }
  const row = orm
    .select()
    .from(releaseIcons)
    .where(
      and(
        eq(releaseIcons.id, item.sourceIconId),
        eq(releaseIcons.releaseId, rel.id),
        eq(releaseIcons.projectId, sourceProject.id),
      ),
    )
    .get();
  if (!row) {
    return null;
  }

  let graphicHash = '';
  try {
    graphicHash = computeGraphicHash(row.originalSvg);
  } catch {
    graphicHash = `${rel.id}:${row.id}`;
  }

  return {
    sourceProjectId: sourceProject.id,
    sourceProjectName: sourceProject.name,
    sourceType: 'release',
    sourceReleaseId: rel.id,
    sourceReleaseVersion: rel.version,
    sourceIconId: row.id,
    slug: row.slug,
    displayName: row.displayName || row.slug,
    keywords: parseKeywords(row.keywordsJson),
    mode: row.mode,
    isMulticolor: row.isMulticolor,
    originalSvg: row.originalSvg,
    monochromeSvg: row.monochromeSvg ?? null,
    monochromeStale: false,
    transform: parseTransform(row.transformJson),
    sourceMeta: parseSourceMeta(row.sourceMetaJson),
    graphicHash,
    updatedAt: row.lastModifiedAt,
  };
}

export function createCopyIconsService(deps: CopyIconsServiceDeps): CopyIconsService {
  const { sqlite, orm } = deps;

  return {
    analyzeCopy(targetProjectId: string, input: CopyAnalyzeInput): CopyAnalyzeResponse {
      const targetProject = requireProjectRow(orm, targetProjectId);
      const targetArchived = targetProject.status === 'archived';
      const existingRows = orm
        .select()
        .from(projectIcons)
        .where(eq(projectIcons.projectId, targetProject.id))
        .all();
      const existingBySlug = new Map(existingRows.map((row) => [row.slug, row]));
      const existingByHash = new Map<string, Array<typeof projectIcons.$inferSelect>>();
      for (const row of existingRows) {
        const list = existingByHash.get(row.graphicHash) ?? [];
        list.push(row);
        existingByHash.set(row.graphicHash, list);
      }

      const resolvedItems = input.items.map((item) => resolveSourceIcon(orm, item));
      const slugCounts = new Map<string, number>();
      for (let i = 0; i < input.items.length; i += 1) {
        const resolved = resolvedItems[i];
        const slug = input.items[i]!.slug ?? resolved?.slug ?? '';
        if (slug) {
          slugCounts.set(slug, (slugCounts.get(slug) ?? 0) + 1);
        }
      }

      const results: CopyAnalyzeItemResult[] = [];
      let readyCount = 0;
      let pendingCount = 0;

      for (let index = 0; index < input.items.length; index += 1) {
        const item = input.items[index]!;
        const resolved = resolvedItems[index];

        if (!resolved) {
          pendingCount += 1;
          results.push({
            index,
            clientKey: item.clientKey,
            sourceProjectId: item.sourceProjectId,
            sourceProjectName: '未知项目',
            sourceType: item.sourceType,
            sourceReleaseId: item.sourceReleaseId ?? null,
            sourceReleaseVersion: null,
            sourceIconId: item.sourceIconId,
            sourceSlug: item.slug ?? item.sourceIconId,
            targetSlug: item.slug ?? item.sourceIconId,
            displayName: item.slug ?? item.sourceIconId,
            mode: 'font',
            previewSvg: '',
            preserveColor: false,
            sourceHash: '',
            sourceUpdatedAt: 0,
            license: '未知',
            sourceName: '来源已失效',
            status: 'source_missing',
            message: '来源图标已删除或不可访问',
          });
          continue;
        }

        const targetSlug = item.slug ?? resolved.slug;
        const useMono = Boolean(resolved.monochromeSvg) && resolved.mode === 'font';
        const previewSvg = useMono ? resolved.monochromeSvg! : resolved.originalSvg;
        const preserveColor = resolved.isMulticolor && !useMono;

        const base: Omit<CopyAnalyzeItemResult, 'status' | 'message'> = {
          index,
          clientKey: item.clientKey,
          sourceProjectId: resolved.sourceProjectId,
          sourceProjectName: resolved.sourceProjectName,
          sourceType: resolved.sourceType,
          sourceReleaseId: resolved.sourceReleaseId,
          sourceReleaseVersion: resolved.sourceReleaseVersion,
          sourceIconId: resolved.sourceIconId,
          sourceSlug: resolved.slug,
          targetSlug,
          displayName: resolved.displayName,
          mode: resolved.mode,
          previewSvg,
          preserveColor,
          sourceHash: resolved.graphicHash,
          sourceUpdatedAt: resolved.updatedAt,
          license: resolved.sourceMeta.license || '未知',
          sourceName: resolved.sourceMeta.sourceName || resolved.sourceProjectName,
        };

        if (targetArchived) {
          pendingCount += 1;
          results.push({ ...base, status: 'target_archived', message: '目标项目已归档，只读不可写入' });
          continue;
        }

        if (resolved.sourceProjectId === targetProject.id) {
          pendingCount += 1;
          results.push({ ...base, status: 'same_project', message: '来源与目标为同一项目，无需跨项目复制' });
          continue;
        }

        const sourceChanged =
          (item.expectedSourceHash && item.expectedSourceHash !== resolved.graphicHash) ||
          (typeof item.expectedSourceUpdatedAt === 'number' &&
            item.expectedSourceUpdatedAt !== resolved.updatedAt);
        if (sourceChanged) {
          pendingCount += 1;
          results.push({
            ...base,
            status: 'source_changed',
            message: '来源图标在选中后发生变更，请更新预览确认后再复制',
          });
          continue;
        }

        try {
          sanitizeSvg(resolved.originalSvg);
        } catch (err) {
          pendingCount += 1;
          results.push({
            ...base,
            status: 'unsafe_svg',
            message: err instanceof SvgEngineError ? err.message : 'SVG 安全校验未通过',
          });
          continue;
        }

        if ((slugCounts.get(targetSlug) ?? 0) > 1) {
          pendingCount += 1;
          results.push({
            ...base,
            status: 'batch_slug_conflict',
            message: `当前批次存在重复标识「${targetSlug}」，请改名或跳过`,
          });
          continue;
        }

        if (existingBySlug.has(targetSlug)) {
          pendingCount += 1;
          results.push({
            ...base,
            status: 'slug_conflict',
            message: `目标草稿已存在标识「${targetSlug}」，请改名或跳过`,
          });
          continue;
        }

        const history = findLatestSlugHistory(orm, targetProject.id, targetSlug);
        if (history) {
          pendingCount += 1;
          results.push({
            ...base,
            status: 'history_slug',
            message: `目标项目历史曾使用标识「${targetSlug}」，请改名或确认复用`,
            slugHistory: history,
          });
          continue;
        }

        const dupes = existingByHash.get(resolved.graphicHash);
        if (dupes && dupes.length > 0) {
          pendingCount += 1;
          results.push({
            ...base,
            status: 'duplicate_graphic',
            message: `目标草稿已存在相同图形（${dupes.map((d) => d.slug).join('、')}）`,
            duplicateOf: dupes.map((d) => ({
              id: d.id,
              slug: d.slug,
              displayName: d.displayName || d.slug,
            })),
          });
          continue;
        }

        readyCount += 1;
        results.push({
          ...base,
          status: 'ready',
          message: '校验通过，可写入目标项目草稿',
        });
      }

      return {
        targetProjectId: targetProject.id,
        targetProjectName: targetProject.name,
        targetArchived,
        readyCount,
        pendingCount,
        items: results,
      };
    },

    commitCopy(
      targetProjectId: string,
      actor: AuthUser,
      input: CopyCommitInput,
    ): CopyCommitResponse {
      const targetProject = requireProjectRow(orm, targetProjectId);
      assertProjectActive(targetProject);

      const results: CopyCommitItemResult[] = [];
      let createdCount = 0;
      let skippedCount = 0;
      let failedCount = 0;

      for (let index = 0; index < input.items.length; index += 1) {
        const item = input.items[index]!;
        if (item.skip) {
          skippedCount += 1;
          results.push({
            index,
            clientKey: item.clientKey,
            sourceProjectId: item.sourceProjectId,
            sourceIconId: item.sourceIconId,
            targetSlug: item.slug ?? item.sourceIconId,
            status: 'skipped',
            message: '已按选择跳过',
          });
          continue;
        }

        try {
          const created = withImmediateTransaction(sqlite, () => {
            const freshTarget = requireProjectRow(orm, targetProjectId);
            assertProjectActive(freshTarget);

            if (item.sourceProjectId === freshTarget.id) {
              throw new AppError(400, ERROR_CODES.COPY_SAME_PROJECT, '不能复制到同一项目');
            }

            const resolved = resolveSourceIcon(orm, item);
            if (!resolved) {
              throw new AppError(
                404,
                ERROR_CODES.COPY_SOURCE_NOT_FOUND,
                '来源图标已删除或不可访问',
              );
            }

            const sourceChanged =
              (item.expectedSourceHash && item.expectedSourceHash !== resolved.graphicHash) ||
              (typeof item.expectedSourceUpdatedAt === 'number' &&
                item.expectedSourceUpdatedAt !== resolved.updatedAt);
            if (sourceChanged) {
              throw new AppError(
                409,
                ERROR_CODES.COPY_SOURCE_CHANGED,
                '来源图标已发生变化，请重新预览确认后再复制',
              );
            }

            const targetSlug = item.slug ?? resolved.slug;
            const existingSlug = orm
              .select({ id: projectIcons.id })
              .from(projectIcons)
              .where(
                and(
                  eq(projectIcons.projectId, freshTarget.id),
                  eq(projectIcons.slug, targetSlug),
                ),
              )
              .get();
            if (existingSlug) {
              throw new AppError(
                409,
                ERROR_CODES.ICON_SLUG_CONFLICT,
                `目标草稿已存在标识「${targetSlug}」`,
              );
            }

            const history = findLatestSlugHistory(orm, freshTarget.id, targetSlug);
            if (history && !item.confirmHistoryReuse) {
              throw new AppError(
                409,
                ERROR_CODES.SLUG_HISTORY_CONFIRMATION_REQUIRED,
                `目标项目历史曾占用标识「${targetSlug}」，需改名或显式确认复用`,
              );
            }

            const sanitized = sanitizeSvg(resolved.originalSvg);
            const colorInfo = analyzeSvgColors(sanitized.sanitizedSvg);
            const graphicHash = computeGraphicHash(sanitized.sanitizedSvg);

            const duplicate = orm
              .select({ id: projectIcons.id, slug: projectIcons.slug })
              .from(projectIcons)
              .where(
                and(
                  eq(projectIcons.projectId, freshTarget.id),
                  eq(projectIcons.graphicHash, graphicHash),
                ),
              )
              .get();
            if (duplicate && !item.allowDuplicateGraphic) {
              throw new AppError(
                409,
                ERROR_CODES.DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED,
                `目标草稿已存在相同图形（${duplicate.slug}），需跳过或确认继续导入`,
              );
            }

            const now = Date.now();
            const newId = createUlid();
            const hasValidMono =
              Boolean(resolved.monochromeSvg) && !resolved.monochromeStale;
            const targetMode: IconMode =
              resolved.mode === 'font' && (!colorInfo.isMulticolor || hasValidMono)
                ? 'font'
                : 'svg-only';

            const nextSourceMeta: IconSourceMeta = {
              ...resolved.sourceMeta,
              sourceName: resolved.sourceMeta.sourceName || resolved.sourceProjectName,
              license: resolved.sourceMeta.license || '未知',
            };

            // 先插入 project_icons，再分配 project_unicodes，避免触发外键约束
            orm
              .insert(projectIcons)
              .values({
                id: newId,
                projectId: freshTarget.id,
                groupId: null,
                slug: targetSlug,
                displayName: resolved.displayName,
                keywordsJson: JSON.stringify(resolved.keywords),
                mode: targetMode,
                unicode: null,
                isMulticolor: colorInfo.isMulticolor,
                monochromeStale: false,
                originalSvg: sanitized.sanitizedSvg,
                monochromeSvg: hasValidMono ? resolved.monochromeSvg : null,
                graphicHash,
                transformJson: JSON.stringify(resolved.transform),
                sourceMetaJson: JSON.stringify(nextSourceMeta),
                version: 1,
                updatedBy: actor.id,
                updatedByName: actor.displayName,
                updatedAt: now,
                createdAt: now,
              })
              .run();

            if (targetMode === 'font') {
              let unicode: number | null = null;
              try {
                const [allocated] = allocateUnicodes(
                  orm,
                  freshTarget.id,
                  [{ iconId: newId, slug: targetSlug }],
                  now,
                );
                unicode = allocated ?? null;
              } catch (err) {
                if (err instanceof UnicodeExhaustedError) {
                  throw new AppError(
                    409,
                    ERROR_CODES.UNICODE_EXHAUSTED,
                    `目标项目可用 Unicode 编码不足（${UNICODE_RANGE_LABEL}）`,
                  );
                }
                throw err;
              }
              if (unicode !== null) {
                orm
                  .update(projectIcons)
                  .set({ unicode })
                  .where(eq(projectIcons.id, newId))
                  .run();
              }
            }

            orm
              .update(projects)
              .set({
                draftRevision: sql`${projects.draftRevision} + 1`,
                updatedAt: now,
              })
              .where(eq(projects.id, freshTarget.id))
              .run();

            const inserted = orm
              .select()
              .from(projectIcons)
              .where(eq(projectIcons.id, newId))
              .get()!;
            return toIconItem(inserted);
          });

          createdCount += 1;
          results.push({
            index,
            clientKey: item.clientKey,
            sourceProjectId: item.sourceProjectId,
            sourceIconId: item.sourceIconId,
            targetSlug: created.slug,
            status: 'created',
            icon: created,
          });
        } catch (err) {
          failedCount += 1;
          const code = err instanceof AppError ? err.code : ERROR_CODES.INTERNAL_ERROR;
          const message =
            err instanceof AppError
              ? err.message
              : err instanceof SvgEngineError
                ? err.message
                : '写入目标草稿失败';
          results.push({
            index,
            clientKey: item.clientKey,
            sourceProjectId: item.sourceProjectId,
            sourceIconId: item.sourceIconId,
            targetSlug: item.slug ?? item.sourceIconId,
            status: 'failed',
            code,
            message,
          });
        }
      }

      return {
        targetProjectId: targetProject.id,
        targetProjectName: targetProject.name,
        createdCount,
        skippedCount,
        failedCount,
        results,
      };
    },
  };
}
