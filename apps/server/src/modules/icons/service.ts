import {
  DEFAULT_TRANSFORM,
  ERROR_CODES,
  createUlid,
  parseUnicodeQuery,
  suggestDisplayNameFromFileName,
  suggestSlugFromFileName,
  type AuthUser,
  type BatchAddKeywordsInput,
  type BatchDeletePreview,
  type BatchDeleteResult,
  type BatchIconSummary,
  type BatchInvalidReference,
  type BatchMonochromeConfirmResult,
  type BatchMonochromeConfirmResultItem,
  type BatchMonochromePreviewItem,
  type BatchMonochromePreviewResult,
  type BatchMoveGroupInput,
  type BatchMoveResult,
  type BatchSelectionInput,
  type DraftSvgExportInput,
  type IconFilter,
  type IconItem,
  type IconMode,
  type IconSelection,
  type IconSourceMeta,
  type IconTransform,
  type ImportAnalysis,
  type ImportAnalyzeInput,
  type ImportBatchAnalysisItem,
  type ImportBatchCommitResponse,
  type ImportBatchCommitResultItem,
  type ImportBatchItemInput,
  type ImportCommitInput,
  type ImportDuplicateRef,
  type DownloadSvgVariant,
  type ListIconsQuery,
  type MonochromeConfirmInput,
  type MonochromePreview,
  type ReplaceIconInput,
  type SetIconModeInput,
  type TransformIconInput,
  type UpdateIconInput,
  type SlugHistoryInfo,
} from '@rinova/shared';
import {
  analyzeSvgColors,
  applyTransformToSvg,
  computeGraphicHash,
  convertToMonochrome,
  sanitizeSvg,
  SvgEngineError,
} from '@rinova/svg-engine';
import { and, desc, eq, inArray, isNull, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectGroups, projectIcons, projects, releaseIcons } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import {
  assertProjectActive,
  parseFontConfig,
  requireProjectRow,
  type ProjectRow,
} from '../projects/service.js';
import { recordDraftDeletions } from '../releases/deletion-tracking.js';
import { findLatestSlugHistory, recordSlugHistory } from './slug-history.js';
import {
  allocateUnicodes,
  detachUnicodeFromIcon,
  UNICODE_RANGE_LABEL,
  UnicodeExhaustedError,
} from './unicode-allocator.js';

export type IconRow = typeof projectIcons.$inferSelect;

