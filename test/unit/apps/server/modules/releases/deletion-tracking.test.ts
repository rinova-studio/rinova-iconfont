import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DEFAULT_FONT_CONFIG } from '@rinova/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOrm, openSqliteDatabase, type OrmDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { projectDraftDeletions, projects, users } from '@src/server/db/schema.js';
import {
  clearProjectDraftDeletions,
  listProjectDraftDeletions,
  recordDraftDeletion,
  recordDraftDeletions,
  type DraftDeletionReleaseIcon,
} from '@src/server/modules/releases/deletion-tracking.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let orm: OrmDatabase;

const USER_A = {
  id: '01USERA0000000000000000000',
  username: 'alice',
  passwordHash: 'hash-a',
  displayName: '甲',
  avatarPath: null,
  role: 'member' as const,
  isActive: true,
  createdAt: 1_000,
  updatedAt: 1_000,
};

const USER_B = {
  id: '01USERB0000000000000000000',
  username: 'bob',
  passwordHash: 'hash-b',
  displayName: '乙',
  avatarPath: null,
  role: 'member' as const,
  isActive: true,
  createdAt: 1_000,
  updatedAt: 1_000,
};

function makeProject(id: string, name: string) {
  return {
    id,
    name,
    slug: id.toLowerCase().slice(-8),
    description: '',
    creatorId: USER_A.id,
    creatorName: USER_A.displayName,
    status: 'active' as const,
    isPublishing: false,
    draftRevision: 0,
    fontConfigJson: JSON.stringify(DEFAULT_FONT_CONFIG),
    fontConfigUpdatedBy: null,
    fontConfigUpdatedByName: null,
    fontConfigUpdatedAt: null,
    latestReleaseId: null,
    releaseCount: 0,
    createdAt: 2_000,
    updatedAt: 2_000,
  };
}

const ICON_HOME: DraftDeletionReleaseIcon = {
  releaseIconId: '01RELICONHOME0000000000000',
  slug: 'home',
  displayName: '首页',
  unicode: 0xe001,
  mode: 'font',
  lastSvg: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
};

const ICON_BADGE: DraftDeletionReleaseIcon = {
  releaseIconId: '01RELICONBADGE000000000000',
  slug: 'badge',
  displayName: '徽标',
  unicode: null,
  mode: 'svg-only',
  lastSvg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
};

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-releases-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  orm = createOrm(sqlite);
  orm.insert(users).values(USER_A).run();
  orm.insert(users).values(USER_B).run();
  orm.insert(projects).values(makeProject('01PROJECTA0000000000000000', '项目甲')).run();
  orm.insert(projects).values(makeProject('01PROJECTB0000000000000000', '项目乙')).run();
});

