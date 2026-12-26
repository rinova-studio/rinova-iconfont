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
    userAgent: text('user_agent').notNull().default(''),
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

export const releases = sqliteTable(
  'releases',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    seqNo: integer('seq_no').notNull(),
    notes: text('notes').notNull().default(''),
    publisherId: text('publisher_id').references(() => users.id, { onDelete: 'set null' }),
    publisherName: text('publisher_name').notNull(),
    publishedAt: integer('published_at').notNull(),
    fontConfigJson: text('font_config_json').notNull(),
    fontFormatsJson: text('font_formats_json').notNull(),
    iconCount: integer('icon_count').notNull(),
    fontIconCount: integer('font_icon_count').notNull(),
    svgOnlyCount: integer('svg_only_count').notNull(),
    changesJson: text('changes_json').notNull(),
    breakingChangesJson: text('breaking_changes_json').notNull(),
    zipRelPath: text('zip_rel_path').notNull(),
    zipSha256: text('zip_sha256').notNull(),
    zipSize: integer('zip_size').notNull(),
  },
  (table) => [
    uniqueIndex('releases_project_id_version_unique').on(table.projectId, table.version),
    uniqueIndex('releases_project_id_seq_no_unique').on(table.projectId, table.seqNo),
    index('idx_releases_project_published_at').on(table.projectId, table.publishedAt),
  ],
);

export const releaseIcons = sqliteTable(
  'release_icons',
  {
    id: text('id').primaryKey(),
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    draftIconId: text('draft_icon_id').notNull(),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull().default(''),
    keywordsJson: text('keywords_json').notNull().default('[]'),
    groupName: text('group_name'),
    mode: text('mode', { enum: ['font', 'svg-only'] }).notNull(),
    unicode: integer('unicode'),
    isMulticolor: integer('is_multicolor', { mode: 'boolean' }).notNull().default(false),
    originalSvg: text('original_svg').notNull(),
    monochromeSvg: text('monochrome_svg'),
    transformJson: text('transform_json').notNull(),
    sourceMetaJson: text('source_meta_json').notNull(),
    lastModifiedByName: text('last_modified_by_name'),
    lastModifiedAt: integer('last_modified_at').notNull(),
  },
  (table) => [
    uniqueIndex('release_icons_release_id_slug_unique').on(table.releaseId, table.slug),
    index('idx_release_icons_release_id').on(table.releaseId),
    index('idx_release_icons_release_unicode').on(table.releaseId, table.unicode),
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

export const iconSources = sqliteTable(
  'icon_sources',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['iconify', 'custom_url', 'local_json', 'local_zip'] }).notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    author: text('author').notNull(),
    license: text('license').notNull(),
    licenseUrl: text('license_url'),
    homepageUrl: text('homepage_url'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    isDefaultScope: integer('is_default_scope', { mode: 'boolean' }).notNull().default(false),
    configJson: text('config_json').notNull().default('{}'),
    localSynced: integer('local_synced', { mode: 'boolean' }).notNull().default(false),
    activeSnapshotVer: integer('active_snapshot_ver').notNull().default(0),
    iconCount: integer('icon_count').notNull().default(0),
    syncScheduleEnabled: integer('sync_schedule_enabled', { mode: 'boolean' }).notNull().default(false),
    syncCronExpr: text('sync_cron_expr'),
    nextSyncAt: integer('next_sync_at'),
    lastSyncStatus: text('last_sync_status', { enum: ['idle', 'syncing', 'success', 'failed'] })
      .notNull()
      .default('idle'),
    lastSyncAt: integer('last_sync_at'),
    lastSyncError: text('last_sync_error'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('icon_sources_code_unique').on(table.code),
    index('idx_icon_sources_enabled_default').on(table.enabled, table.isDefaultScope),
    index('idx_icon_sources_schedule').on(table.syncScheduleEnabled, table.nextSyncAt),
  ],
);

export const sourceIcons = sqliteTable(
  'source_icons',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => iconSources.id, { onDelete: 'cascade' }),
    snapshotVer: integer('snapshot_ver').notNull(),
    iconKey: text('icon_key').notNull(),
    displayName: text('display_name').notNull(),
    tagsText: text('tags_text').notNull().default(''),
    category: text('category'),
    svgBody: text('svg_body').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    viewBox: text('view_box').notNull(),
    licenseOverride: text('license_override'),
  },
  (table) => [
    uniqueIndex('source_icons_source_id_snapshot_ver_icon_key_unique').on(
      table.sourceId,
      table.snapshotVer,
      table.iconKey,
    ),
    index('idx_source_icons_source_snapshot').on(table.sourceId, table.snapshotVer),
  ],
);

export const userSearchScopes = sqliteTable('user_search_scopes', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  useTeamDefault: integer('use_team_default', { mode: 'boolean' }).notNull().default(true),
  sourceIdsJson: text('source_ids_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
});

export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: integer('created_at').notNull(),
    lastUsedAt: integer('last_used_at'),
    expiresAt: integer('expires_at'),
  },
  (table) => [index('idx_api_tokens_user_id').on(table.userId)],
);

export const loginLogs = sqliteTable(
  'login_logs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    username: text('username').notNull(),
    displayName: text('display_name'),
    ipAddress: text('ip_address'),
    deviceName: text('device_name'),
    osName: text('os_name'),
    browserName: text('browser_name'),
    status: text('status', { enum: ['success', 'failed'] }).notNull(),
    failureReason: text('failure_reason', {
      enum: ['invalid_credentials', 'account_disabled', 'rate_limited'],
    }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_login_logs_created_at_id').on(table.createdAt, table.id),
    index('idx_login_logs_username_created_at').on(table.username, table.createdAt),
    index('idx_login_logs_status_created_at').on(table.status, table.createdAt),
  ],
);

export const userReleaseReads = sqliteTable(
  'user_release_reads',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    readAt: integer('read_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.version] }),
    index('idx_user_release_reads_user_read_at').on(table.userId, table.readAt),
  ],
);

export const aiConversations = sqliteTable(
  'ai_conversations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: text('status', { enum: ['active', 'archived'] }).notNull().default('active'),
    memoryJson: text('memory_json'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    archivedAt: integer('archived_at'),
  },
  (table) => [
    index('idx_ai_conversations_owner').on(table.projectId, table.ownerId, table.updatedAt),
  ],
);

export const aiMessages = sqliteTable(
  'ai_messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    turn: integer('turn').notNull(),
    role: text('role', { enum: ['user', 'assistant', 'system'] }).notNull(),
    status: text('status', { enum: ['running', 'done', 'stopped', 'failed'] }).notNull(),
    content: text('content').notNull().default(''),
    payloadJson: text('payload_json').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [uniqueIndex('uq_ai_messages_seq').on(table.conversationId, table.seq)],
);

export const aiConversationIcons = sqliteTable(
  'ai_conversation_icons',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    messageId: text('message_id')
      .notNull()
      .references(() => aiMessages.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    kind: text('kind', { enum: ['original', 'derived', 'refined', 'tuned'] }).notNull(),
    parentId: text('parent_id'),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    note: text('note').notNull().default(''),
    topic: text('topic').notNull().default(''),
    svg: text('svg').notNull(),
    tuneJson: text('tune_json'),
    locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
    // 不设外键。草稿图标被删除后又撤销恢复时，仍能认出同一张图。
    committedIconId: text('committed_icon_id'),
    committedAt: integer('committed_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_ai_conversation_icons_code').on(table.conversationId, table.code),
    index('idx_ai_conversation_icons_message').on(table.messageId),
  ],
);