export interface IconsService {
  analyzeImport(projectId: string, input: ImportAnalyzeInput): ImportAnalysis;
  analyzeImportBatch(projectId: string, items: ImportAnalyzeInput[]): ImportBatchAnalysisItem[];
  commitImport(projectId: string, actor: AuthUser, input: ImportCommitInput): IconItem;
  commitImportBatch(
    projectId: string,
    actor: AuthUser,
    items: ImportBatchItemInput[],
  ): ImportBatchCommitResponse;
  listIcons(projectId: string, query: ListIconsQuery): {
    icons: IconItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  getIcon(projectId: string, iconId: string): IconItem;
  previewMonochrome(projectId: string, iconId: string): MonochromePreview;
  confirmMonochrome(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    input: MonochromeConfirmInput,
  ): IconItem;
  setIconMode(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    input: SetIconModeInput,
  ): IconItem;
  updateIcon(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    input: UpdateIconInput,
  ): IconItem;
  replaceIcon(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    input: ReplaceIconInput,
  ): IconItem;
  updateTransform(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    input: TransformIconInput,
  ): IconItem;
  resetTransform(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    input: MonochromeConfirmInput,
  ): IconItem;
  deleteIcon(
    projectId: string,
    actor: AuthUser,
    iconId: string,
    expectedVersion: number,
  ): void;
  getIconSvg(
    projectId: string,
    iconId: string,
    variant: DownloadSvgVariant,
  ): { svg: string; filename: string };
  moveGroupBatch(
    projectId: string,
    actor: AuthUser,
    input: BatchMoveGroupInput,
  ): BatchMoveResult;
  addKeywordsBatch(
    projectId: string,
    actor: AuthUser,
    input: BatchAddKeywordsInput,
  ): BatchMoveResult;
  previewDeleteBatch(projectId: string, input: BatchSelectionInput): BatchDeletePreview;
  deleteBatch(
    projectId: string,
    actor: AuthUser,
    input: BatchSelectionInput,
  ): BatchDeleteResult;
  previewMonochromeBatch(
    projectId: string,
    input: BatchSelectionInput,
  ): BatchMonochromePreviewResult;
  confirmMonochromeBatch(
    projectId: string,
    actor: AuthUser,
    input: BatchSelectionInput,
  ): BatchMonochromeConfirmResult;
  exportDraftSvgs(
    projectId: string,
    input: DraftSvgExportInput,
  ): { filename: string; data: Uint8Array };
}

export interface IconsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

interface PreparedImport {
  index: number;
  input: ImportBatchItemInput;
  sanitizedSvg: string;
  graphicHash: string;
  isMulticolor: boolean;
  mode: IconMode;
}

interface AnalyzePrepared {
  index: number;
  input: ImportAnalyzeInput;
  sanitizedSvg: string;
  viewBox: string;
  suggestedSlug: string | null;
  suggestedDisplayName: string | null;
  candidateSlug: string | null;
  graphicHash: string;
  isMulticolor: boolean;
  mode: IconMode;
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

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildIconSearchCondition(q: string): SQL | undefined {
  const pattern = `%${escapeLike(q.toLowerCase())}%`;
  const textCondition = or(
    sql`lower(${projectIcons.slug}) like ${pattern} escape '\\'`,
    sql`lower(${projectIcons.displayName}) like ${pattern} escape '\\'`,
    sql`lower(${projectIcons.keywordsJson}) like ${pattern} escape '\\'`,
  );
  const unicodeCodes = parseUnicodeQuery(q);
  return unicodeCodes.length > 0
    ? or(textCondition, inArray(projectIcons.unicode, unicodeCodes))
    : textCondition;
}

function formatUnicodeLabel(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
}

function buildNoticeText(
  project: ProjectRow,
  variant: DraftSvgExportInput['variant'],
  entries: Array<{ row: IconRow; fileName: string }>,
  now: number,
): string {
  const lines = [
    'Rinova Iconfont 草稿 SVG 导出',
    `项目：${project.name} (${project.slug})`,
    '来源：共享草稿（draft）',
    `导出图形：${variant === 'original' ? '原始 SVG' : '调整后 SVG'}`,
    `导出时间：${new Date(now).toISOString()}`,
    `文件数：${entries.length}`,
    '',
    '图标来源与许可声明：',
  ];
  for (const entry of entries) {
    const meta = parseSourceMeta(entry.row.sourceMetaJson);
    const parts = [
      `来源类型：${meta.kind}`,
      `来源：${meta.sourceName}`,
      `许可：${meta.license}`,
    ];
    if (meta.collectionName) parts.push(`图标集：${meta.collectionName}`);
    if (meta.originalId) parts.push(`原始 ID：${meta.originalId}`);
    if (meta.author) parts.push(`作者：${meta.author}`);
    if (meta.sourceUrl) parts.push(`来源地址：${meta.sourceUrl}`);
    if (meta.licenseUrl) parts.push(`许可地址：${meta.licenseUrl}`);
    const display = entry.row.displayName ? ` (${entry.row.displayName})` : '';
    lines.push(`- ${entry.row.slug}${display} | ${parts.join(' | ')} | 文件：${entry.fileName}`);
  }
  return `${lines.join('\n')}\n`;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

function buildSourceMeta(fileName: string | undefined): IconSourceMeta {
  return fileName
    ? { kind: 'local_file', sourceName: fileName, license: '团队自有' }
    : { kind: 'paste', sourceName: '粘贴源码', license: '团队自有' };
}

function toRowMap(rows: IconRow[]): Map<string, IconRow> {
  return new Map(rows.map((row) => [row.slug, row]));
}

function toHashMap(rows: IconRow[]): Map<string, IconRow[]> {
  const map = new Map<string, IconRow[]>();
  for (const row of rows) {
    const list = map.get(row.graphicHash) ?? [];
    list.push(row);
    map.set(row.graphicHash, list);
  }
  return map;
}

export function createIconsService(deps: IconsServiceDeps): IconsService {
  const { sqlite, orm } = deps;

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

  function requireIconRow(projectId: string, iconId: string): IconRow {
    requireProjectRow(orm, projectId);
    const row = orm
      .select()
      .from(projectIcons)
      .where(and(eq(projectIcons.id, iconId), eq(projectIcons.projectId, projectId)))
      .get();
    if (!row) {
      throw new AppError(404, ERROR_CODES.ICON_NOT_FOUND, '图标不存在');
    }
    return row;
  }

  function assertIconVersion(row: IconRow, expectedVersion: number): void {
    if (row.version !== expectedVersion) {
      throw new AppError(409, ERROR_CODES.ICON_CONFLICT, '图标已被其他成员修改，请刷新后重试', {
        current: toIconItem(row),
      });
    }
  }

  function allocateCodesOrThrow(
    projectId: string,
    requests: Array<{ iconId: string; slug: string }>,
    now: number,
  ): number[] {
    try {
      return allocateUnicodes(orm, projectId, requests, now);
    } catch (error) {
      if (error instanceof UnicodeExhaustedError) {
        throw new AppError(
          409,
          ERROR_CODES.UNICODE_EXHAUSTED,
          `可用 Unicode 编码不足：需要 ${error.requested} 个，仅剩 ${error.available} 个`,
          {
            requested: error.requested,
            available: error.available,
            missing: error.missing,
            range: UNICODE_RANGE_LABEL,
          },
        );
      }
      throw error;
    }
  }

  function allocateCodeOrThrow(
    projectId: string,
    iconId: string,
    slug: string,
    now: number,
  ): number {
    const [code] = allocateCodesOrThrow(projectId, [{ iconId, slug }], now);
    if (code === undefined) {
      throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, '编码分配结果异常');
    }
    return code;
  }

  function incrementProjectRevision(projectId: string, now: number, amount: number): void {
    if (amount <= 0) {
      return;
    }
    orm
      .update(projects)
      .set({ draftRevision: sql`${projects.draftRevision} + ${amount}`, updatedAt: now })
      .where(eq(projects.id, projectId))
      .run();
  }

  function recordReleaseDeletionHooks(
    project: ProjectRow,
    rows: IconRow[],
    actor: AuthUser,
    now: number,
  ): void {
    if (!project.latestReleaseId || rows.length === 0) {
      return;
    }
    const items: Array<{
      releaseIconId: string;
      slug: string;
      displayName: string;
      unicode: number | null;
      mode: IconMode;
      lastSvg: string;
    }> = [];
    for (const row of rows) {
      const releaseIcon = orm
        .select()
        .from(releaseIcons)
        .where(
          and(
            eq(releaseIcons.releaseId, project.latestReleaseId),
            eq(releaseIcons.projectId, project.id),
            eq(releaseIcons.draftIconId, row.id),
          ),
        )
        .get();
      if (releaseIcon) {
        items.push({
          releaseIconId: releaseIcon.id,
          slug: releaseIcon.slug,
          displayName: releaseIcon.displayName,
          unicode: releaseIcon.unicode ?? null,
          mode: releaseIcon.mode,
          lastSvg: releaseIcon.originalSvg,
        });
      }
    }
    if (items.length === 0) {
      return;
    }
    recordDraftDeletions(orm, {
      projectId: project.id,
      icons: items,
      deletedBy: actor.id,
      deletedByName: actor.displayName,
      deletedAt: now,
    });
  }

  function loadSelectionRows(projectId: string, selection: IconSelection): IconRow[] {
    if (selection.mode === 'ids') {
      const rows = orm
        .select()
        .from(projectIcons)
        .where(
          and(
            eq(projectIcons.projectId, projectId),
            inArray(projectIcons.id, selection.ids),
          ),
        )
        .orderBy(desc(projectIcons.createdAt), desc(projectIcons.id))
        .all();
      if (rows.length !== selection.ids.length) {
        const found = new Set(rows.map((row) => row.id));
        const missingIds = selection.ids.filter((id) => !found.has(id));
        throw new AppError(404, ERROR_CODES.ICON_NOT_FOUND, '部分选中的图标不存在', {
          missingIds,
        });
      }
      return rows;
    }

    const filter: IconFilter = selection.filter ?? {};
    const conditions: SQL[] = [eq(projectIcons.projectId, projectId)];
    if (filter.groupId) {
      if (filter.groupId === 'ungrouped') {
        conditions.push(isNull(projectIcons.groupId));
      } else {
        requireGroupInProject(projectId, filter.groupId);
        conditions.push(eq(projectIcons.groupId, filter.groupId));
      }
    }
    if (filter.q) {
      const searchCondition = buildIconSearchCondition(filter.q);
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }
    if (selection.excludeIds.length > 0) {
      conditions.push(notInArray(projectIcons.id, selection.excludeIds));
    }
    return orm
      .select()
      .from(projectIcons)
      .where(and(...conditions))
      .orderBy(desc(projectIcons.createdAt), desc(projectIcons.id))
      .all();
  }

  function requireSelectionRows(projectId: string, selection: IconSelection): IconRow[] {
    const rows = loadSelectionRows(projectId, selection);
    if (rows.length === 0) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '所选图标为空', [
        { path: 'selection', message: '未匹配到任何图标' },
      ]);
    }
    return rows;
  }

  function convertMonochromeOrThrow(originalSvg: string): string {
    try {
      return convertToMonochrome(originalSvg);
    } catch (error) {
      const reason = error instanceof Error ? error.message : '单色转换失败';
      throw new AppError(
        422,
        ERROR_CODES.MONOCHROME_CONVERSION_FAILED,
        `单色转换失败：${reason}`,
      );
    }
  }