afterEach(() => {
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('project_draft_deletions migration', () => {
  it('creates the table with the expected columns and index', () => {
    const columns = sqlite
      .prepare("SELECT name FROM pragma_table_info('project_draft_deletions')")
      .all() as Array<{ name: string }>;
    expect(columns.map((column) => column.name)).toEqual([
      'id',
      'project_id',
      'release_icon_id',
      'slug',
      'display_name',
      'unicode',
      'mode',
      'last_svg',
      'deleted_by',
      'deleted_by_name',
      'deleted_at',
    ]);
    const indexes = sqlite
      .prepare("SELECT name FROM pragma_index_list('project_draft_deletions')")
      .all() as Array<{ name: string }>;
    expect(indexes.map((index) => index.name)).toContain('idx_project_draft_deletions_project_id');
  });
});

describe('recordDraftDeletions', () => {
  it('records deleted icons with snapshot fields and operator info', () => {
    const record = recordDraftDeletion(orm, {
      projectId: '01PROJECTA0000000000000000',
      releaseIcon: ICON_HOME,
      deletedBy: USER_B.id,
      deletedByName: USER_B.displayName,
      deletedAt: 5_000,
    });

    expect(record.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(record).toMatchObject({
      releaseIconId: ICON_HOME.releaseIconId,
      slug: 'home',
      displayName: '首页',
      unicode: 0xe001,
      mode: 'font',
      lastSvg: ICON_HOME.lastSvg,
      deletedBy: USER_B.id,
      deletedByName: '乙',
      deletedAt: 5_000,
    });

    const listed = listProjectDraftDeletions(orm, '01PROJECTA0000000000000000');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toEqual(record);
  });

  it('records multiple icons in one batch and keeps projects isolated', () => {
    recordDraftDeletions(orm, {
      projectId: '01PROJECTA0000000000000000',
      icons: [ICON_HOME, ICON_BADGE],
      deletedBy: USER_A.id,
      deletedByName: USER_A.displayName,
      deletedAt: 6_000,
    });
    recordDraftDeletion(orm, {
      projectId: '01PROJECTB0000000000000000',
      releaseIcon: ICON_HOME,
      deletedBy: USER_B.id,
      deletedByName: USER_B.displayName,
      deletedAt: 7_000,
    });

    const projectA = listProjectDraftDeletions(orm, '01PROJECTA0000000000000000');
    expect(projectA.map((item) => item.slug)).toEqual(['badge', 'home']);
    expect(projectA.every((item) => item.deletedByName === '甲')).toBe(true);
    expect(projectA.every((item) => item.deletedAt === 6_000)).toBe(true);

    const projectB = listProjectDraftDeletions(orm, '01PROJECTB0000000000000000');
    expect(projectB).toHaveLength(1);
    expect(projectB[0]?.deletedByName).toBe('乙');
  });

  it('dedupes repeated input and replaces an earlier deletion record for the same release icon', () => {
    const first = recordDraftDeletions(orm, {
      projectId: '01PROJECTA0000000000000000',
      icons: [ICON_HOME, ICON_HOME],
      deletedBy: USER_A.id,
      deletedByName: USER_A.displayName,
      deletedAt: 5_000,
    });
    expect(first).toHaveLength(1);

    const second = recordDraftDeletion(orm, {
      projectId: '01PROJECTA0000000000000000',
      releaseIcon: { ...ICON_HOME, displayName: '首页改' },
      deletedBy: USER_B.id,
      deletedByName: USER_B.displayName,
      deletedAt: 8_000,
    });

    const listed = listProjectDraftDeletions(orm, '01PROJECTA0000000000000000');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toEqual(second);
    expect(listed[0]?.displayName).toBe('首页改');
    expect(listed[0]?.deletedByName).toBe('乙');
    expect(listed[0]?.deletedAt).toBe(8_000);
  });

  it('returns an empty list and writes nothing when icons array is empty', () => {
    expect(
      recordDraftDeletions(orm, {
        projectId: '01PROJECTA0000000000000000',
        icons: [],
        deletedBy: null,
        deletedByName: '系统',
      }),
    ).toEqual([]);
    expect(listProjectDraftDeletions(orm, '01PROJECTA0000000000000000')).toEqual([]);
  });

  it('allows a null deletedBy and sets deletedBy to null when the user is removed', () => {
    recordDraftDeletion(orm, {
      projectId: '01PROJECTA0000000000000000',
      releaseIcon: ICON_HOME,
      deletedBy: USER_B.id,
      deletedByName: USER_B.displayName,
      deletedAt: 5_000,
    });
    sqlite.prepare('DELETE FROM users WHERE id = ?').run(USER_B.id);

    const listed = listProjectDraftDeletions(orm, '01PROJECTA0000000000000000');
    expect(listed[0]?.deletedBy).toBeNull();
    expect(listed[0]?.deletedByName).toBe('乙');
  });

  it('cascades when the project is deleted', () => {
    recordDraftDeletion(orm, {
      projectId: '01PROJECTA0000000000000000',
      releaseIcon: ICON_HOME,
      deletedBy: USER_A.id,
      deletedByName: USER_A.displayName,
      deletedAt: 5_000,
    });
    sqlite.prepare('DELETE FROM projects WHERE id = ?').run('01PROJECTA0000000000000000');
    expect(sqlite.prepare('SELECT count(*) AS count FROM project_draft_deletions').get()).toEqual({
      count: 0,
    });
  });
});

describe('clearProjectDraftDeletions', () => {
  it('clears only the target project and reports the removed row count', () => {
    recordDraftDeletions(orm, {
      projectId: '01PROJECTA0000000000000000',
      icons: [ICON_HOME, ICON_BADGE],
      deletedBy: USER_A.id,
      deletedByName: USER_A.displayName,
      deletedAt: 5_000,
    });
    recordDraftDeletion(orm, {
      projectId: '01PROJECTB0000000000000000',
      releaseIcon: ICON_HOME,
      deletedBy: USER_A.id,
      deletedByName: USER_A.displayName,
      deletedAt: 5_000,
    });

    expect(clearProjectDraftDeletions(orm, '01PROJECTA0000000000000000')).toBe(2);
    expect(listProjectDraftDeletions(orm, '01PROJECTA0000000000000000')).toEqual([]);
    expect(listProjectDraftDeletions(orm, '01PROJECTB0000000000000000')).toHaveLength(1);
    expect(orm.select().from(projectDraftDeletions).all()).toHaveLength(1);
  });

  it('is a no-op for a project without deletion records', () => {
    expect(clearProjectDraftDeletions(orm, '01PROJECTB0000000000000000')).toBe(0);
  });
});
