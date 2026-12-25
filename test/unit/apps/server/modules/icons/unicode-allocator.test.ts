import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOrm, openSqliteDatabase, type OrmDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import {
  allocateUnicode,
  allocateUnicodes,
  detachUnicodeFromIcon,
  UNICODE_CAPACITY,
  UNICODE_END,
  UNICODE_RANGE_LABEL,
  UNICODE_START,
  UnicodeExhaustedError,
} from '@src/server/modules/icons/unicode-allocator.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;
const projectId = 'PROJECT_ALLOC_1';

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-unicode-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  orm = createOrm(sqlite);
  sqlite
    .prepare(
      `INSERT INTO projects (id, name, slug, font_config_json, creator_name, created_at, updated_at)
       VALUES (?, '测试项目', 'test', '{}', '管理员', 1, 1)`,
    )
    .run(projectId);
});

function insertIcons(...ids: string[]): void {
  const insert = sqlite.prepare(
    `INSERT INTO project_icons
      (id, project_id, slug, original_svg, graphic_hash, transform_json, source_meta_json, updated_at, created_at)
     VALUES (?, ?, ?, '<svg/>', ?, '{}', '{}', 1, 1)`,
  );
  for (const id of ids) {
    insert.run(id, projectId, id, `hash-${id}`);
  }
}

afterEach(() => {
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('unicode allocator', () => {
  it('defines the E001–F8FF range with 6399 codepoints', () => {
    expect(UNICODE_START).toBe(0xe001);
    expect(UNICODE_END).toBe(0xf8ff);
    expect(UNICODE_CAPACITY).toBe(6399);
    expect(UNICODE_RANGE_LABEL).toBe('E001–F8FF');
  });

  it('allocates the smallest free codepoint in order and never reuses detached codes', () => {
    insertIcons('icon-1', 'icon-2', 'icon-3');
    expect(allocateUnicode(orm, projectId, 'icon-1', 'home', 100)).toBe(0xe001);
    expect(allocateUnicode(orm, projectId, 'icon-2', 'search', 101)).toBe(0xe002);

    detachUnicodeFromIcon(orm, projectId, 'icon-1');
    expect(allocateUnicode(orm, projectId, 'icon-3', 'user', 102)).toBe(0xe003);

    const rows = sqlite
      .prepare(
        'SELECT codepoint, icon_id, first_slug FROM project_unicodes WHERE project_id = ? ORDER BY codepoint',
      )
      .all(projectId) as Array<{ codepoint: number; icon_id: string | null; first_slug: string }>;
    expect(rows).toEqual([
      { codepoint: 0xe001, icon_id: null, first_slug: 'home' },
      { codepoint: 0xe002, icon_id: 'icon-2', first_slug: 'search' },
      { codepoint: 0xe003, icon_id: 'icon-3', first_slug: 'user' },
    ]);
  });

  it('allocates batches sequentially and reports exhaustion gaps', () => {
    insertIcons('a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(allocateUnicodes(orm, projectId, [], 100)).toEqual([]);
    const codes = allocateUnicodes(
      orm,
      projectId,
      [
        { iconId: 'a', slug: 'a' },
        { iconId: 'b', slug: 'b' },
      ],
      100,
    );
    expect(codes).toEqual([0xe001, 0xe002]);

    const insert = sqlite.prepare(
      'INSERT INTO project_unicodes (project_id, codepoint, icon_id, first_slug, allocated_at) VALUES (?, ?, NULL, ?, ?)',
    );
    const fill = sqlite.transaction(() => {
      for (let code = 0xe003; code <= 0xf8fd; code += 1) {
        insert.run(projectId, code, 'seed', 1);
      }
    });
    fill();

    expect(
      allocateUnicodes(
        orm,
        projectId,
        [
          { iconId: 'c', slug: 'c' },
          { iconId: 'd', slug: 'd' },
        ],
        200,
      ),
    ).toEqual([0xf8fe, 0xf8ff]);

    try {
      allocateUnicode(orm, projectId, 'e', 'e', 300);
      throw new Error('expected exhaustion');
    } catch (error) {
      expect(error).toBeInstanceOf(UnicodeExhaustedError);
      const exhausted = error as UnicodeExhaustedError;
      expect(exhausted.requested).toBe(1);
      expect(exhausted.available).toBe(0);
      expect(exhausted.missing).toBe(1);
    }

    try {
      allocateUnicodes(
        orm,
        projectId,
        [
          { iconId: 'f', slug: 'f' },
          { iconId: 'g', slug: 'g' },
        ],
        400,
      );
      throw new Error('expected exhaustion');
    } catch (error) {
      expect(error).toBeInstanceOf(UnicodeExhaustedError);
      const exhausted = error as UnicodeExhaustedError;
      expect(exhausted.requested).toBe(2);
      expect(exhausted.available).toBe(0);
      expect(exhausted.missing).toBe(2);
    }
  });
});
