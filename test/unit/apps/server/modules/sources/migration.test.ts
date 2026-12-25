import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

let dataDir: string;
let dbFile: string;
let sqlite: SqliteDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-sources-db-'));
  dbFile = path.join(dataDir, 'rinova.db');
  sqlite = openSqliteDatabase(dbFile);
});

afterEach(() => {
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

function tableExists(name: string): boolean {
  const row = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | undefined;
  return row?.name === name;
}

function insertSource(id: string, overrides: Partial<Record<string, unknown>> = {}): void {
  const now = Date.now();
  sqlite
    .prepare(
      `INSERT INTO icon_sources (
        id, kind, code, name, author, license, license_url, homepage_url,
        enabled, is_default_scope, config_json, local_synced, active_snapshot_ver,
        icon_count, sync_schedule_enabled, sync_cron_expr, next_sync_at,
        last_sync_status, last_sync_at, last_sync_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      'local_json',
      `local:${id}`,
      `Source ${id}`,
      'Author',
      'MIT',
      null,
      null,
      overrides.enabled ?? 1,
      overrides.isDefaultScope ?? 0,
      '{}',
      1,
      1,
      0,
      0,
      null,
      null,
      'idle',
      null,
      null,
      now,
      now,
    );
}

function insertIcon(
  id: string,
  sourceId: string,
  iconKey: string,
  displayName: string,
  options: { snapshotVer?: number; tagsText?: string; category?: string | null } = {},
): void {
  sqlite
    .prepare(
      `INSERT INTO source_icons (
        id, source_id, snapshot_ver, icon_key, display_name, tags_text, category,
        svg_body, width, height, view_box, license_override
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      sourceId,
      options.snapshotVer ?? 1,
      iconKey,
      displayName,
      options.tagsText ?? '',
      options.category ?? null,
      '<path d="M0 0h24v24H0z"/>',
      24,
      24,
      '0 0 24 24',
      null,
    );
}

function searchFts(query: string): Array<{ icon_key: string }> {
  return sqlite
    .prepare(
      `SELECT si.icon_key
       FROM source_icons_fts f
       JOIN source_icons si ON si.rowid = f.rowid
       WHERE source_icons_fts MATCH ?`,
    )
    .all(query) as Array<{ icon_key: string }>;
}

function assertFtsIntegrity(): void {
  expect(() =>
    sqlite.exec("INSERT INTO source_icons_fts(source_icons_fts) VALUES('integrity-check')"),
  ).not.toThrow();
}

describe('0006_sources migration', () => {
  it('runs from an empty database and is repeatable', () => {
    runMigrations(sqlite);
    expect(() => runMigrations(sqlite)).not.toThrow();

    expect(tableExists('icon_sources')).toBe(true);
    expect(tableExists('source_icons')).toBe(true);
    expect(tableExists('user_search_scopes')).toBe(true);
    expect(tableExists('source_icons_fts')).toBe(true);
  });

  it('creates icon_sources columns and indexes', () => {
    runMigrations(sqlite);
    const columns = (
      sqlite.prepare('PRAGMA table_info(icon_sources)').all() as Array<{ name: string }>
    ).map((row) => row.name);
    expect(columns).toEqual(
      expect.arrayContaining([
        'id',
        'kind',
        'code',
        'name',
        'author',
        'license',
        'license_url',
        'homepage_url',
        'enabled',
        'is_default_scope',
        'config_json',
        'local_synced',
        'active_snapshot_ver',
        'icon_count',
        'sync_schedule_enabled',
        'sync_cron_expr',
        'next_sync_at',
        'last_sync_status',
        'last_sync_at',
        'last_sync_error',
        'created_at',
        'updated_at',
      ]),
    );

    const indexes = (
      sqlite.prepare("PRAGMA index_list('icon_sources')").all() as Array<{
        name: string;
        unique: number;
      }>
    );
    const byName = new Map(indexes.map((row) => [row.name, row]));
    expect(byName.get('icon_sources_code_unique')?.unique).toBe(1);
    expect(byName.has('idx_icon_sources_enabled_default')).toBe(true);
    expect(byName.has('idx_icon_sources_schedule')).toBe(true);

    const defaults = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'icon_sources'")
      .get() as { sql: string };
    expect(defaults.sql).toContain("DEFAULT false");
    expect(defaults.sql).toContain("DEFAULT '{}'");
    expect(defaults.sql).toContain("DEFAULT 'idle'");
  });

  it('creates source_icons constraints and user_search_scopes foreign key', () => {
    runMigrations(sqlite);
    const sourceIconIndexes = sqlite
      .prepare("PRAGMA index_list('source_icons')")
      .all() as Array<{ name: string; unique: number }>;
    const byName = new Map(sourceIconIndexes.map((row) => [row.name, row]));
    expect(byName.get('source_icons_source_id_snapshot_ver_icon_key_unique')?.unique).toBe(1);
    expect(byName.has('idx_source_icons_source_snapshot')).toBe(true);

    const fkList = sqlite
      .prepare("PRAGMA foreign_key_list('source_icons')")
      .all() as Array<{ table: string; from: string; on_delete: string }>;
    expect(fkList).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ table: 'icon_sources', from: 'source_id', on_delete: 'CASCADE' }),
      ]),
    );

    const scopeFks = sqlite
      .prepare("PRAGMA foreign_key_list('user_search_scopes')")
      .all() as Array<{ table: string; from: string; on_delete: string }>;
    expect(scopeFks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ table: 'users', from: 'user_id', on_delete: 'CASCADE' }),
      ]),
    );
  });

  it('creates FTS5 virtual table and sync triggers', () => {
    runMigrations(sqlite);
    const ftsRow = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'source_icons_fts'")
      .get() as { sql: string } | undefined;
    expect(ftsRow?.sql).toContain('fts5');
    expect(ftsRow?.sql).toContain("content='source_icons'");
    expect(ftsRow?.sql).toContain("content_rowid='rowid'");
    expect(ftsRow?.sql).toContain("tokenize='unicode61'");

    const triggers = (
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'source_icons'")
        .all() as Array<{ name: string }>
    ).map((row) => row.name);
    expect(triggers).toEqual(
      expect.arrayContaining(['source_icons_ai', 'source_icons_ad', 'source_icons_au']),
    );
  });

  it('keeps FTS5 in sync on insert, update and delete', () => {
    runMigrations(sqlite);
    insertSource('s1');
    insertIcon('i1', 's1', 'search-alt', '搜索框图标', {
      tagsText: '查找 放大镜',
      category: 'Action',
    });

    expect(searchFts('"search"*')).toHaveLength(1);
    expect(searchFts('"搜索"*')).toHaveLength(1);
    expect(searchFts('"查找"*')).toHaveLength(1);
    expect(searchFts('"Action"*')).toHaveLength(1);
    assertFtsIntegrity();

    sqlite
      .prepare("UPDATE source_icons SET display_name = ?, tags_text = ?, category = ? WHERE id = 'i1'")
      .run('主页图标', 'home 首页', 'Navigation');
    expect(searchFts('"搜索"*')).toHaveLength(0);
    expect(searchFts('"主页"*')).toHaveLength(1);
    expect(searchFts('"首页"*')).toHaveLength(1);
    expect(searchFts('"Navigation"*')).toHaveLength(1);
    assertFtsIntegrity();

    sqlite.prepare("DELETE FROM source_icons WHERE id = 'i1'").run();
    expect(searchFts('"主页"*')).toHaveLength(0);
    expect(searchFts('"搜索"*')).toHaveLength(0);
    assertFtsIntegrity();
  });

  it('removes FTS entries when source deletion cascades to source_icons', () => {
    runMigrations(sqlite);
    insertSource('s1');
    insertIcon('i1', 's1', 'house', '主页图标');
    expect(searchFts('"主页"*')).toHaveLength(1);

    sqlite.prepare("DELETE FROM icon_sources WHERE id = 's1'").run();
    const remaining = sqlite.prepare('SELECT COUNT(*) AS count FROM source_icons').get() as {
      count: number;
    };
    expect(remaining.count).toBe(0);
    expect(searchFts('"主页"*')).toHaveLength(0);
    assertFtsIntegrity();
  });
});