  function loadProjectIcons(projectId: string): IconRow[] {
    return orm.select().from(projectIcons).where(eq(projectIcons.projectId, projectId)).all();
  }

  function buildAnalysis(
    projectId: string,
    prepared: AnalyzePrepared,
    existingBySlug: Map<string, IconRow>,
    existingByHash: Map<string, IconRow[]>,
    duplicateBatchIndices: number[],
    batchSlugConflict: { indices: number[]; count: number } | null,
    historyCache: Map<string, SlugHistoryInfo | null>,
  ): ImportAnalysis {
    const slugMatch = prepared.candidateSlug
      ? existingBySlug.get(prepared.candidateSlug)
      : undefined;
    const existingGraphicIcons = existingByHash.get(prepared.graphicHash) ?? [];
    const duplicateGraphic =
      existingGraphicIcons.length > 0 || duplicateBatchIndices.length > 0
        ? {
            existingIcons: existingGraphicIcons.map(toIconItem),
            batchIndices: duplicateBatchIndices,
          }
        : null;
    let historyReuse: SlugHistoryInfo | null = null;
    if (prepared.candidateSlug && !slugMatch) {
      if (historyCache.has(prepared.candidateSlug)) {
        historyReuse = historyCache.get(prepared.candidateSlug) ?? null;
      } else {
        historyReuse = findLatestSlugHistory(orm, projectId, prepared.candidateSlug);
        historyCache.set(prepared.candidateSlug, historyReuse);
      }
    }
    return {
      sanitizedSvg: prepared.sanitizedSvg,
      viewBox: prepared.viewBox,
      suggestedSlug: prepared.suggestedSlug,
      suggestedDisplayName: prepared.suggestedDisplayName,
      slugAvailable: prepared.candidateSlug ? !slugMatch : null,
      isMulticolor: prepared.isMulticolor,
      mode: prepared.mode,
      candidateSlug: prepared.candidateSlug,
      slugConflict: slugMatch ? { existingIcon: toIconItem(slugMatch) } : null,
      batchSlugConflict,
      duplicateGraphic,
      historyReuse,
    };
  }

  function prepareAnalyzeItem(
    index: number,
    input: ImportAnalyzeInput,
  ): { ok: true; prepared: AnalyzePrepared } | { ok: false; code: string; message: string } {
    try {
      const sanitized = sanitizeSvg(input.svg);
      const isMulticolor = analyzeSvgColors(sanitized.sanitizedSvg).isMulticolor;
      const suggestedSlug = input.fileName ? suggestSlugFromFileName(input.fileName) : null;
      const suggestedDisplayName = input.fileName
        ? suggestDisplayNameFromFileName(input.fileName)
        : null;
      return {
        ok: true,
        prepared: {
          index,
          input,
          sanitizedSvg: sanitized.sanitizedSvg,
          viewBox: sanitized.viewBox,
          suggestedSlug,
          suggestedDisplayName,
          candidateSlug: input.slug ?? suggestedSlug,
          graphicHash: computeGraphicHash(sanitized.sanitizedSvg),
          isMulticolor,
          mode: isMulticolor ? 'svg-only' : 'font',
        },
      };
    } catch (error) {
      if (error instanceof SvgEngineError) {
        return { ok: false, code: error.code, message: error.message };
      }
      throw error;
    }
  }

  function prepareCommitItems(
    items: ImportBatchItemInput[],
    batchMode: boolean,
  ): PreparedImport[] {
    const prepared: PreparedImport[] = [];
    const errors: Array<{ index: number; code: string; message: string }> = [];
    for (let index = 0; index < items.length; index += 1) {
      const input = items[index]!;
      if (input.skip === true) {
        continue;
      }
      try {
        const sanitized = sanitizeSvg(input.svg);
        const isMulticolor = analyzeSvgColors(sanitized.sanitizedSvg).isMulticolor;
        prepared.push({
          index,
          input,
          sanitizedSvg: sanitized.sanitizedSvg,
          graphicHash: computeGraphicHash(sanitized.sanitizedSvg),
          isMulticolor,
          mode: isMulticolor ? 'svg-only' : 'font',
        });
      } catch (error) {
        if (error instanceof SvgEngineError) {
          if (!batchMode && items.length === 1) {
            throw new AppError(400, error.code, error.message);
          }
          errors.push({ index, code: error.code, message: error.message });
          continue;
        }
        throw error;
      }
    }
    if (errors.length > 0) {
      throw new AppError(400, errors[0]!.code, errors[0]!.message, { errors });
    }
    return prepared;
  }

