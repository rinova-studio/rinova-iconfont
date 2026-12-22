import type {
  IconLibrarySourceKind,
  IconSourceItem,
  SourceFetchIconsResponse,
  SourceIconItem,
} from './types.js';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { iconSources } from '../../db/schema.js';
import {
  SourceAdapterError,
  SOURCE_ERROR_CODES,
  type AdapterFetchIconsRequest,
  type AdapterSearchRequest,
  type AdapterSearchResult,
  type IconSourceAdapter,
} from './adapter.js';
import {
  mapSourceIconRow,
  mapSourceRow,
  type SourceIconRow,
} from './mapping.js';
import { getSourceById } from './repository.js';

export interface LocalFtsAdapterDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

interface DbSourceIconRow {
  id: string;
  sourceId: string;
  snapshotVer: number;
  iconKey: string;
  displayName: string;
  tagsText: string;
  category: string | null;
  svgBody: string;
  width: number;
  height: number;
  viewBox: string;
  licenseOverride: string | null;
}

const SOURCE_ICON_COLUMNS = `
  si.id AS id,
  si.source_id AS sourceId,
  si.snapshot_ver AS snapshotVer,
  si.icon_key AS iconKey,
  si.display_name AS displayName,
  si.tags_text AS tagsText,
  si.category AS category,
  si.svg_body AS svgBody,
  si.width AS width,
  si.height AS height,
  si.view_box AS viewBox,
  si.license_override AS licenseOverride
`;

const MAX_QUERY_TERMS = 10;
const MAX_LIMIT = 100;

function splitTerms(query: string): string[] {
  return query
    .trim()
    .split(/\s+/u)
    .filter((term) => term.length > 0)
    .slice(0, MAX_QUERY_TERMS);
}

