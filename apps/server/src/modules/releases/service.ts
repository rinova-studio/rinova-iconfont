import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ERROR_CODES,
  createUlid,
  computeReleaseDiff,
  parseUnicodeQuery,
  recommendNextVersion,
  validateReleaseVersion,
  DEFAULT_TRANSFORM,
  type AuthUser,
  type DraftIconSnapshot,
  type FontConfig,
  type FontFormat,
  type IconSourceMeta,
  type IconTransform,
  type InvalidReferenceItem,
  type ProjectSnapshotInput,
  type PublishReleaseInput,
  type ReleaseChangeItem,
  type ReleaseConfigChangeItem,
  type ReleaseDetail,
  type ReleaseDetailQuery,
  type ReleaseDetailResponse,
  type ReleaseDiffResult,
  type ReleaseIconItem,
  type ReleaseIconSelection,
  type ReleaseIconSnapshot,
  type ReleaseListResponse,
  type ReleasePreviewResponse,
  type ReleaseSvgExportInput,
  type ReleaseSummary,
  formatUnicodeLabel,
} from '@rinova/shared';
import {
  FontCompilerError,
  compileReleaseArtifacts,
} from '@rinova/font-compiler';
import { applyTransformToSvg } from '@rinova/svg-engine';
import { and, asc, desc, eq, inArray, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import {
  projectGroups,
  projectIcons,
  projects,
  releaseIcons,
  releases,
} from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import type { DataPaths } from '../../storage/paths.js';
import {
  assertProjectActive,
  parseFontConfig,
  requireProjectRow,
  type ProjectRow,
} from '../projects/service.js';
import {
  clearProjectDraftDeletions,
  listProjectDraftDeletions,
} from './deletion-tracking.js';

export type IconRow = typeof projectIcons.$inferSelect;
export type ReleaseRow = typeof releases.$inferSelect;
export type ReleaseIconRow = typeof releaseIcons.$inferSelect;

export interface ReleasesService {
  previewRelease(projectId: string): ReleasePreviewResponse;
  publishRelease(
    projectId: string,
    actor: AuthUser,
    input: PublishReleaseInput,
  ): Promise<{ release: ReleaseDetail }>;
  listReleases(projectId: string): ReleaseListResponse;
  getRelease(
    projectId: string,
    releaseId: string,
    query: ReleaseDetailQuery,
  ): ReleaseDetailResponse;
  downloadReleaseZip(
    projectId: string,
    releaseId: string,
  ): { filename: string; data: Buffer; sha256: string };
  exportReleaseSvgs(
    projectId: string,
    releaseId: string,
    input: ReleaseSvgExportInput,
  ): { filename: string; data: Uint8Array };
}

export interface ReleasesServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  paths: DataPaths;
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

function parseFormats(json: string, fallback: FontFormat[]): FontFormat[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (Array.isArray(parsed)) {
      const formats = parsed.filter(
        (item): item is FontFormat => item === 'woff2' || item === 'woff' || item === 'ttf',
      );
      if (formats.length > 0 || parsed.length === 0) {
        return formats;
      }
    }
  } catch {
    void 0;
  }
  return fallback;
}

function parseStoredChanges(json: string): {
  changes: ReleaseChangeItem[];
  configChanges: ReleaseConfigChangeItem[];
} {
  const changes: ReleaseChangeItem[] = [];
  const configChanges: ReleaseConfigChangeItem[] = [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item || typeof item !== 'object') {
          continue;
        }
        const record = item as { category?: unknown };
        if (record.category === 'config_changed') {
          configChanges.push(item as ReleaseConfigChangeItem);
        } else {
          changes.push(item as ReleaseChangeItem);
        }
      }
    }
  } catch {
    void 0;
  }
  return { changes, configChanges };
}

