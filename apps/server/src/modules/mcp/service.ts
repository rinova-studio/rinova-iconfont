import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TRANSFORM,
  ERROR_CODES,
  formatUnicodeLabel,
  mcpDownloadReleaseInputSchema,
  mcpGetIconsInputSchema,
  mcpGetReleaseInputSchema,
  mcpListLibrariesInputSchema,
  mcpListReleasesInputSchema,
  mcpSearchIconsInputSchema,
  parseUnicodeQuery,
  type IconSourceMeta,
  type IconTransform,
  type InvalidReferenceItem,
  type McpDownloadReleaseOutput,
  type McpGetIconsOutput,
  type McpGetReleaseOutput,
  type McpIconDetailResult,
  type McpLibraryItem,
  type McpListLibrariesOutput,
  type McpListReleasesOutput,
  type McpSearchIconItem,
  type McpSearchIconsOutput,
  type ReleaseChangeItem,
  type ReleaseConfigChangeItem,
} from '@rinova/shared';
import { applyTransformToSvg } from '@rinova/svg-engine';
import { asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { projects, releaseIcons, releases } from '../../db/schema.js';
import { AppError } from '../../errors.js';
import type { DataPaths } from '../../storage/paths.js';
import { parseFontConfig } from '../projects/service.js';

export interface McpService {
  listLibraries(rawArgs: unknown): McpListLibrariesOutput;
  listReleases(rawArgs: unknown): McpListReleasesOutput;
  getRelease(rawArgs: unknown): McpGetReleaseOutput;
  searchIcons(rawArgs: unknown): McpSearchIconsOutput;
  getIcons(rawArgs: unknown): McpGetIconsOutput;
  downloadRelease(rawArgs: unknown, origin?: string | null): McpDownloadReleaseOutput;
}

export interface McpServiceDeps {
  orm: OrmDatabase;
  paths: DataPaths;
  publicOrigin?: string | null;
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
  return { kind: 'paste', sourceName: '未知来源', license: '' };
}

function parseReleaseChanges(json: string): {
  added: ReleaseChangeItem[];
  modified: ReleaseChangeItem[];
  deleted: ReleaseChangeItem[];
  configChanges: ReleaseConfigChangeItem[];
} {
  try {
    const parsed = JSON.parse(json) as {
      added?: ReleaseChangeItem[];
      modified?: ReleaseChangeItem[];
      deleted?: ReleaseChangeItem[];
      configChanges?: ReleaseConfigChangeItem[];
    };
    return {
      added: Array.isArray(parsed.added) ? parsed.added : [],
      modified: Array.isArray(parsed.modified) ? parsed.modified : [],
      deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
      configChanges: Array.isArray(parsed.configChanges) ? parsed.configChanges : [],
    };
  } catch {
    return { added: [], modified: [], deleted: [], configChanges: [] };
  }
}

function parseInvalidReferences(json: string): InvalidReferenceItem[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as InvalidReferenceItem[]) : [];
  } catch {
    return [];
  }
}

