import { createUlid } from '@rinova/shared';
import {
  iconSourceKindSchema,
  type IconLibrarySourceKind,
  type IconSourceItem,
} from './types.js';
import { asc, eq } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { iconSources } from '../../db/schema.js';
import { AppError } from '../../errors.js';
import { SOURCE_ERROR_CODES } from './adapter.js';
import { normalizeIconifyCollection, type IconifyCollectionMetadataInput } from './iconify-metadata.js';
import {
  mapSourceRow,
  parseSourceConfig,
  serializeSourceConfig,
  type IconSourceRow,
} from './mapping.js';

export interface CreateSourceInput {
  id?: string;
  kind: IconLibrarySourceKind;
  code: string;
  name: string;
  author: string;
  license: string;
  licenseUrl?: string | null;
  homepageUrl?: string | null;
  enabled?: boolean;
  isDefaultScope?: boolean;
  config?: Record<string, unknown>;
  localSynced?: boolean;
  activeSnapshotVer?: number;
  iconCount?: number;
  now?: number;
}

export interface UpsertIconifySourceInput {
  prefix: string;
  metadata: IconifyCollectionMetadataInput;
  enabled?: boolean;
  isDefaultScope?: boolean;
  homepageUrl?: string | null;
  config?: Record<string, unknown>;
  now?: number;
}

export interface UpdateSourceRecordInput {
  name?: string;
  enabled?: boolean;
  isDefaultScope?: boolean;
  author?: string;
  license?: string;
  licenseUrl?: string | null;
  homepageUrl?: string | null;
  config?: Record<string, unknown>;
  now?: number;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

function requireNonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new AppError(
      400,
      SOURCE_ERROR_CODES.SOURCE_INVALID_METADATA,
      `图标源字段 ${field} 不能为空`,
      { missingFields: [field] },
    );
  }
  return trimmed;
}

export function getSourceRowById(orm: OrmDatabase, id: string): IconSourceRow | undefined {
  return orm.select().from(iconSources).where(eq(iconSources.id, id)).get();
}

export function getSourceRowByCode(orm: OrmDatabase, code: string): IconSourceRow | undefined {
  return orm.select().from(iconSources).where(eq(iconSources.code, code)).get();
}

export function getSourceById(orm: OrmDatabase, id: string): IconSourceItem | null {
  const row = getSourceRowById(orm, id);
  return row ? mapSourceRow(row) : null;
}

export function getSourceByCode(orm: OrmDatabase, code: string): IconSourceItem | null {
  const row = getSourceRowByCode(orm, code);
  return row ? mapSourceRow(row) : null;
}

export function listSources(orm: OrmDatabase): IconSourceItem[] {
  return orm
    .select()
    .from(iconSources)
    .orderBy(asc(iconSources.code), asc(iconSources.id))
    .all()
    .map(mapSourceRow);
}

export function listEnabledSources(orm: OrmDatabase): IconSourceItem[] {
  return orm
    .select()
    .from(iconSources)
    .where(eq(iconSources.enabled, true))
    .orderBy(asc(iconSources.code), asc(iconSources.id))
    .all()
    .map(mapSourceRow);
}

export function createSourceRecord(orm: OrmDatabase, input: CreateSourceInput): IconSourceItem {
  const kind = iconSourceKindSchema.safeParse(input.kind);
  if (!kind.success) {
    throw new AppError(400, SOURCE_ERROR_CODES.SOURCE_INVALID_CONFIG, '不支持的图标源类型', {
      kind: input.kind,
    });
  }
  const normalizedKind = kind.data;
  const now = input.now ?? Date.now();
  const code = requireNonEmpty(input.code, 'code');
  const name = requireNonEmpty(input.name, 'name');
  const author = requireNonEmpty(input.author, 'author');
  const license = requireNonEmpty(input.license, 'license');
  const values: typeof iconSources.$inferInsert = {
    id: input.id ?? createUlid(now),
    kind: normalizedKind,
    code,
    name,
    author,
    license,
    licenseUrl: input.licenseUrl ?? null,
    homepageUrl: input.homepageUrl ?? null,
    enabled: input.enabled ?? false,
    isDefaultScope: input.isDefaultScope ?? false,
    configJson: serializeSourceConfig(input.config ?? {}),
    localSynced: input.localSynced ?? false,
    activeSnapshotVer: input.activeSnapshotVer ?? 0,
    iconCount: input.iconCount ?? 0,
    syncScheduleEnabled: false,
    syncCronExpr: null,
    nextSyncAt: null,
    lastSyncStatus: 'idle',
    lastSyncAt: null,
    lastSyncError: null,
    createdAt: now,
    updatedAt: now,
  };
  try {
    orm.insert(iconSources).values(values).run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(409, SOURCE_ERROR_CODES.SOURCE_CODE_TAKEN, `图标源编码 ${code} 已存在`);
    }
    throw error;
  }
  const row = getSourceRowById(orm, values.id);
  if (!row) {
    throw new AppError(500, SOURCE_ERROR_CODES.SOURCE_NOT_FOUND, '图标源创建失败');
  }
  return mapSourceRow(row);
}