function parseBreakingChanges(json: string): InvalidReferenceItem[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as InvalidReferenceItem[]) : [];
  } catch {
    return [];
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildSearchCondition(q: string): SQL | undefined {
  const pattern = `%${escapeLike(q.toLowerCase())}%`;
  const textCondition = or(
    sql`lower(${releaseIcons.slug}) like ${pattern} escape '\\'`,
    sql`lower(${releaseIcons.displayName}) like ${pattern} escape '\\'`,
    sql`lower(${releaseIcons.keywordsJson}) like ${pattern} escape '\\'`,
  );
  const codes = parseUnicodeQuery(q);
  return codes.length > 0 ? or(textCondition, inArray(releaseIcons.unicode, codes)) : textCondition;
}

function toDraftSnapshot(row: IconRow, groupName: string | null): DraftIconSnapshot {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    keywords: parseKeywords(row.keywordsJson),
    groupId: row.groupId ?? null,
    groupName,
    mode: row.mode,
    unicode: row.unicode ?? null,
    isMulticolor: row.isMulticolor,
    originalSvg: row.originalSvg,
    monochromeSvg: row.monochromeSvg ?? null,
    graphicHash: row.graphicHash,
    transform: parseTransform(row.transformJson),
    sourceMeta: parseSourceMeta(row.sourceMetaJson),
    updatedByName: row.updatedByName ?? null,
    updatedAt: row.updatedAt,
  };
}

function toBaseSnapshot(row: ReleaseIconRow): ReleaseIconSnapshot {
  return {
    releaseIconId: row.id,
    draftIconId: row.draftIconId,
    slug: row.slug,
    displayName: row.displayName,
    keywords: parseKeywords(row.keywordsJson),
    groupName: row.groupName ?? null,
    mode: row.mode,
    unicode: row.unicode ?? null,
    isMulticolor: row.isMulticolor,
    originalSvg: row.originalSvg,
    monochromeSvg: row.monochromeSvg ?? null,
    transform: parseTransform(row.transformJson),
    sourceMeta: parseSourceMeta(row.sourceMetaJson),
    lastModifiedByName: row.lastModifiedByName ?? null,
    lastModifiedAt: row.lastModifiedAt,
  };
}

function toReleaseSummary(row: ReleaseRow, projectSlug: string): ReleaseSummary {
  const fontConfig = parseFontConfig(row.fontConfigJson);
  return {
    id: row.id,
    projectId: row.projectId,
    version: row.version,
    seqNo: row.seqNo,
    notes: row.notes,
    publisherId: row.publisherId ?? null,
    publisherName: row.publisherName,
    publishedAt: row.publishedAt,
    fontConfig,
    fontFormats: parseFormats(row.fontFormatsJson, fontConfig.formats),
    iconCount: row.iconCount,
    fontIconCount: row.fontIconCount,
    svgOnlyCount: row.svgOnlyCount,
    zipFileName: `${projectSlug}-${row.version}.zip`,
    zipSha256: row.zipSha256,
    zipSize: row.zipSize,
  };
}

function toReleaseDetail(
  row: ReleaseRow,
  projectSlug: string,
  parts: {
    changes: ReleaseChangeItem[];
    configChanges: ReleaseConfigChangeItem[];
    breakingChanges: InvalidReferenceItem[];
  },
): ReleaseDetail {
  return {
    ...toReleaseSummary(row, projectSlug),
    changes: parts.changes,
    configChanges: parts.configChanges,
    breakingChanges: parts.breakingChanges,
  };
}

function toReleaseIconItem(row: ReleaseIconRow, fontConfig: FontConfig): ReleaseIconItem {
  return {
    id: row.id,
    releaseId: row.releaseId,
    draftIconId: row.draftIconId,
    slug: row.slug,
    displayName: row.displayName,
    keywords: parseKeywords(row.keywordsJson),
    groupName: row.groupName ?? null,
    mode: row.mode,
    unicode: row.unicode ?? null,
    unicodeLabel: formatUnicodeLabel(row.unicode ?? null),
    className: row.mode === 'font' ? `${fontConfig.prefix}${row.slug}` : null,
    isMulticolor: row.isMulticolor,
    originalSvg: row.originalSvg,
    monochromeSvg: row.monochromeSvg ?? null,
    transform: parseTransform(row.transformJson),
    sourceMeta: parseSourceMeta(row.sourceMetaJson),
    lastModifiedByName: row.lastModifiedByName ?? null,
    lastModifiedAt: row.lastModifiedAt,
  };
}