function parseInputOrThrow<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } },
  raw: unknown,
): T {
  const result = schema.safeParse(raw ?? {});
  if (!result.success) {
    const first = result.error.issues[0];
    throw new AppError(
      400,
      ERROR_CODES.MCP_INVALID_PARAMS,
      first?.message ?? '工具参数不合法',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

function resolvePublishedProject(
  orm: OrmDatabase,
  libraryKey: string,
): typeof projects.$inferSelect {
  const key = libraryKey.trim();
  const byId = orm.select().from(projects).where(eq(projects.id, key)).get();
  if (byId && byId.releaseCount > 0 && byId.latestReleaseId) {
    return byId;
  }
  const bySlug = orm.select().from(projects).where(eq(projects.slug, key)).get();
  if (bySlug && bySlug.releaseCount > 0 && bySlug.latestReleaseId) {
    return bySlug;
  }
  throw new AppError(404, ERROR_CODES.PROJECT_NOT_FOUND, `未找到已发布的图标库「${key}」`);
}

function resolveRelease(
  orm: OrmDatabase,
  projectId: string,
  versionKey: string,
): typeof releases.$inferSelect {
  const key = versionKey.trim();
  const all = orm
    .select()
    .from(releases)
    .where(eq(releases.projectId, projectId))
    .orderBy(desc(releases.seqNo))
    .all();

  const normalized = key.startsWith('v') || key.startsWith('V') ? key.slice(1) : key;
  const matched = all.find(
    (rel) =>
      rel.id === key ||
      rel.version === key ||
      rel.version === normalized ||
      `v${rel.version}` === key,
  );
  if (!matched) {
    throw new AppError(
      404,
      ERROR_CODES.RELEASE_NOT_FOUND,
      `图标库中不存在版本「${key}」（不会静默替换为其他版本）`,
    );
  }
  return matched;
}

function iconMatchesQuery(
  icon: typeof releaseIcons.$inferSelect,
  lowerQ: string,
  unicodeNeedles: number[] | null,
): boolean {
  if (!lowerQ) {
    return true;
  }
  if (icon.slug.toLowerCase().includes(lowerQ)) {
    return true;
  }
  if (icon.displayName.toLowerCase().includes(lowerQ)) {
    return true;
  }
  if (unicodeNeedles && icon.unicode !== null && unicodeNeedles.includes(icon.unicode)) {
    return true;
  }
  if (icon.unicode !== null) {
    const hex = icon.unicode.toString(16).toLowerCase();
    if (`u+${hex}`.includes(lowerQ) || hex.includes(lowerQ)) {
      return true;
    }
  }
  return parseKeywords(icon.keywordsJson).some((kw) => kw.toLowerCase().includes(lowerQ));
}

export function createMcpService(deps: McpServiceDeps): McpService {
  const { orm, paths, publicOrigin } = deps;

  return {
    listLibraries(rawArgs: unknown): McpListLibrariesOutput {
      const input = parseInputOrThrow(mcpListLibrariesInputSchema, rawArgs);
      const publishedProjects = orm
        .select()
        .from(projects)
        .where(isNotNull(projects.latestReleaseId))
        .orderBy(desc(projects.updatedAt))
        .all()
        .filter((p) => p.releaseCount > 0 && Boolean(p.latestReleaseId));

      const releaseIds = publishedProjects
        .map((p) => p.latestReleaseId)
        .filter((id): id is string => Boolean(id));
      const releaseMap = new Map<string, typeof releases.$inferSelect>();
      if (releaseIds.length > 0) {
        const relRows = orm
          .select()
          .from(releases)
          .where(inArray(releases.id, releaseIds))
          .all();
        for (const rel of relRows) {
          releaseMap.set(rel.id, rel);
        }
      }

      const lowerQ = input.q?.trim().toLowerCase() ?? '';
      const matched: McpLibraryItem[] = [];

      for (const project of publishedProjects) {
        const latest = project.latestReleaseId ? releaseMap.get(project.latestReleaseId) : undefined;
        if (!latest) {
          continue;
        }
        if (input.status === 'active' && project.status !== 'active') {
          continue;
        }
        if (input.status === 'archived' && project.status !== 'archived') {
          continue;
        }
        if (
          lowerQ &&
          !project.name.toLowerCase().includes(lowerQ) &&
          !project.slug.toLowerCase().includes(lowerQ) &&
          !project.description.toLowerCase().includes(lowerQ)
        ) {
          continue;
        }
        matched.push({
          projectId: project.id,
          name: project.name,
          slug: project.slug,
          description: project.description,
          status: project.status,
          latestReleaseId: latest.id,
          latestVersion: latest.version,
          latestPublishedAt: latest.publishedAt,
          iconCount: latest.iconCount,
          fontIconCount: latest.fontIconCount,
          svgOnlyCount: latest.svgOnlyCount,
        });
      }

      const total = matched.length;
      const start = (input.page - 1) * input.pageSize;
      const pageItems = matched.slice(start, start + input.pageSize);
      return {
        libraries: pageItems,
        page: input.page,
        pageSize: input.pageSize,
        total,
        hasNextPage: start + pageItems.length < total,
      };
    },

    listReleases(rawArgs: unknown): McpListReleasesOutput {
      const input = parseInputOrThrow(mcpListReleasesInputSchema, rawArgs);
      const project = resolvePublishedProject(orm, input.library);
      const allReleases = orm
        .select()
        .from(releases)
        .where(eq(releases.projectId, project.id))
        .orderBy(desc(releases.seqNo))
        .all();

      const total = allReleases.length;
      const start = (input.page - 1) * input.pageSize;
      const slice = allReleases.slice(start, start + input.pageSize);

      return {
        projectId: project.id,
        librarySlug: project.slug,
        libraryName: project.name,
        status: project.status,
        releases: slice.map((rel) => ({
          releaseId: rel.id,
          version: rel.version,
          seqNo: rel.seqNo,
          publishedAt: rel.publishedAt,
          publisherName: rel.publisherName,
          notes: rel.notes.trim() ? rel.notes.trim() : null,
          iconCount: rel.iconCount,
          fontIconCount: rel.fontIconCount,
          svgOnlyCount: rel.svgOnlyCount,
        })),
        page: input.page,
        pageSize: input.pageSize,
        total,
        hasNextPage: start + slice.length < total,
      };
    },

    getRelease(rawArgs: unknown): McpGetReleaseOutput {
      const input = parseInputOrThrow(mcpGetReleaseInputSchema, rawArgs);
      const project = resolvePublishedProject(orm, input.library);
      const rel = resolveRelease(orm, project.id, input.version);

      const allReleases = orm
        .select({ id: releases.id, version: releases.version, seqNo: releases.seqNo })
        .from(releases)
        .where(eq(releases.projectId, project.id))
        .orderBy(desc(releases.seqNo))
        .all();
      const prevRelease = allReleases.find((item) => item.seqNo < rel.seqNo) ?? null;

      const icons = orm
        .select({
          slug: releaseIcons.slug,
          mode: releaseIcons.mode,
        })
        .from(releaseIcons)
        .where(eq(releaseIcons.releaseId, rel.id))
        .orderBy(asc(releaseIcons.slug))
        .all();

      const fontConfig = parseFontConfig(rel.fontConfigJson);
      const hasFontArtifacts = rel.fontIconCount > 0 && fontConfig.formats.length > 0;
      const firstFontIcon = icons.find((item) => item.mode === 'font') ?? null;
      const firstAnyIcon = icons[0] ?? null;

      const fontFiles = hasFontArtifacts
        ? fontConfig.formats.map((fmt) => `${fontConfig.fontDir}${fontConfig.fileName}.${fmt}`)
        : [];

      return {
        projectId: project.id,
        librarySlug: project.slug,
        libraryName: project.name,
        status: project.status,
        releaseId: rel.id,
        version: rel.version,
        seqNo: rel.seqNo,
        publishedAt: rel.publishedAt,
        publisherName: rel.publisherName,
        notes: rel.notes.trim() ? rel.notes.trim() : null,
        baseVersion: prevRelease?.version ?? null,
        baseReleaseId: prevRelease?.id ?? null,
        iconCount: rel.iconCount,
        fontIconCount: rel.fontIconCount,
        svgOnlyCount: rel.svgOnlyCount,
        fontConfig: hasFontArtifacts ? fontConfig : null,
        hasFontArtifacts,
        usageGuide: {
          cssFile: hasFontArtifacts ? `${fontConfig.fileName}.css` : null,
          fontFiles,
          svgDir: 'svg/',
          sampleHtml:
            hasFontArtifacts && firstFontIcon
              ? `<i class="${fontConfig.baseClass} ${fontConfig.prefix}${firstFontIcon.slug}"></i>`
              : null,
          sampleSvgPath: firstAnyIcon ? `svg/${firstAnyIcon.slug}.svg` : null,
        },
        changes: parseReleaseChanges(rel.changesJson),
        invalidReferences: parseInvalidReferences(rel.breakingChangesJson),
      };
    },

    searchIcons(rawArgs: unknown): McpSearchIconsOutput {
      const input = parseInputOrThrow(mcpSearchIconsInputSchema, rawArgs);
      const trimmedQ = input.q?.trim() ?? '';
      const lowerQ = trimmedQ.toLowerCase();
      const unicodeNeedle = trimmedQ ? parseUnicodeQuery(trimmedQ) : null;

      const targets: Array<{
        project: typeof projects.$inferSelect;
        release: typeof releases.$inferSelect;
      }> = [];

      if (input.library) {
        const project = resolvePublishedProject(orm, input.library);
        const rel = input.version
          ? resolveRelease(orm, project.id, input.version)
          : resolveRelease(orm, project.id, project.latestReleaseId!);
        targets.push({ project, release: rel });
      } else {
        const publishedProjects = orm
          .select()
          .from(projects)
          .where(isNotNull(projects.latestReleaseId))
          .orderBy(asc(projects.name))
          .all()
          .filter((p) => {
            if (p.releaseCount === 0 || !p.latestReleaseId) return false;
            if (input.status === 'active' && p.status !== 'active') return false;
            if (input.status === 'archived' && p.status !== 'archived') return false;
            return true;
          });

        const relIds = publishedProjects
          .map((p) => p.latestReleaseId)
          .filter((id): id is string => Boolean(id));
        const relMap = new Map<string, typeof releases.$inferSelect>();
        if (relIds.length > 0) {
          for (const rel of orm
            .select()
            .from(releases)
            .where(inArray(releases.id, relIds))
            .all()) {
            relMap.set(rel.id, rel);
          }
        }
        for (const project of publishedProjects) {
          const rel = project.latestReleaseId ? relMap.get(project.latestReleaseId) : undefined;
          if (rel) {
            targets.push({ project, release: rel });
          }
        }
      }

      const matched: McpSearchIconItem[] = [];
      if (targets.length > 0) {
        const releaseIds = targets.map((t) => t.release.id);
        const targetByReleaseId = new Map(targets.map((t) => [t.release.id, t]));
        const iconRows = orm
          .select()
          .from(releaseIcons)
          .where(inArray(releaseIcons.releaseId, releaseIds))
          .orderBy(asc(releaseIcons.slug))
          .all();

        for (const row of iconRows) {
          if (!iconMatchesQuery(row, lowerQ, unicodeNeedle)) {
            continue;
          }
          const target = targetByReleaseId.get(row.releaseId);
          if (!target) {
            continue;
          }
          matched.push({
            projectId: target.project.id,
            librarySlug: target.project.slug,
            libraryName: target.project.name,
            libraryStatus: target.project.status,
            releaseId: target.release.id,
            version: target.release.version,
            iconId: row.id,
            slug: row.slug,
            displayName: row.displayName || row.slug,
            mode: row.mode,
            unicode: row.unicode !== null ? formatUnicodeLabel(row.unicode) : null,
            formats: row.mode === 'font' ? ['font', 'svg'] : ['svg'],
          });
        }
      }

      const total = matched.length;
      const start = (input.page - 1) * input.pageSize;
      const pageItems = matched.slice(start, start + input.pageSize);
      return {
        icons: pageItems,
        page: input.page,
        pageSize: input.pageSize,
        total,
        hasNextPage: start + pageItems.length < total,
      };
    },

    getIcons(rawArgs: unknown): McpGetIconsOutput {
      const input = parseInputOrThrow(mcpGetIconsInputSchema, rawArgs);
      const project = resolvePublishedProject(orm, input.library);
      const rel = resolveRelease(orm, project.id, input.version);
      const fontConfig = parseFontConfig(rel.fontConfigJson);

      const allIcons = orm
        .select()
        .from(releaseIcons)
        .where(eq(releaseIcons.releaseId, rel.id))
        .all();

      const bySlug = new Map(allIcons.map((row) => [row.slug, row]));
      const byId = new Map(allIcons.map((row) => [row.id, row]));

      const results: McpIconDetailResult[] = [];
      const missing: string[] = [];

      for (const requested of input.icons) {
        const row = bySlug.get(requested) ?? byId.get(requested);
        if (!row) {
          missing.push(requested);
          results.push({
            requested,
            found: false,
            error: `版本 ${rel.version} 中不存在图标「${requested}」`,
          });
          continue;
        }

        const baseSvg =
          input.variant === 'original'
            ? row.originalSvg
            : row.mode === 'font' && row.monochromeSvg
              ? row.monochromeSvg
              : row.originalSvg;

        let svg = baseSvg;
        if (input.variant === 'adjusted') {
          try {
            svg = applyTransformToSvg(baseSvg, parseTransform(row.transformJson));
          } catch {
            svg = baseSvg;
          }
        }

        const sourceMeta = parseSourceMeta(row.sourceMetaJson);
        const rawLicense = (sourceMeta.license ?? '').trim();
        const licenseKnown = rawLicense.length > 0 && rawLicense.toLowerCase() !== 'unknown';
        const isFont = row.mode === 'font';
        const className = isFont ? `${fontConfig.prefix}${row.slug}` : null;
        const htmlSnippet = isFont
          ? `<i class="${fontConfig.baseClass} ${fontConfig.prefix}${row.slug}"></i>`
          : null;

        results.push({
          requested,
          found: true,
          icon: {
            iconId: row.id,
            slug: row.slug,
            displayName: row.displayName || row.slug,
            mode: row.mode,
            svg,
            svgPath: `svg/${row.slug}.svg`,
            className,
            htmlSnippet,
            unicode: isFont && row.unicode !== null ? formatUnicodeLabel(row.unicode) : null,
            source: {
              kind: sourceMeta.kind,
              sourceName: sourceMeta.sourceName || '未知来源',
              collectionName: sourceMeta.collectionName ?? null,
              originalId: sourceMeta.originalId ?? null,
              author: sourceMeta.author ?? null,
              license: licenseKnown ? rawLicense : 'unknown',
              licenseKnown,
              licenseUrl: sourceMeta.licenseUrl ?? null,
            },
          },
        });
      }

      return {
        projectId: project.id,
        librarySlug: project.slug,
        libraryName: project.name,
        libraryStatus: project.status,
        releaseId: rel.id,
        version: rel.version,
        variant: input.variant,
        results,
        missing,
      };
    },

    downloadRelease(rawArgs: unknown, origin?: string | null): McpDownloadReleaseOutput {
      const input = parseInputOrThrow(mcpDownloadReleaseInputSchema, rawArgs);
      const project = resolvePublishedProject(orm, input.library);
      const rel = resolveRelease(orm, project.id, input.version);

      const fullPath = path.resolve(paths.storageDir, rel.zipRelPath);
      const safeRoot = path.resolve(paths.storageDir) + path.sep;
      if (!fullPath.startsWith(safeRoot) || !fs.existsSync(fullPath)) {
        throw new AppError(
          404,
          ERROR_CODES.MCP_RELEASE_FILE_MISSING,
          `版本 ${rel.version} 的冻结资源包文件缺失，不会返回其他版本`,
        );
      }

      const data = fs.readFileSync(fullPath);
      const actualSha256 = createHash('sha256').update(data).digest('hex');
      if (rel.zipSha256 && actualSha256 !== rel.zipSha256) {
        throw new AppError(
          500,
          ERROR_CODES.MCP_RELEASE_FILE_MISSING,
          `版本 ${rel.version} 资源包校验值异常，请管理员核查存储文件`,
        );
      }

      const filename = `${project.slug}-${rel.version}.zip`;
      const downloadPath = `/api/projects/${project.id}/releases/${rel.id}/download`;
      const resolvedOrigin = (publicOrigin || origin || '').replace(/\/+$/, '');
      const downloadUrl = resolvedOrigin ? `${resolvedOrigin}${downloadPath}` : null;

      const output: McpDownloadReleaseOutput = {
        projectId: project.id,
        librarySlug: project.slug,
        libraryName: project.name,
        releaseId: rel.id,
        version: rel.version,
        filename,
        size: data.length,
        sha256: actualSha256,
        downloadPath,
        downloadUrl,
        requiresAuth: true,
        savedToDisk: false,
      };

      if (input.includeBase64 && data.length <= 10 * 1024 * 1024) {
        output.contentBase64 = data.toString('base64');
      }

      return output;
    },
  };
}
