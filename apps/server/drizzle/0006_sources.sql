CREATE TABLE `icon_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`author` text NOT NULL,
	`license` text NOT NULL,
	`license_url` text,
	`homepage_url` text,
	`enabled` integer DEFAULT false NOT NULL,
	`is_default_scope` integer DEFAULT false NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`local_synced` integer DEFAULT false NOT NULL,
	`active_snapshot_ver` integer DEFAULT 0 NOT NULL,
	`icon_count` integer DEFAULT 0 NOT NULL,
	`sync_schedule_enabled` integer DEFAULT false NOT NULL,
	`sync_cron_expr` text,
	`next_sync_at` integer,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_sync_at` integer,
	`last_sync_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `icon_sources_code_unique` ON `icon_sources` (`code`);--> statement-breakpoint
CREATE INDEX `idx_icon_sources_enabled_default` ON `icon_sources` (`enabled`,`is_default_scope`);--> statement-breakpoint
CREATE INDEX `idx_icon_sources_schedule` ON `icon_sources` (`sync_schedule_enabled`,`next_sync_at`);--> statement-breakpoint
CREATE TABLE `source_icons` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`snapshot_ver` integer NOT NULL,
	`icon_key` text NOT NULL,
	`display_name` text NOT NULL,
	`tags_text` text DEFAULT '' NOT NULL,
	`category` text,
	`svg_body` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`view_box` text NOT NULL,
	`license_override` text,
	FOREIGN KEY (`source_id`) REFERENCES `icon_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `source_icons_source_id_snapshot_ver_icon_key_unique` ON `source_icons` (`source_id`,`snapshot_ver`,`icon_key`);--> statement-breakpoint
CREATE INDEX `idx_source_icons_source_snapshot` ON `source_icons` (`source_id`,`snapshot_ver`);--> statement-breakpoint
CREATE TABLE `user_search_scopes` (
	`user_id` text PRIMARY KEY NOT NULL,
	`use_team_default` integer DEFAULT true NOT NULL,
	`source_ids_json` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE VIRTUAL TABLE IF NOT EXISTS `source_icons_fts` USING fts5(
	`icon_key`,
	`display_name`,
	`tags_text`,
	`category`,
	`source_id` UNINDEXED,
	`snapshot_ver` UNINDEXED,
	content='source_icons',
	content_rowid='rowid',
	tokenize='unicode61'
);--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `source_icons_ai` AFTER INSERT ON `source_icons` BEGIN
	INSERT INTO `source_icons_fts`(`rowid`, `icon_key`, `display_name`, `tags_text`, `category`, `source_id`, `snapshot_ver`)
	VALUES (new.`rowid`, new.`icon_key`, new.`display_name`, new.`tags_text`, new.`category`, new.`source_id`, new.`snapshot_ver`);
END;--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `source_icons_ad` AFTER DELETE ON `source_icons` BEGIN
	INSERT INTO `source_icons_fts`(`source_icons_fts`, `rowid`, `icon_key`, `display_name`, `tags_text`, `category`, `source_id`, `snapshot_ver`)
	VALUES ('delete', old.`rowid`, old.`icon_key`, old.`display_name`, old.`tags_text`, old.`category`, old.`source_id`, old.`snapshot_ver`);
END;--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `source_icons_au` AFTER UPDATE ON `source_icons` BEGIN
	INSERT INTO `source_icons_fts`(`source_icons_fts`, `rowid`, `icon_key`, `display_name`, `tags_text`, `category`, `source_id`, `snapshot_ver`)
	VALUES ('delete', old.`rowid`, old.`icon_key`, old.`display_name`, old.`tags_text`, old.`category`, old.`source_id`, old.`snapshot_ver`);
	INSERT INTO `source_icons_fts`(`rowid`, `icon_key`, `display_name`, `tags_text`, `category`, `source_id`, `snapshot_ver`)
	VALUES (new.`rowid`, new.`icon_key`, new.`display_name`, new.`tags_text`, new.`category`, new.`source_id`, new.`snapshot_ver`);
END;