function buildReleaseLicenseNotice(
  project: ProjectRow,
  release: ReleaseRow,
  variant: ReleaseSvgExportInput['variant'],
  entries: Array<{ row: ReleaseIconRow; fileName: string }>,
  now: number,
): string {
  const lines = [
    'THIRD_PARTY_LICENSES',
    '====================',
    '',
    `项目：${project.name}（${project.slug}）`,
    `版本：${release.version}`,
    `来源：已发布版本 ${release.version}`,
    `导出图形：${variant === 'original' ? '原始 SVG' : '调整后 SVG'}`,
    `导出时间：${new Date(now).toISOString()}`,
    `文件数：${entries.length}`,
    '',
    '图标来源与许可声明：',
  ];
  for (const entry of entries) {
    const meta = parseSourceMeta(entry.row.sourceMetaJson);
    const parts = [`来源类型：${meta.kind}`, `来源：${meta.sourceName}`, `许可：${meta.license}`];
    if (meta.collectionName) parts.push(`图标集：${meta.collectionName}`);
    if (meta.originalId) parts.push(`原始标识：${meta.originalId}`);
    if (meta.author) parts.push(`作者：${meta.author}`);
    if (meta.sourceUrl) parts.push(`来源地址：${meta.sourceUrl}`);
    if (meta.licenseUrl) parts.push(`许可地址：${meta.licenseUrl}`);
    const display = entry.row.displayName ? ` (${entry.row.displayName})` : '';
    lines.push(`- ${entry.row.slug}${display} | ${parts.join(' | ')} | 文件：${entry.fileName}`);
  }
  return `${lines.join('\n')}\n`;
}