  function assertNoBatchSlugConflicts(
    items: ImportBatchItemInput[],
    batchMode: boolean,
  ): void {
    if (!batchMode) {
      return;
    }
    const groups = new Map<string, number[]>();
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      if (item.skip === true) {
        continue;
      }
      const indices = groups.get(item.slug) ?? [];
      indices.push(index);
      groups.set(item.slug, indices);
    }
    const conflicts = Array.from(groups.entries())
      .filter(([, indices]) => indices.length > 1)
      .map(([slug, indices]) => ({ slug, indices }));
    if (conflicts.length > 0) {
      throw new AppError(
        409,
        ERROR_CODES.BATCH_SLUG_CONFLICT,
        '同一批次存在重复的英文标识，请修改标识或仅保留一项',
        { conflicts },
      );
    }
  }

  function processCommit(
    projectId: string,
    actor: AuthUser,
    items: ImportBatchItemInput[],
    batchMode: boolean,
  ): ImportBatchCommitResponse {
    const preparedByIndex = new Map<number, PreparedImport>();
    const preparedList = prepareCommitItems(items, batchMode);
    for (const item of preparedList) {
      preparedByIndex.set(item.index, item);
    }
    assertNoBatchSlugConflicts(items, batchMode);

    const batchGraphicCounts = new Map<string, number>();
    for (const item of preparedList) {
      batchGraphicCounts.set(item.graphicHash, (batchGraphicCounts.get(item.graphicHash) ?? 0) + 1);
    }

    return withImmediateTransaction(sqlite, () => {
      const project = requireProjectRow(orm, projectId);
      assertProjectActive(project);
      const now = Date.now();
      const results: ImportBatchCommitResultItem[] = [];
      const icons: IconItem[] = [];
      const batchIds = new Set<string>();
      let writeCount = 0;

      const duplicateRefs = (rows: IconRow[]): ImportDuplicateRef[] =>
        rows.map((row) => ({
          id: row.id,
          slug: row.slug,
          displayName: row.displayName,
          scope: batchIds.has(row.id) ? 'batch' : 'project',
        }));

      for (let index = 0; index < items.length; index += 1) {
        const input = items[index]!;
        if (input.skip === true) {
          results.push({
            index,
            status: 'skipped',
            reason: 'USER_SKIPPED',
            message: '已跳过',
          });
          continue;
        }
        const prepared = preparedByIndex.get(index)!;
        const sourceMeta = input.sourceMeta ?? buildSourceMeta(input.fileName);

        const existing = orm
          .select()
          .from(projectIcons)
          .where(and(eq(projectIcons.projectId, projectId), eq(projectIcons.slug, input.slug)))
          .get();

        if (existing) {
          if (input.replaceExisting !== true) {
            if (batchMode) {
              results.push({
                index,
                status: 'skipped',
                reason: 'SLUG_CONFLICT',
                message: '英文标识已存在',
                existingIcon: toIconItem(existing),
              });
              continue;
            }
            throw new AppError(409, ERROR_CODES.ICON_SLUG_CONFLICT, '英文标识已存在');
          }

          const duplicates = orm
            .select()
            .from(projectIcons)
            .where(
              and(
                eq(projectIcons.projectId, projectId),
                eq(projectIcons.graphicHash, prepared.graphicHash),
                ne(projectIcons.id, existing.id),
              ),
            )
            .all();
          if (duplicates.length > 0 && input.allowDuplicateGraphic !== true) {
            if (batchMode) {
              results.push({
                index,
                status: 'skipped',
                reason: 'DUPLICATE_GRAPHIC',
                message: '检测到相同图形，需确认后继续导入',
                duplicateOf: duplicateRefs(duplicates),
                existingIcon: toIconItem(existing),
              });
              continue;
            }
            throw new AppError(
              409,
              ERROR_CODES.DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED,
              '检测到相同图形，请确认是否继续导入',
              { duplicates: duplicates.map(toIconItem) },
            );
          }

          if (input.groupId !== undefined) {
            requireGroupInProject(projectId, input.groupId);
          }

          const nextGroupId = input.groupId !== undefined ? input.groupId : existing.groupId;
          const nextDisplayName =
            input.displayName !== undefined ? input.displayName : existing.displayName;
          const nextKeywordsJson =
            input.keywords !== undefined ? JSON.stringify(input.keywords) : existing.keywordsJson;
          const nextMode: IconMode = prepared.isMulticolor ? 'svg-only' : existing.mode;
          const nextMonochromeSvg = prepared.isMulticolor ? existing.monochromeSvg : null;
          const nextMonochromeStale = prepared.isMulticolor
            ? existing.monochromeSvg !== null
            : false;
          const nextUnicode =
            nextMode === 'font' && existing.unicode === null
              ? allocateCodeOrThrow(projectId, existing.id, existing.slug, now)
              : existing.unicode;

          orm
            .update(projectIcons)
            .set({
              groupId: nextGroupId,
              displayName: nextDisplayName,
              keywordsJson: nextKeywordsJson,
              mode: nextMode,
              unicode: nextUnicode,
              isMulticolor: prepared.isMulticolor,
              monochromeSvg: nextMonochromeSvg,
              monochromeStale: nextMonochromeStale,
              originalSvg: prepared.sanitizedSvg,
              graphicHash: prepared.graphicHash,
              transformJson: JSON.stringify(DEFAULT_TRANSFORM),
              sourceMetaJson: JSON.stringify(sourceMeta),
              version: existing.version + 1,
              updatedBy: actor.id,
              updatedByName: actor.displayName,
              updatedAt: now,
            })
            .where(eq(projectIcons.id, existing.id))
            .run();

          const updatedRow: IconRow = {
            ...existing,
            groupId: nextGroupId,
            displayName: nextDisplayName,
            keywordsJson: nextKeywordsJson,
            mode: nextMode,
            unicode: nextUnicode,
            isMulticolor: prepared.isMulticolor,
            monochromeSvg: nextMonochromeSvg,
            monochromeStale: nextMonochromeStale,
            originalSvg: prepared.sanitizedSvg,
            graphicHash: prepared.graphicHash,
            transformJson: JSON.stringify(DEFAULT_TRANSFORM),
            sourceMetaJson: JSON.stringify(sourceMeta),
            version: existing.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          };
          const icon = toIconItem(updatedRow);
          icons.push(icon);
          results.push({ index, status: 'replaced', icon });
          batchIds.add(existing.id);
          writeCount += 1;
          continue;
        }

        const history = findLatestSlugHistory(orm, projectId, input.slug);
        if (history && input.confirmHistoryReuse !== true) {
          if (batchMode) {
            results.push({
              index,
              status: 'skipped',
              reason: 'HISTORY_REUSE_UNCONFIRMED',
              message: '该英文标识曾被历史图标使用，请确认复用',
              history,
            });
            continue;
          }
          throw new AppError(
            409,
            ERROR_CODES.SLUG_HISTORY_CONFIRMATION_REQUIRED,
            '该英文标识曾被历史图标使用，请确认复用',
            { history },
          );
        }

        const duplicates = orm
          .select()
          .from(projectIcons)
          .where(
            and(
              eq(projectIcons.projectId, projectId),
              eq(projectIcons.graphicHash, prepared.graphicHash),
            ),
          )
          .all();
        const batchDuplicate =
          (batchGraphicCounts.get(prepared.graphicHash) ?? 0) > 1 &&
          input.allowDuplicateGraphic !== true;
        if ((duplicates.length > 0 || batchDuplicate) && input.allowDuplicateGraphic !== true) {
          const refs: ImportDuplicateRef[] = duplicateRefs(duplicates);
          if (batchDuplicate) {
            for (let otherIndex = 0; otherIndex < items.length; otherIndex += 1) {
              if (otherIndex === index || items[otherIndex]!.skip === true) {
                continue;
              }
              const other = preparedByIndex.get(otherIndex);
              if (other && other.graphicHash === prepared.graphicHash) {
                refs.push({
                  slug: items[otherIndex]!.slug,
                  displayName: items[otherIndex]!.displayName ?? '',
                  scope: 'batch',
                });
              }
            }
          }
          if (batchMode) {
            results.push({
              index,
              status: 'skipped',
              reason: 'DUPLICATE_GRAPHIC',
              message: '检测到相同图形，需确认后继续导入',
              duplicateOf: refs,
            });
            continue;
          }
          throw new AppError(
            409,
            ERROR_CODES.DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED,
            '检测到相同图形，请确认是否继续导入',
            { duplicates: duplicates.map(toIconItem) },
          );
        }

        const groupId = input.groupId ?? null;
        if (groupId) {
          requireGroupInProject(projectId, groupId);
        }

        const row: IconRow = {
          id: createUlid(now),
          projectId,
          groupId,
          slug: input.slug,
          displayName: input.displayName ?? '',
          keywordsJson: JSON.stringify(input.keywords ?? []),
          mode: prepared.mode,
          unicode: null,
          isMulticolor: prepared.isMulticolor,
          monochromeStale: false,
          originalSvg: prepared.sanitizedSvg,
          monochromeSvg: null,
          graphicHash: prepared.graphicHash,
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
        batchIds.add(row.id);
        let finalRow = row;
        if (prepared.mode === 'font') {
          const unicode = allocateCodeOrThrow(projectId, row.id, row.slug, now);
          orm
            .update(projectIcons)
            .set({ unicode })
            .where(eq(projectIcons.id, row.id))
            .run();
          finalRow = { ...row, unicode };
        }
        const icon = toIconItem(finalRow);
        icons.push(icon);
        results.push({ index, status: 'created', icon });
        writeCount += 1;
      }

      if (writeCount > 0) {
        orm
          .update(projects)
          .set({
            draftRevision: sql`${projects.draftRevision} + ${writeCount}`,
            updatedAt: now,
          })
          .where(eq(projects.id, projectId))
          .run();
      }

      return { results, icons };
    });
  }

  return {
    analyzeImport(projectId: string, input: ImportAnalyzeInput): ImportAnalysis {
      const project = requireProjectRow(orm, projectId);
      assertProjectActive(project);
      const sanitized = sanitizeOrThrow(input.svg);
      const isMulticolor = analyzeSvgColors(sanitized.sanitizedSvg).isMulticolor;
      const suggestedSlug = input.fileName ? suggestSlugFromFileName(input.fileName) : null;
      const suggestedDisplayName = input.fileName
        ? suggestDisplayNameFromFileName(input.fileName)
        : null;
      const prepared: AnalyzePrepared = {
        index: 0,
        input,
        sanitizedSvg: sanitized.sanitizedSvg,
        viewBox: sanitized.viewBox,
        suggestedSlug,
        suggestedDisplayName,
        candidateSlug: input.slug ?? suggestedSlug,
        graphicHash: computeGraphicHash(sanitized.sanitizedSvg),
        isMulticolor,
        mode: isMulticolor ? 'svg-only' : 'font',
      };
      const existingIcons = loadProjectIcons(projectId);
      const existingBySlug = toRowMap(existingIcons);
      const existingByHash = toHashMap(existingIcons);
      const historyReuse =
        prepared.candidateSlug && !existingBySlug.has(prepared.candidateSlug)
          ? findLatestSlugHistory(orm, projectId, prepared.candidateSlug)
          : null;
      return buildAnalysis(
        projectId,
        prepared,
        existingBySlug,
        existingByHash,
        [],
        null,
        new Map(prepared.candidateSlug ? [[prepared.candidateSlug, historyReuse]] : []),
      );
    },

    analyzeImportBatch(projectId: string, items: ImportAnalyzeInput[]): ImportBatchAnalysisItem[] {
      const project = requireProjectRow(orm, projectId);
      assertProjectActive(project);

      const existingIcons = loadProjectIcons(projectId);
      const existingBySlug = toRowMap(existingIcons);
      const existingByHash = toHashMap(existingIcons);

      const preparedItems: AnalyzePrepared[] = [];
      const failures = new Map<number, { code: string; message: string }>();
      for (let index = 0; index < items.length; index += 1) {
        const result = prepareAnalyzeItem(index, items[index]!);
        if (result.ok) {
          preparedItems.push(result.prepared);
        } else {
          failures.set(index, { code: result.code, message: result.message });
        }
      }

      const slugGroups = new Map<string, number[]>();
      for (const item of preparedItems) {
        if (!item.candidateSlug) {
          continue;
        }
        const indices = slugGroups.get(item.candidateSlug) ?? [];
        indices.push(item.index);
        slugGroups.set(item.candidateSlug, indices);
      }

      const hashGroups = new Map<string, number[]>();
      for (const item of preparedItems) {
        const indices = hashGroups.get(item.graphicHash) ?? [];
        indices.push(item.index);
        hashGroups.set(item.graphicHash, indices);
      }

      const historyCache = new Map<string, SlugHistoryInfo | null>();
      const analysisByIndex = new Map<number, ImportAnalysis>();
      for (const item of preparedItems) {
        const slugIndices = item.candidateSlug ? slugGroups.get(item.candidateSlug) ?? [] : [];
        const batchSlugConflict =
          item.candidateSlug && slugIndices.length > 1
            ? {
                indices: slugIndices.filter((value) => value !== item.index),
                count: slugIndices.length,
              }
            : null;
        const sameHashIndices = hashGroups.get(item.graphicHash) ?? [];
        const duplicateBatchIndices = sameHashIndices.filter((value) => value !== item.index);
        if (item.candidateSlug && !existingBySlug.has(item.candidateSlug) && !historyCache.has(item.candidateSlug)) {
          historyCache.set(item.candidateSlug, findLatestSlugHistory(orm, projectId, item.candidateSlug));
        }
        analysisByIndex.set(
          item.index,
          buildAnalysis(
            projectId,
            item,
            existingBySlug,
            existingByHash,
            duplicateBatchIndices,
            batchSlugConflict,
            historyCache,
          ),
        );
      }

      return items.map((item, index) => {
        const failure = failures.get(index);
        if (failure) {
          return {
            index,
            fileName: item.fileName ?? null,
            ok: false,
            error: failure,
          };
        }
        return {
          index,
          fileName: item.fileName ?? null,
          ok: true,
          analysis: analysisByIndex.get(index)!,
        };
      });
    },

    commitImport(projectId: string, actor: AuthUser, input: ImportCommitInput): IconItem {
      const result = processCommit(projectId, actor, [input], false);
      const icon = result.icons[0];
      if (!icon) {
        throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, '导入结果异常');
      }
      return icon;
    },

    commitImportBatch(
      projectId: string,
      actor: AuthUser,
      items: ImportBatchItemInput[],
    ): ImportBatchCommitResponse {
      return processCommit(projectId, actor, items, true);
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
        const searchCondition = buildIconSearchCondition(query.q);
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
      return toIconItem(requireIconRow(projectId, iconId));
    },

    previewMonochrome(projectId: string, iconId: string): MonochromePreview {
      const row = requireIconRow(projectId, iconId);
      if (!row.isMulticolor) {
        throw new AppError(400, ERROR_CODES.ICON_NOT_MULTICOLOR, '仅多色图标支持单色转换');
      }
      const previewSvg = convertMonochromeOrThrow(row.originalSvg);
      return {
        previewSvg,
        isMulticolor: row.isMulticolor,
        monochromeStale: row.monochromeStale,
      };
    },

    confirmMonochrome(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      input: MonochromeConfirmInput,
    ): IconItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        if (!row.isMulticolor) {
          throw new AppError(400, ERROR_CODES.ICON_NOT_MULTICOLOR, '仅多色图标支持单色转换');
        }
        assertIconVersion(row, input.expectedVersion);
        const previewSvg = convertMonochromeOrThrow(row.originalSvg);
        const now = Date.now();
        const unicode =
          row.unicode === null
            ? allocateCodeOrThrow(projectId, row.id, row.slug, now)
            : row.unicode;
        orm
          .update(projectIcons)
          .set({
            monochromeSvg: previewSvg,
            monochromeStale: false,
            mode: 'font',
            unicode,
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          })
          .where(eq(projectIcons.id, iconId))
          .run();
        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        return toIconItem({
          ...row,
          monochromeSvg: previewSvg,
          monochromeStale: false,
          mode: 'font',
          unicode,
          version: row.version + 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
        });
      });
    },

    setIconMode(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      input: SetIconModeInput,
    ): IconItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        assertIconVersion(row, input.expectedVersion);
        const now = Date.now();
        if (input.mode === 'font') {
          if (row.mode === 'font' && row.unicode !== null) {
            return toIconItem(row);
          }
          if (row.isMulticolor && (!row.monochromeSvg || row.monochromeStale)) {
            throw new AppError(
              400,
              ERROR_CODES.MONOCHROME_CONFIRMATION_REQUIRED,
              '多色图标需先确认单色转换后才能用于字体',
            );
          }
          const unicode =
            row.unicode === null
              ? allocateCodeOrThrow(projectId, row.id, row.slug, now)
              : row.unicode;
          orm
            .update(projectIcons)
            .set({
              mode: 'font',
              unicode,
              version: row.version + 1,
              updatedBy: actor.id,
              updatedByName: actor.displayName,
              updatedAt: now,
            })
            .where(eq(projectIcons.id, iconId))
            .run();
          orm
            .update(projects)
            .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
            .where(eq(projects.id, projectId))
            .run();
          return toIconItem({
            ...row,
            mode: 'font',
            unicode,
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          });
        }
        if (row.mode === 'svg-only') {
          return toIconItem(row);
        }
        orm
          .update(projectIcons)
          .set({
            mode: 'svg-only',
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          })
          .where(eq(projectIcons.id, iconId))
          .run();
        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        return toIconItem({
          ...row,
          mode: 'svg-only',
          version: row.version + 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
        });
      });
    },

    updateIcon(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      input: UpdateIconInput,
    ): IconItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        assertIconVersion(row, input.expectedVersion);
        const now = Date.now();

        let nextSlug = row.slug;
        let renamed = false;
        if (input.slug !== undefined && input.slug !== row.slug) {
          const conflict = orm
            .select({ id: projectIcons.id })
            .from(projectIcons)
            .where(
              and(eq(projectIcons.projectId, projectId), eq(projectIcons.slug, input.slug)),
            )
            .get();
          if (conflict) {
            throw new AppError(409, ERROR_CODES.ICON_SLUG_CONFLICT, '英文标识已存在');
          }
          const history = findLatestSlugHistory(orm, projectId, input.slug);
          if (history && input.confirmHistoryReuse !== true) {
            throw new AppError(
              409,
              ERROR_CODES.SLUG_HISTORY_CONFIRMATION_REQUIRED,
              '该英文标识曾被历史图标使用，请确认复用',
              { history },
            );
          }
          nextSlug = input.slug;
          renamed = true;
        }

        let nextGroupId = row.groupId;
        if (input.groupId !== undefined) {
          if (input.groupId !== null) {
            requireGroupInProject(projectId, input.groupId);
          }
          nextGroupId = input.groupId;
        }

        const adjustment = input.adjustment;
        const graphic: Partial<typeof row> = {};
        if (adjustment) {
          graphic.transformJson = JSON.stringify(adjustment.transform);
          if (adjustment.svg) {
            const svg = sanitizeOrThrow(adjustment.svg).sanitizedSvg;
            const isMulticolor = analyzeSvgColors(svg).isMulticolor;
            if (isMulticolor) {
              graphic.originalSvg = svg;
              graphic.isMulticolor = true;
              graphic.mode = 'svg-only';
              graphic.monochromeSvg = row.monochromeSvg;
              graphic.monochromeStale = row.monochromeSvg !== null;
              graphic.graphicHash = computeGraphicHash(svg);
            } else if (row.mode === 'font' && row.monochromeSvg) {
              graphic.monochromeSvg = svg;
              graphic.monochromeStale = false;
            } else {
              graphic.originalSvg = svg;
              graphic.isMulticolor = false;
              graphic.monochromeSvg = null;
              graphic.monochromeStale = false;
              graphic.graphicHash = computeGraphicHash(svg);
            }
          }
        }
        const nextDisplayName =
          input.displayName !== undefined ? input.displayName : row.displayName;
        const nextKeywordsJson =
          input.keywords !== undefined ? JSON.stringify(input.keywords) : row.keywordsJson;
        const changed =
          (Object.keys(graphic) as (keyof typeof row)[]).some((key) => graphic[key] !== row[key]) ||
          renamed ||
          nextDisplayName !== row.displayName ||
          nextKeywordsJson !== row.keywordsJson ||
          nextGroupId !== row.groupId;
        if (!changed) {
          return toIconItem(row);
        }

        orm
          .update(projectIcons)
          .set({
            ...graphic,
            slug: nextSlug,
            displayName: nextDisplayName,
            keywordsJson: nextKeywordsJson,
            groupId: nextGroupId,
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          })
          .where(eq(projectIcons.id, iconId))
          .run();

        if (renamed) {
          recordSlugHistory(orm, {
            projectId,
            slug: row.slug,
            lastUnicode: row.unicode,
            lastMode: row.mode,
            lastSvg: row.originalSvg,
            fate: 'renamed',
            renamedToSlug: nextSlug,
            recordedByName: actor.displayName,
            recordedAt: now,
          });
        }

        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();

        return toIconItem({
          ...row,
          ...graphic,
          slug: nextSlug,
          displayName: nextDisplayName,
          keywordsJson: nextKeywordsJson,
          groupId: nextGroupId,
          version: row.version + 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
        });
      });
    },

    replaceIcon(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      input: ReplaceIconInput,
    ): IconItem {
      const sanitized = sanitizeOrThrow(input.svg);
      const isMulticolor = analyzeSvgColors(sanitized.sanitizedSvg).isMulticolor;
      const graphicHash = computeGraphicHash(sanitized.sanitizedSvg);
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        assertIconVersion(row, input.expectedVersion);
        const now = Date.now();
        const nextMode: IconMode = isMulticolor ? 'svg-only' : row.mode;
        const nextMonochromeSvg = isMulticolor ? row.monochromeSvg : null;
        const nextMonochromeStale = isMulticolor ? row.monochromeSvg !== null : false;
        const nextUnicode =
          nextMode === 'font' && row.unicode === null
            ? allocateCodeOrThrow(projectId, row.id, row.slug, now)
            : row.unicode;
        const transformJson = JSON.stringify(DEFAULT_TRANSFORM);
        const sourceMetaJson = JSON.stringify(buildSourceMeta(input.fileName));

        orm
          .update(projectIcons)
          .set({
            mode: nextMode,
            unicode: nextUnicode,
            isMulticolor,
            monochromeSvg: nextMonochromeSvg,
            monochromeStale: nextMonochromeStale,
            originalSvg: sanitized.sanitizedSvg,
            graphicHash,
            transformJson,
            sourceMetaJson,
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          })
          .where(eq(projectIcons.id, iconId))
          .run();
        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        return toIconItem({
          ...row,
          mode: nextMode,
          unicode: nextUnicode,
          isMulticolor,
          monochromeSvg: nextMonochromeSvg,
          monochromeStale: nextMonochromeStale,
          originalSvg: sanitized.sanitizedSvg,
          graphicHash,
          transformJson,
          sourceMetaJson,
          version: row.version + 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
        });
      });
    },

    updateTransform(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      input: TransformIconInput,
    ): IconItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        assertIconVersion(row, input.expectedVersion);
        const now = Date.now();
        const transformJson = JSON.stringify(input.transform);
        orm
          .update(projectIcons)
          .set({
            transformJson,
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          })
          .where(eq(projectIcons.id, iconId))
          .run();
        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        return toIconItem({
          ...row,
          transformJson,
          version: row.version + 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
        });
      });
    },

    resetTransform(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      input: MonochromeConfirmInput,
    ): IconItem {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        assertIconVersion(row, input.expectedVersion);
        const now = Date.now();
        const transformJson = JSON.stringify(DEFAULT_TRANSFORM);
        orm
          .update(projectIcons)
          .set({
            transformJson,
            version: row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          })
          .where(eq(projectIcons.id, iconId))
          .run();
        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
        return toIconItem({
          ...row,
          transformJson,
          version: row.version + 1,
          updatedBy: actor.id,
          updatedByName: actor.displayName,
          updatedAt: now,
        });
      });
    },

    deleteIcon(
      projectId: string,
      actor: AuthUser,
      iconId: string,
      expectedVersion: number,
    ): void {
      withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const row = requireIconRow(projectId, iconId);
        assertIconVersion(row, expectedVersion);
        const now = Date.now();
        recordReleaseDeletionHooks(project, [row], actor, now);
        recordSlugHistory(orm, {
          projectId,
          slug: row.slug,
          lastUnicode: row.unicode,
          lastMode: row.mode,
          lastSvg: row.originalSvg,
          fate: 'deleted',
          renamedToSlug: null,
          recordedByName: actor.displayName,
          recordedAt: now,
        });
        detachUnicodeFromIcon(orm, projectId, row.id);
        orm.delete(projectIcons).where(eq(projectIcons.id, iconId)).run();
        orm
          .update(projects)
          .set({ draftRevision: sql`${projects.draftRevision} + 1`, updatedAt: now })
          .where(eq(projects.id, projectId))
          .run();
      });
    },

    getIconSvg(
      projectId: string,
      iconId: string,
      variant: DownloadSvgVariant,
    ): { svg: string; filename: string } {
      const row = requireIconRow(projectId, iconId);
      if (variant === 'original') {
        return { svg: row.originalSvg, filename: `${row.slug}-draft-original.svg` };
      }
      const svg = applyTransformToSvg(row.originalSvg, parseTransform(row.transformJson));
      return { svg, filename: `${row.slug}-draft.svg` };
    },

    moveGroupBatch(
      projectId: string,
      actor: AuthUser,
      input: BatchMoveGroupInput,
    ): BatchMoveResult {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        if (input.groupId !== null) {
          requireGroupInProject(projectId, input.groupId);
        }
        const rows = requireSelectionRows(projectId, input.selection);
        const now = Date.now();
        const changed = rows.filter((row) => row.groupId !== input.groupId);
        if (changed.length > 0) {
          orm
            .update(projectIcons)
            .set({
              groupId: input.groupId,
              version: sql`${projectIcons.version} + 1`,
              updatedBy: actor.id,
              updatedByName: actor.displayName,
              updatedAt: now,
            })
            .where(
              and(
                eq(projectIcons.projectId, projectId),
                inArray(projectIcons.id, changed.map((row) => row.id)),
              ),
            )
            .run();
          incrementProjectRevision(projectId, now, changed.length);
        }
        return {
          total: rows.length,
          updated: changed.length,
          unchanged: rows.length - changed.length,
        };
      });
    },

    addKeywordsBatch(
      projectId: string,
      actor: AuthUser,
      input: BatchAddKeywordsInput,
    ): BatchMoveResult {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const rows = requireSelectionRows(projectId, input.selection);
        const now = Date.now();
        const incoming = Array.from(new Set(input.keywords));
        const plans: Array<{ row: IconRow; keywords: string[] }> = [];
        const violations: Array<{ id: string; slug: string; count: number }> = [];
        let unchanged = 0;
        for (const row of rows) {
          const existing = parseKeywords(row.keywordsJson);
          const additions = incoming.filter((keyword) => !existing.includes(keyword));
          if (additions.length === 0) {
            unchanged += 1;
            continue;
          }
          const nextKeywords = [...existing, ...additions];
          if (nextKeywords.length > 20) {
            violations.push({ id: row.id, slug: row.slug, count: nextKeywords.length });
            continue;
          }
          plans.push({ row, keywords: nextKeywords });
        }
        if (violations.length > 0) {
          throw new AppError(
            400,
            ERROR_CODES.KEYWORD_LIMIT_EXCEEDED,
            '添加后关键词不能超过 20 个',
            { icons: violations },
          );
        }
        for (const plan of plans) {
          orm
            .update(projectIcons)
            .set({
              keywordsJson: JSON.stringify(plan.keywords),
              version: sql`${projectIcons.version} + 1`,
              updatedBy: actor.id,
              updatedByName: actor.displayName,
              updatedAt: now,
            })
            .where(eq(projectIcons.id, plan.row.id))
            .run();
        }
        if (plans.length > 0) {
          incrementProjectRevision(projectId, now, plans.length);
        }
        return { total: rows.length, updated: plans.length, unchanged };
      });
    },

    previewDeleteBatch(projectId: string, input: BatchSelectionInput): BatchDeletePreview {
      const project = requireProjectRow(orm, projectId);
      const rows = requireSelectionRows(projectId, input.selection);
      const { prefix } = parseFontConfig(project.fontConfigJson);
      const icons: BatchIconSummary[] = [];
      const invalidReferences: BatchInvalidReference[] = [];
      for (const row of rows) {
        const className = row.mode === 'font' ? `${prefix}${row.slug}` : null;
        icons.push({
          id: row.id,
          slug: row.slug,
          displayName: row.displayName,
          groupId: row.groupId ?? null,
          mode: row.mode,
          unicode: row.unicode ?? null,
          className,
          isMulticolor: row.isMulticolor,
          monochromeStale: row.monochromeStale,
          version: row.version,
        });
        if (row.mode === 'font') {
          invalidReferences.push({
            iconId: row.id,
            slug: row.slug,
            displayName: row.displayName,
            className: `${prefix}${row.slug}`,
            unicode: row.unicode ?? null,
            unicodeLabel: row.unicode === null ? null : formatUnicodeLabel(row.unicode),
          });
        }
      }
      return { total: rows.length, icons, invalidReferences };
    },

    deleteBatch(
      projectId: string,
      actor: AuthUser,
      input: BatchSelectionInput,
    ): BatchDeleteResult {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const rows = requireSelectionRows(projectId, input.selection);
        const now = Date.now();
        recordReleaseDeletionHooks(project, rows, actor, now);
        for (const row of rows) {
          recordSlugHistory(orm, {
            projectId,
            slug: row.slug,
            lastUnicode: row.unicode,
            lastMode: row.mode,
            lastSvg: row.originalSvg,
            fate: 'deleted',
            renamedToSlug: null,
            recordedByName: actor.displayName,
            recordedAt: now,
          });
          detachUnicodeFromIcon(orm, projectId, row.id);
        }
        orm
          .delete(projectIcons)
          .where(
            and(
              eq(projectIcons.projectId, projectId),
              inArray(projectIcons.id, rows.map((row) => row.id)),
            ),
          )
          .run();
        incrementProjectRevision(projectId, now, rows.length);
        return { total: rows.length, deleted: rows.length };
      });
    },

    previewMonochromeBatch(
      projectId: string,
      input: BatchSelectionInput,
    ): BatchMonochromePreviewResult {
      requireProjectRow(orm, projectId);
      const rows = requireSelectionRows(projectId, input.selection);
      const items: BatchMonochromePreviewItem[] = [];
      let convertible = 0;
      let skipped = 0;
      let failed = 0;
      for (const row of rows) {
        if (!row.isMulticolor) {
          skipped += 1;
          items.push({
            iconId: row.id,
            slug: row.slug,
            displayName: row.displayName,
            status: 'skipped',
            reason: 'NOT_MULTICOLOR',
            message: '仅多色图标支持单色转换',
          });
          continue;
        }
        try {
          const previewSvg = convertToMonochrome(row.originalSvg);
          convertible += 1;
          items.push({
            iconId: row.id,
            slug: row.slug,
            displayName: row.displayName,
            status: 'ready',
            previewSvg,
            monochromeStale: row.monochromeStale,
            hasMonochrome: row.monochromeSvg !== null,
          });
        } catch (error) {
          failed += 1;
          const reason = error instanceof Error ? error.message : '单色转换失败';
          items.push({
            iconId: row.id,
            slug: row.slug,
            displayName: row.displayName,
            status: 'failed',
            reason: 'MONOCHROME_CONVERSION_FAILED',
            message: `单色转换失败：${reason}`,
          });
        }
      }
      return { total: rows.length, convertible, skipped, failed, items };
    },

    confirmMonochromeBatch(
      projectId: string,
      actor: AuthUser,
      input: BatchSelectionInput,
    ): BatchMonochromeConfirmResult {
      return withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        const rows = requireSelectionRows(projectId, input.selection);
        const now = Date.now();
        const outcomes: Array<BatchMonochromeConfirmResultItem | undefined> = new Array(
          rows.length,
        );
        const pending: Array<{
          index: number;
          row: IconRow;
          previewSvg: string;
          needsUnicode: boolean;
        }> = [];
        let skipped = 0;
        let failed = 0;
        rows.forEach((row, index) => {
          if (!row.isMulticolor) {
            skipped += 1;
            outcomes[index] = {
              iconId: row.id,
              slug: row.slug,
              displayName: row.displayName,
              status: 'skipped',
              reason: 'NOT_MULTICOLOR',
              message: '仅多色图标支持单色转换',
            };
            return;
          }
          try {
            const previewSvg = convertToMonochrome(row.originalSvg);
            pending.push({
              index,
              row,
              previewSvg,
              needsUnicode: row.unicode === null,
            });
          } catch (error) {
            failed += 1;
            const reason = error instanceof Error ? error.message : '单色转换失败';
            outcomes[index] = {
              iconId: row.id,
              slug: row.slug,
              displayName: row.displayName,
              status: 'failed',
              reason: 'MONOCHROME_CONVERSION_FAILED',
              message: `单色转换失败：${reason}`,
            };
          }
        });

        const codeRequests = pending
          .filter((item) => item.needsUnicode)
          .map((item) => ({ iconId: item.row.id, slug: item.row.slug }));
        const allocatedCodes = allocateCodesOrThrow(projectId, codeRequests, now);
        const codeByIcon = new Map<string, number>();
        codeRequests.forEach((request, index) => {
          const code = allocatedCodes[index];
          if (code !== undefined) {
            codeByIcon.set(request.iconId, code);
          }
        });

        let confirmed = 0;
        for (const item of pending) {
          const unicode = item.row.unicode ?? codeByIcon.get(item.row.id);
          if (unicode === undefined) {
            throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, '编码分配结果异常');
          }
          const nextRow: IconRow = {
            ...item.row,
            monochromeSvg: item.previewSvg,
            monochromeStale: false,
            mode: 'font',
            unicode,
            version: item.row.version + 1,
            updatedBy: actor.id,
            updatedByName: actor.displayName,
            updatedAt: now,
          };
          orm
            .update(projectIcons)
            .set({
              monochromeSvg: item.previewSvg,
              monochromeStale: false,
              mode: 'font',
              unicode,
              version: item.row.version + 1,
              updatedBy: actor.id,
              updatedByName: actor.displayName,
              updatedAt: now,
            })
            .where(eq(projectIcons.id, item.row.id))
            .run();
          confirmed += 1;
          outcomes[item.index] = {
            iconId: item.row.id,
            slug: item.row.slug,
            displayName: item.row.displayName,
            status: 'confirmed',
            icon: toIconItem(nextRow),
          };
        }
        if (confirmed > 0) {
          incrementProjectRevision(projectId, now, confirmed);
        }
        return {
          total: rows.length,
          confirmed,
          skipped,
          failed,
          results: outcomes as BatchMonochromeConfirmResultItem[],
        };
      });
    },

    exportDraftSvgs(
      projectId: string,
      input: DraftSvgExportInput,
    ): { filename: string; data: Uint8Array } {
      const project = requireProjectRow(orm, projectId);
      const rows = requireSelectionRows(projectId, input.selection);
      const now = Date.now();
      const files: Record<string, Uint8Array> = {};
      const noticeEntries: Array<{ row: IconRow; fileName: string }> = [];
      for (const row of rows) {
        const baseName =
          input.variant === 'original' ? `${row.slug}-draft-original` : `${row.slug}-draft`;
        const fileName = `svg/${baseName}.svg`;
        const svg =
          input.variant === 'original'
            ? row.originalSvg
            : applyTransformToSvg(row.originalSvg, parseTransform(row.transformJson));
        files[fileName] = strToU8(svg);
        noticeEntries.push({ row, fileName });
      }
      files['NOTICE.txt'] = strToU8(buildNoticeText(project, input.variant, noticeEntries, now));
      const data = zipSync(files);
      const variantPart = input.variant === 'original' ? 'original-svgs' : 'svgs';
      return { filename: `${project.slug}-draft-${variantPart}.zip`, data };
    },
  };
}