export function buildFtsQuery(query: string): string | null {
  const tokens: string[] = [];
  for (const term of splitTerms(query)) {
    const matches = term.match(/[\p{L}\p{N}]+/gu);
    if (!matches) {
      continue;
    }
    for (const match of matches) {
      if (!tokens.includes(match)) {
        tokens.push(match);
      }
    }
  }
  if (tokens.length === 0) {
    return null;
  }
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"*`).join(' AND ');
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function buildLikeCondition(terms: string[], params: string[]): string {
  if (terms.length === 0) {
    return '0';
  }
  return terms
    .map((term) => {
      const pattern = `%${escapeLike(term)}%`;
      params.push(pattern, pattern, pattern, pattern);
      return "(si.icon_key LIKE ? ESCAPE '\\' OR si.display_name LIKE ? ESCAPE '\\' OR si.tags_text LIKE ? ESCAPE '\\' OR COALESCE(si.category, '') LIKE ? ESCAPE '\\')";
    })
    .join(' AND ');
}

interface SearchSqlParts {
  cte: string;
  join: string;
  matchCondition: string;
  orderBy: string;
}

function buildSearchSqlParts(ftsQuery: string | null, likeCondition: string): SearchSqlParts {
  const cte = ftsQuery
    ? 'WITH fts_matches AS (SELECT rowid AS rid, bm25(source_icons_fts) AS rank FROM source_icons_fts WHERE source_icons_fts MATCH ?) '
    : '';
  const join = ftsQuery ? 'LEFT JOIN fts_matches f ON f.rid = si.rowid ' : '';
  const matchCondition = ftsQuery
    ? `(f.rid IS NOT NULL OR (${likeCondition}))`
    : `(${likeCondition})`;
  const orderBy = ftsQuery
    ? '(f.rid IS NOT NULL) DESC, COALESCE(f.rank, 0) ASC, si.icon_key ASC, si.rowid ASC'
    : 'si.icon_key ASC, si.rowid ASC';
  return { cte, join, matchCondition, orderBy };
}

export function isLocalFtsEligible(source: IconSourceItem): boolean {
  return (
    source.enabled &&
    source.localSynced &&
    source.activeSnapshotVer > 0 &&
    source.kind !== 'custom_url'
  );
}

export function listLocalFtsSources(orm: OrmDatabase): IconSourceItem[] {
  return orm
    .select()
    .from(iconSources)
    .where(
      and(
        eq(iconSources.enabled, true),
        eq(iconSources.localSynced, true),
        gt(iconSources.activeSnapshotVer, 0),
        inArray(iconSources.kind, ['iconify', 'local_json', 'local_zip']),
      ),
    )
    .orderBy(asc(iconSources.code), asc(iconSources.id))
    .all()
    .map(mapSourceRow);
}

export class LocalFtsAdapter implements IconSourceAdapter {
  readonly sourceId: string;
  readonly kind: IconLibrarySourceKind;
  private readonly sqlite: SqliteDatabase;
  private readonly source: IconSourceItem;

  constructor(deps: LocalFtsAdapterDeps, source: IconSourceItem) {
    this.sqlite = deps.sqlite;
    this.source = source;
    this.sourceId = source.id;
    this.kind = source.kind;
  }

  private assertReadable(): void {
    if (this.source.kind === 'custom_url') {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_NOT_SUPPORTED,
        `图标源 ${this.source.name} 不支持本地检索`,
        { sourceId: this.source.id },
      );
    }
    if (!this.source.enabled) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_DISABLED,
        `图标源 ${this.source.name} 已停用`,
        { sourceId: this.source.id },
      );
    }
    if (!this.source.localSynced || this.source.activeSnapshotVer <= 0) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_NOT_SYNCED,
        `图标源 ${this.source.name} 尚未同步到本地`,
        { sourceId: this.source.id },
      );
    }
  }

  private mapRow(row: DbSourceIconRow): SourceIconItem {
    return mapSourceIconRow(row as SourceIconRow, this.source);
  }

  async search(request: AdapterSearchRequest): Promise<AdapterSearchResult> {
    this.assertReadable();
    const terms = splitTerms(request.query);
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.trunc(request.limit) || 24));
    const start = Math.max(0, Math.trunc(request.start) || 0);
    if (!request.query.trim()) {
      const rows = this.sqlite.prepare(`
        SELECT ${SOURCE_ICON_COLUMNS} FROM source_icons si
        WHERE si.source_id = ? AND si.snapshot_ver = ?
        ORDER BY si.icon_key LIMIT ? OFFSET ?
      `).all(this.source.id, this.source.activeSnapshotVer, limit, start) as DbSourceIconRow[];
      const { total } = this.sqlite.prepare(
        'SELECT count(*) AS total FROM source_icons WHERE source_id = ? AND snapshot_ver = ?',
      ).get(this.source.id, this.source.activeSnapshotVer) as { total: number };
      return { results: rows.map(row => this.mapRow(row)), total, hasMore: start + limit < total };
    }
    if (terms.length === 0) {
      return { results: [], total: 0, hasMore: false };
    }

    const ftsQuery = buildFtsQuery(request.query);
    const likeParams: string[] = [];
    const likeCondition = buildLikeCondition(terms, likeParams);
    const { cte, join, matchCondition, orderBy } = buildSearchSqlParts(ftsQuery, likeCondition);
    const cteParams = ftsQuery ? [ftsQuery] : [];

    const snapshotVer = this.source.activeSnapshotVer;
    const countSql = `
      ${cte}
      SELECT COUNT(*) AS total
      FROM source_icons si
      ${join}
      WHERE si.source_id = ? AND si.snapshot_ver = ? AND ${matchCondition}
    `;
    const countRow = this.sqlite
      .prepare(countSql)
      .get(...cteParams, this.source.id, snapshotVer, ...likeParams) as
      | { total: number }
      | undefined;
    const total = Number(countRow?.total ?? 0);
    if (total === 0 || start >= total) {
      return { results: [], total, hasMore: false };
    }

    const rowsSql = `
      ${cte}
      SELECT ${SOURCE_ICON_COLUMNS}
      FROM source_icons si
      ${join}
      WHERE si.source_id = ? AND si.snapshot_ver = ? AND ${matchCondition}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `;
    const rows = this.sqlite
      .prepare(rowsSql)
      .all(...cteParams, this.source.id, snapshotVer, ...likeParams, limit, start) as DbSourceIconRow[];
    const results = rows.map((row) => this.mapRow(row));
    return {
      results,
      total,
      hasMore: start + results.length < total,
    };
  }

  async fetchIcons(request: AdapterFetchIconsRequest): Promise<SourceFetchIconsResponse> {
    this.assertReadable();
    const keys: string[] = [];
    for (const rawKey of request.iconKeys) {
      const key = rawKey.trim();
      if (key.length > 0 && !keys.includes(key)) {
        keys.push(key);
      }
    }
    if (keys.length === 0) {
      return { icons: [], failures: [] };
    }

    const placeholders = keys.map(() => '?').join(', ');
    const rowsSql = `
      SELECT ${SOURCE_ICON_COLUMNS}
      FROM source_icons si
      WHERE si.source_id = ? AND si.snapshot_ver = ? AND si.icon_key IN (${placeholders})
    `;
    const rows = this.sqlite
      .prepare(rowsSql)
      .all(this.source.id, this.source.activeSnapshotVer, ...keys) as DbSourceIconRow[];
    const byKey = new Map<string, DbSourceIconRow>();
    for (const row of rows) {
      byKey.set(row.iconKey, row);
    }

    const icons: SourceIconItem[] = [];
    const failures: SourceFetchIconsResponse['failures'] = [];
    for (const key of keys) {
      const row = byKey.get(key);
      if (row) {
        icons.push(this.mapRow(row));
      } else {
        failures.push({
          iconKey: key,
          code: SOURCE_ERROR_CODES.SOURCE_ICON_NOT_FOUND,
          message: `图标 ${key} 不存在或未包含在本地快照中`,
        });
      }
    }
    return { icons, failures };
  }
}

export function createLocalFtsAdapter(
  deps: LocalFtsAdapterDeps,
  sourceId: string,
): LocalFtsAdapter {
  const source = getSourceById(deps.orm, sourceId);
  if (!source) {
    throw new SourceAdapterError(SOURCE_ERROR_CODES.SOURCE_NOT_FOUND, '图标源不存在', {
      sourceId,
    });
  }
  return new LocalFtsAdapter(deps, source);
}

export function createLocalFtsAdapters(
  deps: LocalFtsAdapterDeps,
  sourceIds?: string[],
): LocalFtsAdapter[] {
  const sources = listLocalFtsSources(deps.orm);
  if (!sourceIds) {
    return sources.map((source) => new LocalFtsAdapter(deps, source));
  }
  const allowed = new Set(sourceIds);
  return sources
    .filter((source) => allowed.has(source.id))
    .map((source) => new LocalFtsAdapter(deps, source));
}
