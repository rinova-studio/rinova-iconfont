import { createUlid, type IconMode, type ProjectDraftDeletionRecord } from '@rinova/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { projectDraftDeletions } from '../../db/schema.js';

export type ProjectDraftDeletionRow = typeof projectDraftDeletions.$inferSelect;

export interface DraftDeletionReleaseIcon {
  releaseIconId: string;
  slug: string;
  displayName: string;
  unicode: number | null;
  mode: IconMode;
  lastSvg: string;
}

export interface RecordDraftDeletionInput {
  projectId: string;
  releaseIcon: DraftDeletionReleaseIcon;
  deletedBy: string | null;
  deletedByName: string;
  deletedAt?: number;
}

export interface RecordDraftDeletionsInput {
  projectId: string;
  icons: DraftDeletionReleaseIcon[];
  deletedBy: string | null;
  deletedByName: string;
  deletedAt?: number;
}

export function toProjectDraftDeletionRecord(
  row: ProjectDraftDeletionRow,
): ProjectDraftDeletionRecord {
  return {
    id: row.id,
    releaseIconId: row.releaseIconId,
    slug: row.slug,
    displayName: row.displayName,
    unicode: row.unicode ?? null,
    mode: row.mode,
    lastSvg: row.lastSvg,
    deletedBy: row.deletedBy ?? null,
    deletedByName: row.deletedByName,
    deletedAt: row.deletedAt,
  };
}

export function recordDraftDeletion(
  orm: OrmDatabase,
  input: RecordDraftDeletionInput,
): ProjectDraftDeletionRecord {
  const [record] = recordDraftDeletions(orm, {
    projectId: input.projectId,
    icons: [input.releaseIcon],
    deletedBy: input.deletedBy,
    deletedByName: input.deletedByName,
    deletedAt: input.deletedAt,
  });
  return record!;
}

export function recordDraftDeletions(
  orm: OrmDatabase,
  input: RecordDraftDeletionsInput,
): ProjectDraftDeletionRecord[] {
  if (input.icons.length === 0) {
    return [];
  }
  const deletedAt = input.deletedAt ?? Date.now();
  const deduped = new Map<string, DraftDeletionReleaseIcon>();
  for (const icon of input.icons) {
    deduped.set(icon.releaseIconId, icon);
  }
  const icons = Array.from(deduped.values());
  const releaseIconIds = icons.map((icon) => icon.releaseIconId);

  orm
    .delete(projectDraftDeletions)
    .where(
      and(
        eq(projectDraftDeletions.projectId, input.projectId),
        inArray(projectDraftDeletions.releaseIconId, releaseIconIds),
      ),
    )
    .run();

  const records: ProjectDraftDeletionRecord[] = [];
  for (const icon of icons) {
    const row: ProjectDraftDeletionRow = {
      id: createUlid(deletedAt),
      projectId: input.projectId,
      releaseIconId: icon.releaseIconId,
      slug: icon.slug,
      displayName: icon.displayName,
      unicode: icon.unicode,
      mode: icon.mode,
      lastSvg: icon.lastSvg,
      deletedBy: input.deletedBy,
      deletedByName: input.deletedByName,
      deletedAt,
    };
    orm.insert(projectDraftDeletions).values(row).run();
    records.push(toProjectDraftDeletionRecord(row));
  }
  return records;
}

export function listProjectDraftDeletions(
  orm: OrmDatabase,
  projectId: string,
): ProjectDraftDeletionRecord[] {
  const rows = orm
    .select()
    .from(projectDraftDeletions)
    .where(eq(projectDraftDeletions.projectId, projectId))
    .orderBy(desc(projectDraftDeletions.deletedAt), asc(projectDraftDeletions.slug))
    .all();
  return rows.map(toProjectDraftDeletionRecord);
}

export function clearProjectDraftDeletions(orm: OrmDatabase, projectId: string): number {
  const result = orm
    .delete(projectDraftDeletions)
    .where(eq(projectDraftDeletions.projectId, projectId))
    .run();
  return result.changes;
}
