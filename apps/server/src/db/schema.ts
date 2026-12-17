import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  avatarPath: text('avatar_path'),
  role: text('role', { enum: ['admin', 'member'] }).notNull().default('member'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
  },
  (table) => [index('idx_sessions_user_id').on(table.userId)],
);

export const systemSettings = sqliteTable('system_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    creatorId: text('creator_id').references(() => users.id, { onDelete: 'set null' }),
    creatorName: text('creator_name').notNull(),
    status: text('status', { enum: ['active', 'archived'] }).notNull().default('active'),
    isPublishing: integer('is_publishing', { mode: 'boolean' }).notNull().default(false),
    draftRevision: integer('draft_revision').notNull().default(0),
    fontConfigJson: text('font_config_json').notNull(),
    fontConfigUpdatedBy: text('font_config_updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    fontConfigUpdatedByName: text('font_config_updated_by_name'),
    fontConfigUpdatedAt: integer('font_config_updated_at'),
    latestReleaseId: text('latest_release_id'),
    releaseCount: integer('release_count').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_projects_status').on(table.status),
    index('idx_projects_updated_at').on(table.updatedAt),
  ],
);

export const projectGroups = sqliteTable(
  'project_groups',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('project_groups_project_id_name_unique').on(table.projectId, table.name),
  ],
);

export const projectIcons = sqliteTable(
  'project_icons',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    groupId: text('group_id').references(() => projectGroups.id, { onDelete: 'set null' }),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull().default(''),
    keywordsJson: text('keywords_json').notNull().default('[]'),
    mode: text('mode', { enum: ['font', 'svg-only'] }).notNull().default('font'),
    unicode: integer('unicode'),
    isMulticolor: integer('is_multicolor', { mode: 'boolean' }).notNull().default(false),
    monochromeStale: integer('monochrome_stale', { mode: 'boolean' }).notNull().default(false),
    originalSvg: text('original_svg').notNull(),
    monochromeSvg: text('monochrome_svg'),
    graphicHash: text('graphic_hash').notNull(),
    transformJson: text('transform_json').notNull(),
    sourceMetaJson: text('source_meta_json').notNull(),
    version: integer('version').notNull().default(1),
    updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedByName: text('updated_by_name'),
    updatedAt: integer('updated_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('project_icons_project_id_slug_unique').on(table.projectId, table.slug),
    index('idx_project_icons_project_group').on(table.projectId, table.groupId),
    index('idx_project_icons_project_hash').on(table.projectId, table.graphicHash),
    index('idx_project_icons_project_unicode').on(table.projectId, table.unicode),
  ],
);

export const projectSlugHistory = sqliteTable(
  'project_slug_history',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    lastUnicode: integer('last_unicode'),
    lastMode: text('last_mode', { enum: ['font', 'svg-only'] }).notNull(),
    lastSvg: text('last_svg').notNull(),
    fate: text('fate', { enum: ['deleted', 'renamed'] }).notNull(),
    renamedToSlug: text('renamed_to_slug'),
    recordedByName: text('recorded_by_name').notNull(),
    recordedAt: integer('recorded_at').notNull(),
  },
  (table) => [
    index('idx_project_slug_history_project_slug_at').on(
      table.projectId,
      table.slug,
      table.recordedAt,
    ),
  ],
);

export const projectUnicodes = sqliteTable(
  'project_unicodes',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    codepoint: integer('codepoint').notNull(),
    iconId: text('icon_id').references(() => projectIcons.id, { onDelete: 'set null' }),
    firstSlug: text('first_slug').notNull(),
    allocatedAt: integer('allocated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.codepoint] }),
    index('idx_project_unicodes_project_icon').on(table.projectId, table.iconId),
  ],
);

export const projectDraftDeletions = sqliteTable(
  'project_draft_deletions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    releaseIconId: text('release_icon_id').notNull(),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull(),
    unicode: integer('unicode'),
    mode: text('mode', { enum: ['font', 'svg-only'] }).notNull(),
    lastSvg: text('last_svg').notNull(),
    deletedBy: text('deleted_by').references(() => users.id, { onDelete: 'set null' }),
    deletedByName: text('deleted_by_name').notNull(),
    deletedAt: integer('deleted_at').notNull(),
  },
  (table) => [
    index('idx_project_draft_deletions_project_id').on(table.projectId),
  ],
);
