import { createUlid, type IconMode, type SlugHistoryInfo } from '@rinova/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { projectSlugHistory } from '../../db/schema.js';

export type SlugHistoryRow = typeof projectSlugHistory.$inferSelect;

export interface RecordSlugHistoryInput {
  projectId: string;
  slug: string;
  lastUnicode: number | null;
  lastMode: IconMode;
  lastSvg: string;
  fate: 'deleted' | 'renamed';
  renamedToSlug: string | null;
  recordedByName: string;
  recordedAt?: number;
}

export function toSlugHistoryInfo(row: SlugHistoryRow): SlugHistoryInfo {
  return {
    slug: row.slug,
    lastUnicode: row.lastUnicode ?? null,
    lastMode: row.lastMode,
    lastSvg: row.lastSvg,
    fate: row.fate,
    renamedToSlug: row.renamedToSlug ?? null,
    recordedByName: row.recordedByName,
    recordedAt: row.recordedAt,
  };
}

export function recordSlugHistory(
  orm: OrmDatabase,
  input: RecordSlugHistoryInput,
): SlugHistoryInfo {
  const recordedAt = input.recordedAt ?? Date.now();
  const row: SlugHistoryRow = {
    id: createUlid(recordedAt),
    projectId: input.projectId,
    slug: input.slug,
    lastUnicode: input.lastUnicode,
    lastMode: input.lastMode,
    lastSvg: input.lastSvg,
    fate: input.fate,
    renamedToSlug: input.renamedToSlug,
    recordedByName: input.recordedByName,
    recordedAt,
  };
  orm.insert(projectSlugHistory).values(row).run();
  return toSlugHistoryInfo(row);
}

export function findLatestSlugHistory(
  orm: OrmDatabase,
  projectId: string,
  slug: string,
): SlugHistoryInfo | null {
  const row = orm
    .select()
    .from(projectSlugHistory)
    .where(
      and(eq(projectSlugHistory.projectId, projectId), eq(projectSlugHistory.slug, slug)),
    )
    .orderBy(desc(projectSlugHistory.recordedAt), desc(projectSlugHistory.id))
    .limit(1)
    .get();
  return row ? toSlugHistoryInfo(row) : null;
}
