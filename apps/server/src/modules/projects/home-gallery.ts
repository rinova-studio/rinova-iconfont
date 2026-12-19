import {
  parseUnicodeQuery,
  type HomeGalleryIconPreview,
  type HomeGalleryProjectItem,
  type HomeGalleryQuery,
  type HomeGalleryResponse,
} from '@rinova/shared';
import { asc, desc, inArray, isNotNull } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { projects, releaseIcons, releases } from '../../db/schema.js';
import { parseFontConfig } from './service.js';

export interface HomeGalleryService {
  queryGallery(query: HomeGalleryQuery): HomeGalleryResponse;
}

export interface HomeGalleryServiceDeps {
  orm: OrmDatabase;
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

function iconMatchesQuery(
  icon: {
    slug: string;
    displayName: string;
    keywordsJson: string;
    unicode: number | null;
  },
  lowerQ: string,
  unicodeNeedles: number[] | null,
): boolean {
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
  const keywords = parseKeywords(icon.keywordsJson);
  return keywords.some((kw) => kw.toLowerCase().includes(lowerQ));
}

export function createHomeGalleryService(deps: HomeGalleryServiceDeps): HomeGalleryService {
  const { orm } = deps;

  return {
    queryGallery(query: HomeGalleryQuery): HomeGalleryResponse {
      const publishedProjects = orm
        .select()
        .from(projects)
        .where(isNotNull(projects.latestReleaseId))
        .orderBy(desc(projects.updatedAt))
        .all()
        .filter((project) => project.releaseCount > 0 && Boolean(project.latestReleaseId));

      const releaseIds = publishedProjects
        .map((p) => p.latestReleaseId)
        .filter((id): id is string => Boolean(id));

      const releaseById = new Map<string, typeof releases.$inferSelect>();
      const iconsByReleaseId = new Map<string, Array<typeof releaseIcons.$inferSelect>>();

      if (releaseIds.length > 0) {
        const relRows = orm
          .select()
          .from(releases)
          .where(inArray(releases.id, releaseIds))
          .all();
        for (const rel of relRows) {
          releaseById.set(rel.id, rel);
        }

        const iconRows = orm
          .select()
          .from(releaseIcons)
          .where(inArray(releaseIcons.releaseId, releaseIds))
          .orderBy(asc(releaseIcons.slug))
          .all();
        for (const row of iconRows) {
          const list = iconsByReleaseId.get(row.releaseId) ?? [];
          list.push(row);
          iconsByReleaseId.set(row.releaseId, list);
        }
      }

      let activeProjectCount = 0;
      let archivedProjectCount = 0;
      let totalPublishedIcons = 0;

      const validPublished: Array<{
        project: typeof projects.$inferSelect;
        release: typeof releases.$inferSelect;
        icons: Array<typeof releaseIcons.$inferSelect>;
      }> = [];

      for (const project of publishedProjects) {
        const rel = project.latestReleaseId ? releaseById.get(project.latestReleaseId) : undefined;
        if (!rel) {
          continue;
        }
        if (project.status === 'archived') {
          archivedProjectCount += 1;
        } else {
          activeProjectCount += 1;
        }
        totalPublishedIcons += rel.iconCount;
        validPublished.push({
          project,
          release: rel,
          icons: iconsByReleaseId.get(rel.id) ?? [],
        });
      }

      const trimmedQ = query.q?.trim() ?? '';
      const lowerQ = trimmedQ.toLowerCase();
      const unicodeNeedle = trimmedQ ? parseUnicodeQuery(trimmedQ) : null;
      const statusFilter = query.status ?? 'all';

      const items: HomeGalleryProjectItem[] = [];

      for (const entry of validPublished) {
        const { project, release, icons } = entry;
        if (statusFilter === 'active' && project.status !== 'active') {
          continue;
        }
        if (statusFilter === 'archived' && project.status !== 'archived') {
          continue;
        }

        const matchedByProject =
          !lowerQ ||
          project.name.toLowerCase().includes(lowerQ) ||
          project.slug.toLowerCase().includes(lowerQ) ||
          project.description.toLowerCase().includes(lowerQ);

        const matchedRows = lowerQ
          ? icons.filter((icon) => iconMatchesQuery(icon, lowerQ, unicodeNeedle))
          : [];

        if (lowerQ && !matchedByProject && matchedRows.length === 0) {
          continue;
        }

        const toPreview = (
          row: typeof releaseIcons.$inferSelect,
          matched: boolean,
        ): HomeGalleryIconPreview => {
          const useMono = Boolean(row.monochromeSvg) && row.mode === 'font';
          return {
            id: row.id,
            slug: row.slug,
            displayName: row.displayName || row.slug,
            svg: useMono ? row.monochromeSvg! : row.originalSvg,
            preserveColor: row.isMulticolor && !useMono,
            mode: row.mode,
            unicode: row.unicode ?? null,
            matched,
          };
        };

        const matchedIcons = matchedRows.slice(0, 12).map((row) => toPreview(row, true));
        const matchedIdSet = new Set(matchedRows.map((row) => row.id));

        const previewRows: Array<typeof releaseIcons.$inferSelect> = [];
        for (const row of matchedRows) {
          if (previewRows.length >= 7) {
            break;
          }
          previewRows.push(row);
        }
        for (const row of icons) {
          if (previewRows.length >= 7) {
            break;
          }
          if (!matchedIdSet.has(row.id)) {
            previewRows.push(row);
          }
        }

        const fontCfg = parseFontConfig(release.fontConfigJson);

        items.push({
          id: project.id,
          name: project.name,
          slug: project.slug,
          description: project.description,
          status: project.status,
          latestReleaseId: release.id,
          latestReleaseVersion: release.version,
          latestReleasePublishedAt: release.publishedAt,
          releaseCount: project.releaseCount,
          iconCount: release.iconCount,
          fontIconCount: release.fontIconCount,
          svgOnlyCount: release.svgOnlyCount,
          prefix: fontCfg.prefix,
          baseClass: fontCfg.baseClass,
          previewIcons: previewRows.map((row) => toPreview(row, matchedIdSet.has(row.id))),
          matchedIcons,
          matchedByProject: Boolean(lowerQ) && matchedByProject,
        });
      }

      return {
        projects: items,
        stats: {
          publishedProjectCount: validPublished.length,
          activeProjectCount,
          archivedProjectCount,
          totalPublishedIcons,
        },
      };
    },
  };
}
