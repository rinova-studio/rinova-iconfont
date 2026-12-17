CREATE TABLE `project_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_groups_project_id_name_unique` ON `project_groups` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `project_icons` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`group_id` text,
	`slug` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`keywords_json` text DEFAULT '[]' NOT NULL,
	`mode` text DEFAULT 'font' NOT NULL,
	`unicode` integer,
	`is_multicolor` integer DEFAULT false NOT NULL,
	`monochrome_stale` integer DEFAULT false NOT NULL,
	`original_svg` text NOT NULL,
	`monochrome_svg` text,
	`graphic_hash` text NOT NULL,
	`transform_json` text NOT NULL,
	`source_meta_json` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by` text,
	`updated_by_name` text,
	`updated_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `project_groups`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_icons_project_id_slug_unique` ON `project_icons` (`project_id`,`slug`);--> statement-breakpoint
CREATE INDEX `idx_project_icons_project_group` ON `project_icons` (`project_id`,`group_id`);--> statement-breakpoint
CREATE INDEX `idx_project_icons_project_hash` ON `project_icons` (`project_id`,`graphic_hash`);--> statement-breakpoint
CREATE INDEX `idx_project_icons_project_unicode` ON `project_icons` (`project_id`,`unicode`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`creator_id` text,
	`creator_name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`is_publishing` integer DEFAULT false NOT NULL,
	`draft_revision` integer DEFAULT 0 NOT NULL,
	`font_config_json` text NOT NULL,
	`font_config_updated_by` text,
	`font_config_updated_by_name` text,
	`font_config_updated_at` integer,
	`latest_release_id` text,
	`release_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`creator_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`font_config_updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_projects_status` ON `projects` (`status`);--> statement-breakpoint
CREATE INDEX `idx_projects_updated_at` ON `projects` (`updated_at`);