export function createReleasesService(deps: ReleasesServiceDeps): ReleasesService {
  const { sqlite, orm, paths } = deps;

  function findLatestReleaseRow(project: ProjectRow): ReleaseRow | null {
    if (!project.latestReleaseId) {
      return null;
    }
    return (
      orm
        .select()
        .from(releases)
        .where(and(eq(releases.id, project.latestReleaseId), eq(releases.projectId, project.id)))
        .get() ?? null
    );
  }

  function requireReleaseRow(projectId: string, releaseId: string): ReleaseRow {
    const row = orm
      .select()
      .from(releases)
      .where(and(eq(releases.id, releaseId), eq(releases.projectId, projectId)))
      .get();
    if (!row) {
      throw new AppError(404, ERROR_CODES.RELEASE_NOT_FOUND, '版本不存在');
    }
    return row;
  }

  function listExistingVersions(projectId: string): string[] {
    return orm
      .select({ version: releases.version })
      .from(releases)
      .where(eq(releases.projectId, projectId))
      .all()
      .map((row) => row.version);
  }

  function loadDraftSnapshot(
    project: ProjectRow,
    latest: ReleaseRow | null,
  ): {
    draftRows: IconRow[];
    draftIcons: DraftIconSnapshot[];
    diff: ReleaseDiffResult;
  } {
    const groupRows = orm
      .select()
      .from(projectGroups)
      .where(eq(projectGroups.projectId, project.id))
      .all();
    const groupNames = new Map(groupRows.map((group) => [group.id, group.name]));
    const draftRows = orm
      .select()
      .from(projectIcons)
      .where(eq(projectIcons.projectId, project.id))
      .orderBy(asc(projectIcons.createdAt), asc(projectIcons.id))
      .all();
    const draftIcons = draftRows.map((row) =>
      toDraftSnapshot(row, row.groupId ? groupNames.get(row.groupId) ?? null : null),
    );
    const baseIcons = latest
      ? orm
          .select()
          .from(releaseIcons)
          .where(eq(releaseIcons.releaseId, latest.id))
          .orderBy(asc(releaseIcons.slug))
          .all()
          .map(toBaseSnapshot)
      : [];
    const draftDeletions = listProjectDraftDeletions(orm, project.id);
    const input: ProjectSnapshotInput = {
      baseReleaseId: latest?.id ?? null,
      baseIcons,
      draftIcons,
      baseFontConfig: latest ? parseFontConfig(latest.fontConfigJson) : null,
      draftFontConfig: parseFontConfig(project.fontConfigJson),
      draftDeletions,
      draftFontConfigUpdatedByName: project.fontConfigUpdatedByName ?? null,
      draftFontConfigUpdatedAt: project.fontConfigUpdatedAt ?? null,
    };
    return { draftRows, draftIcons, diff: computeReleaseDiff(input) };
  }

  function clearPublishingLock(projectId: string): void {
    try {
      withImmediateTransaction(sqlite, () => {
        orm
          .update(projects)
          .set({ isPublishing: false })
          .where(and(eq(projects.id, projectId), eq(projects.isPublishing, true)))
          .run();
      });
    } catch {
      void 0;
    }
  }

  function requireReleaseSelectionRows(
    projectId: string,
    releaseId: string,
    selection: ReleaseIconSelection,
  ): ReleaseIconRow[] {
    if (selection.mode === 'ids') {
      const rows = orm
        .select()
        .from(releaseIcons)
        .where(
          and(
            eq(releaseIcons.projectId, projectId),
            eq(releaseIcons.releaseId, releaseId),
            inArray(releaseIcons.id, selection.ids),
          ),
        )
        .orderBy(asc(releaseIcons.slug))
        .all();
      if (rows.length !== selection.ids.length) {
        const found = new Set(rows.map((row) => row.id));
        const missingIds = selection.ids.filter((id) => !found.has(id));
        throw new AppError(404, ERROR_CODES.ICON_NOT_FOUND, '部分选中的版本图标不存在', {
          missingIds,
        });
      }
      return rows;
    }
    const conditions: SQL[] = [
      eq(releaseIcons.projectId, projectId),
      eq(releaseIcons.releaseId, releaseId),
    ];
    const filter = selection.filter ?? {};
    if (filter.groupName) {
      conditions.push(eq(releaseIcons.groupName, filter.groupName));
    }
    if (filter.q) {
      const search = buildSearchCondition(filter.q);
      if (search) {
        conditions.push(search);
      }
    }
    if (selection.excludeIds.length > 0) {
      conditions.push(notInArray(releaseIcons.id, selection.excludeIds));
    }
    const rows = orm
      .select()
      .from(releaseIcons)
      .where(and(...conditions))
      .orderBy(asc(releaseIcons.slug))
      .all();
    if (rows.length === 0) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '所选图标为空', [
        { path: 'selection', message: '未匹配到任何图标' },
      ]);
    }
    return rows;
  }

  return {
    previewRelease(projectId: string): ReleasePreviewResponse {
      const project = requireProjectRow(orm, projectId);
      assertProjectActive(project);
      const latest = findLatestReleaseRow(project);
      const { diff } = loadDraftSnapshot(project, latest);
      const recommendedVersion = recommendNextVersion({
        releaseCount: project.releaseCount,
        lastVersion: latest?.version ?? null,
        lastSeqNo: latest?.seqNo ?? null,
        existingVersions: listExistingVersions(projectId),
      });
      return {
        draftRevision: project.draftRevision,
        recommendedVersion,
        latestRelease: latest ? toReleaseSummary(latest, project.slug) : null,
        diff,
      };
    },

    async publishRelease(
      projectId: string,
      actor: AuthUser,
      input: PublishReleaseInput,
    ): Promise<{ release: ReleaseDetail }> {
      const now = Date.now();
      const releaseId = createUlid(now);
      const frozen = withImmediateTransaction(sqlite, () => {
        const project = requireProjectRow(orm, projectId);
        assertProjectActive(project);
        if (project.isPublishing) {
          throw new AppError(409, ERROR_CODES.PROJECT_PUBLISHING, '项目正在发布中，请稍后重试');
        }
        if (project.draftRevision !== input.expectedDraftRevision) {
          throw new AppError(
            409,
            ERROR_CODES.DRAFT_CHANGED,
            '草稿已被其他成员修改，请重新核对后再发布',
            { currentDraftRevision: project.draftRevision },
          );
        }
        const latest = findLatestReleaseRow(project);
        const versionCheck = validateReleaseVersion(
          input.version,
          listExistingVersions(projectId),
        );
        if (!versionCheck.ok) {
          if (versionCheck.conflict) {
            throw new AppError(
              409,
              ERROR_CODES.VERSION_ALREADY_EXISTS,
              versionCheck.message ?? '版本号已被本项目使用',
              { version: versionCheck.version },
            );
          }
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, versionCheck.message ?? '版本号格式不合法', [
            { path: 'version', message: versionCheck.message ?? '版本号格式不合法' },
          ]);
        }
        const snapshot = loadDraftSnapshot(project, latest);
        if (snapshot.draftRows.length === 0) {
          throw new AppError(400, ERROR_CODES.EMPTY_RELEASE, '项目没有任何图标，无法发布');
        }
        if (!snapshot.diff.isFirstRelease && !snapshot.diff.hasChanges) {
          throw new AppError(
            409,
            ERROR_CODES.NO_RELEASE_CHANGES,
            '当前草稿与最新版本一致，没有可发布变更',
          );
        }
        if (snapshot.diff.breakingChanges.length > 0 && input.confirmedBreaking !== true) {
          throw new AppError(
            409,
            ERROR_CODES.BREAKING_REFERENCES_CONFIRMATION_REQUIRED,
            '存在失效引用，请核对并勾选确认后再发布',
            { breakingChanges: snapshot.diff.breakingChanges },
          );
        }
        const seqNo = Math.max(project.releaseCount, latest?.seqNo ?? 0) + 1;
        const fontConfig = parseFontConfig(project.fontConfigJson);
        orm
          .update(projects)
          .set({ isPublishing: true })
          .where(eq(projects.id, projectId))
          .run();
        return {
          project,
          draftRows: snapshot.draftRows,
          draftIcons: snapshot.draftIcons,
          diff: snapshot.diff,
          fontConfig,
          seqNo,
          version: versionCheck.version,
          notes: input.notes ?? '',
        };
      });

      let targetPath: string | null = null;
      try {
        const compileIcons = frozen.draftRows.map((row) => ({
          id: row.id,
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
        }));
        const compiled = await compileReleaseArtifacts({
          project: {
            id: frozen.project.id,
            name: frozen.project.name,
            slug: frozen.project.slug,
          },
          version: frozen.version,
          fontConfig: frozen.fontConfig,
          icons: compileIcons,
          generatedAt: now,
        });
        const zipBuffer = Buffer.from(compiled.zip);
        const sha256 = createHash('sha256').update(zipBuffer).digest('hex');
        const zipSize = zipBuffer.byteLength;
        fs.mkdirSync(paths.tmpDir, { recursive: true });
        fs.mkdirSync(path.join(paths.releasesDir, projectId), { recursive: true });
        const tmpPath = path.join(paths.tmpDir, `release-${releaseId}.zip`);
        targetPath = path.join(paths.releasesDir, projectId, `${releaseId}.zip`);
        fs.writeFileSync(tmpPath, zipBuffer);
        fs.renameSync(tmpPath, targetPath);
        const zipRelPath = `releases/${projectId}/${releaseId}.zip`;

        const result = withImmediateTransaction(sqlite, () => {
          const currentProject = requireProjectRow(orm, projectId);
          if (!currentProject.isPublishing) {
            throw new AppError(409, ERROR_CODES.PROJECT_PUBLISHING, '发布状态已变化，请重试');
          }
          const publishedAt = Date.now();
          const fontIconCount = frozen.draftIcons.filter((icon) => icon.mode === 'font').length;
          const svgOnlyCount = frozen.draftIcons.length - fontIconCount;
          const storedChanges = [...frozen.diff.changes, ...frozen.diff.configChanges];
          const row: ReleaseRow = {
            id: releaseId,
            projectId,
            version: frozen.version,
            seqNo: frozen.seqNo,
            notes: frozen.notes,
            publisherId: actor.id,
            publisherName: actor.displayName,
            publishedAt,
            fontConfigJson: JSON.stringify(frozen.fontConfig),
            fontFormatsJson: JSON.stringify(frozen.fontConfig.formats),
            iconCount: frozen.draftIcons.length,
            fontIconCount,
            svgOnlyCount,
            changesJson: JSON.stringify(storedChanges),
            breakingChangesJson: JSON.stringify(frozen.diff.breakingChanges),
            zipRelPath,
            zipSha256: sha256,
            zipSize,
          };
          orm.insert(releases).values(row).run();
          const draftById = new Map(frozen.draftIcons.map((icon) => [icon.id, icon]));
          for (const draftRow of frozen.draftRows) {
            const snapshot = draftById.get(draftRow.id);
            if (!snapshot) {
              continue;
            }
            const iconRow: ReleaseIconRow = {
              id: createUlid(publishedAt),
              releaseId,
              projectId,
              draftIconId: snapshot.id,
              slug: snapshot.slug,
              displayName: snapshot.displayName,
              keywordsJson: JSON.stringify(snapshot.keywords),
              groupName: snapshot.groupName,
              mode: snapshot.mode,
              unicode: snapshot.unicode,
              isMulticolor: snapshot.isMulticolor,
              originalSvg: snapshot.originalSvg,
              monochromeSvg: snapshot.monochromeSvg,
              transformJson: JSON.stringify(snapshot.transform),
              sourceMetaJson: JSON.stringify(snapshot.sourceMeta),
              lastModifiedByName: snapshot.updatedByName,
              lastModifiedAt: snapshot.updatedAt,
            };
            orm.insert(releaseIcons).values(iconRow).run();
          }
          clearProjectDraftDeletions(orm, projectId);
          orm
            .update(projects)
            .set({
              latestReleaseId: releaseId,
              releaseCount: currentProject.releaseCount + 1,
              isPublishing: false,
              updatedAt: publishedAt,
            })
            .where(eq(projects.id, projectId))
            .run();
          return row;
        });
        return {
          release: toReleaseDetail(result, frozen.project.slug, {
            changes: frozen.diff.changes,
            configChanges: frozen.diff.configChanges,
            breakingChanges: frozen.diff.breakingChanges,
          }),
        };
      } catch (error) {
        if (targetPath) {
          fs.rmSync(targetPath, { force: true });
        }
        clearPublishingLock(projectId);
        if (error instanceof AppError) {
          throw error;
        }
        if (error instanceof FontCompilerError) {
          const first = error.failures[0];
          const message = first
            ? `发布编译失败：${first.slug} ${first.reason}`
            : `发布编译失败：${error.message}`;
          throw new AppError(422, ERROR_CODES.RELEASE_COMPILE_FAILED, message, {
            failures: error.failures,
            reason: error.message,
          });
        }
        throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, '发布生成失败，请稍后重试');
      }
    },

    listReleases(projectId: string): ReleaseListResponse {
      const project = requireProjectRow(orm, projectId);
      const rows = orm
        .select()
        .from(releases)
        .where(eq(releases.projectId, projectId))
        .orderBy(desc(releases.seqNo), desc(releases.publishedAt))
        .all();
      return { releases: rows.map((row) => toReleaseSummary(row, project.slug)) };
    },

    getRelease(
      projectId: string,
      releaseId: string,
      query: ReleaseDetailQuery,
    ): ReleaseDetailResponse {
      const project = requireProjectRow(orm, projectId);
      const row = requireReleaseRow(projectId, releaseId);
      const fontConfig = parseFontConfig(row.fontConfigJson);
      const conditions: SQL[] = [
        eq(releaseIcons.projectId, projectId),
        eq(releaseIcons.releaseId, releaseId),
      ];
      if (query.q) {
        const search = buildSearchCondition(query.q);
        if (search) {
          conditions.push(search);
        }
      }
      const where = and(...conditions);
      const totalRow = orm
        .select({ count: sql<number>`count(*)` })
        .from(releaseIcons)
        .where(where)
        .get();
      const total = totalRow?.count ?? 0;
      const iconRows = orm
        .select()
        .from(releaseIcons)
        .where(where)
        .orderBy(asc(releaseIcons.slug))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .all();
      const stored = parseStoredChanges(row.changesJson);
      return {
        release: toReleaseDetail(row, project.slug, {
          changes: stored.changes,
          configChanges: stored.configChanges,
          breakingChanges: parseBreakingChanges(row.breakingChangesJson),
        }),
        icons: iconRows.map((iconRow) => toReleaseIconItem(iconRow, fontConfig)),
        iconsTotal: total,
        iconsPage: query.page,
        iconsPageSize: query.pageSize,
        iconsTotalPages: Math.ceil(total / query.pageSize),
      };
    },

    downloadReleaseZip(
      projectId: string,
      releaseId: string,
    ): { filename: string; data: Buffer; sha256: string } {
      const project = requireProjectRow(orm, projectId);
      const row = requireReleaseRow(projectId, releaseId);
      const storageRoot = path.resolve(paths.storageDir);
      const filePath = path.resolve(storageRoot, row.zipRelPath);
      if (!filePath.startsWith(`${storageRoot}${path.sep}`) || !fs.existsSync(filePath)) {
        throw new AppError(404, ERROR_CODES.RELEASE_NOT_FOUND, '版本资源包不存在');
      }
      return {
        filename: `${project.slug}-${row.version}.zip`,
        data: fs.readFileSync(filePath),
        sha256: row.zipSha256,
      };
    },

    exportReleaseSvgs(
      projectId: string,
      releaseId: string,
      input: ReleaseSvgExportInput,
    ): { filename: string; data: Uint8Array } {
      const project = requireProjectRow(orm, projectId);
      const release = requireReleaseRow(projectId, releaseId);
      const rows = requireReleaseSelectionRows(projectId, releaseId, input.selection);
      const now = Date.now();
      const files: Record<string, Uint8Array> = {};
      const noticeEntries: Array<{ row: ReleaseIconRow; fileName: string }> = [];
      for (const row of rows) {
        const suffix = input.variant === 'original' ? '-original' : '';
        const fileName = `svg/${row.slug}-${release.version}${suffix}.svg`;
        const svg =
          input.variant === 'original'
            ? row.originalSvg
            : applyTransformToSvg(row.originalSvg, parseTransform(row.transformJson));
        files[fileName] = strToU8(svg);
        noticeEntries.push({ row, fileName });
      }
      files['THIRD_PARTY_LICENSES.txt'] = strToU8(
        buildReleaseLicenseNotice(project, release, input.variant, noticeEntries, now),
      );
      const data = zipSync(files);
      const suffix = input.variant === 'original' ? '-original-svgs' : '-svgs';
      return {
        filename: `${project.slug}-${release.version}${suffix}.zip`,
        data,
      };
    },
  };
}