export function upsertIconifySource(
  orm: OrmDatabase,
  input: UpsertIconifySourceInput,
): IconSourceItem {
  const collection = normalizeIconifyCollection(input.prefix, input.metadata);
  const now = input.now ?? Date.now();
  const code = `iconify:${collection.prefix}`;
  const config: Record<string, unknown> = {
    prefix: collection.prefix,
    collectionName: collection.name,
    iconifyName: collection.name,
    authorUrl: collection.authorUrl,
    licenseTitle: collection.licenseTitle,
    licenseSpdx: collection.licenseSpdx,
    category: collection.category,
    tags: collection.tags,
    samples: collection.samples,
    height: collection.height,
    palette: collection.palette,
    ...(input.config ?? {}),
  };
  const license = collection.licenseSpdx ?? collection.licenseTitle;
  const licenseUrl = collection.licenseUrl;
  const homepageUrl = input.homepageUrl ?? collection.authorUrl;
  const existing = getSourceRowByCode(orm, code);
  if (existing) {
    const mergedConfig = {
      ...parseSourceConfig(existing.configJson),
      ...config,
    };
    orm
      .update(iconSources)
      .set({
        name: collection.name,
        author: collection.authorName,
        license,
        licenseUrl,
        homepageUrl,
        enabled: input.enabled ?? existing.enabled,
        isDefaultScope: input.isDefaultScope ?? existing.isDefaultScope,
        configJson: serializeSourceConfig(mergedConfig),
        updatedAt: now,
      })
      .where(eq(iconSources.id, existing.id))
      .run();
    const row = getSourceRowById(orm, existing.id);
    return mapSourceRow(row as IconSourceRow);
  }
  return createSourceRecord(orm, {
    kind: 'iconify',
    code,
    name: collection.name,
    author: collection.authorName,
    license,
    licenseUrl,
    homepageUrl,
    enabled: input.enabled ?? false,
    isDefaultScope: input.isDefaultScope ?? false,
    config,
    now,
  });
}

export function updateSourceRecord(
  orm: OrmDatabase,
  id: string,
  input: UpdateSourceRecordInput,
): IconSourceItem {
  const existing = getSourceRowById(orm, id);
  if (!existing) {
    throw new AppError(404, SOURCE_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在');
  }
  const now = input.now ?? Date.now();
  const patch: Partial<typeof iconSources.$inferInsert> = {
    updatedAt: now,
  };
  if (input.name !== undefined) {
    patch.name = requireNonEmpty(input.name, 'name');
  }
  if (input.enabled !== undefined) {
    patch.enabled = input.enabled;
  }
  if (input.isDefaultScope !== undefined) {
    patch.isDefaultScope = input.isDefaultScope;
  }
  if (input.author !== undefined) {
    patch.author = requireNonEmpty(input.author, 'author');
  }
  if (input.license !== undefined) {
    patch.license = requireNonEmpty(input.license, 'license');
  }
  if (input.licenseUrl !== undefined) {
    patch.licenseUrl = input.licenseUrl;
  }
  if (input.homepageUrl !== undefined) {
    patch.homepageUrl = input.homepageUrl;
  }
  if (input.config !== undefined) {
    patch.configJson = serializeSourceConfig(input.config);
  }
  orm.update(iconSources).set(patch).where(eq(iconSources.id, id)).run();
  const row = getSourceRowById(orm, id);
  return mapSourceRow(row as IconSourceRow);
}

export function deleteSourceById(orm: OrmDatabase, id: string): void {
  orm.delete(iconSources).where(eq(iconSources.id, id)).run();
}
