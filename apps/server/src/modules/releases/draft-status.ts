import {
  DEFAULT_TRANSFORM,
  computeReleaseDiff,
  type DraftIconSnapshot,
  type IconSourceMeta,
  type IconTransform,
  type ProjectSnapshotInput,
  type ReleaseIconSnapshot,
} from '@rinova/shared';
import { asc, eq } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import {
  projectGroups,
  projectIcons,
  releaseIcons,
  releases,
} from '../../db/schema.js';
import type { ProjectRow } from '../projects/service.js';
import { listProjectDraftDeletions } from './deletion-tracking.js';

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

export function isProjectDraftChanged(orm: OrmDatabase, project: ProjectRow): boolean {
  if (!project.latestReleaseId) {
    return false;
  }
  const latest = orm
    .select()
    .from(releases)
    .where(eq(releases.id, project.latestReleaseId))
    .get();
  if (!latest) {
    return false;
  }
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
  const draftIcons: DraftIconSnapshot[] = draftRows.map((row) => ({
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    keywords: parseKeywords(row.keywordsJson),
    groupId: row.groupId ?? null,
    groupName: row.groupId ? groupNames.get(row.groupId) ?? null : null,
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
  }));
  const baseIcons: ReleaseIconSnapshot[] = orm
    .select()
    .from(releaseIcons)
    .where(eq(releaseIcons.releaseId, latest.id))
    .orderBy(asc(releaseIcons.slug))
    .all()
    .map((row) => ({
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
    }));
  const parseConfig = (json: string) => {
    try {
      const parsed = JSON.parse(json) as Record<string, unknown>;
      return {
        fontName: typeof parsed.fontName === 'string' ? parsed.fontName : 'iconfont',
        baseClass: typeof parsed.baseClass === 'string' ? parsed.baseClass : 'iconfont',
        prefix: typeof parsed.prefix === 'string' ? parsed.prefix : 'icon-',
        fontDir: typeof parsed.fontDir === 'string' ? parsed.fontDir : 'fonts/',
        fileName: typeof parsed.fileName === 'string' ? parsed.fileName : 'iconfont',
        formats: Array.isArray(parsed.formats)
          ? (parsed.formats as ('woff2' | 'woff' | 'ttf')[])
          : (['woff2', 'woff', 'ttf'] as ('woff2' | 'woff' | 'ttf')[]),
      };
    } catch {
      return {
        fontName: 'iconfont',
        baseClass: 'iconfont',
        prefix: 'icon-',
        fontDir: 'fonts/',
        fileName: 'iconfont',
        formats: ['woff2', 'woff', 'ttf'] as ('woff2' | 'woff' | 'ttf')[],
      };
    }
  };
  const input: ProjectSnapshotInput = {
    baseReleaseId: latest.id,
    baseIcons,
    draftIcons,
    baseFontConfig: parseConfig(latest.fontConfigJson),
    draftFontConfig: parseConfig(project.fontConfigJson),
    draftDeletions: listProjectDraftDeletions(orm, project.id),
    draftFontConfigUpdatedByName: project.fontConfigUpdatedByName ?? null,
    draftFontConfigUpdatedAt: project.fontConfigUpdatedAt ?? null,
  };
  return computeReleaseDiff(input).hasChanges;
}
