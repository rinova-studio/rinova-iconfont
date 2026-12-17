CREATE TABLE `release_icons` (
	`id` text PRIMARY KEY NOT NULL,
	`release_id` text NOT NULL,
	`project_id` text NOT NULL,
	`draft_icon_id` text NOT NULL,
	`slug` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`keywords_json` text DEFAULT '[]' NOT NULL,
	`group_name` text,
	`mode` text NOT NULL,
	`unicode` integer,
	`is_multicolor` integer DEFAULT false NOT NULL,
	`original_svg` text NOT NULL,
	`monochrome_svg` text,
	`transform_json` text NOT NULL,
	`source_meta_json` text NOT NULL,
	`last_modified_by_name` text,
	`last_modified_at` integer NOT NULL,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `release_icons_release_id_slug_unique` ON `release_icons` (`release_id`,`slug`);--> statement-breakpoint
CREATE INDEX `idx_release_icons_release_id` ON `release_icons` (`release_id`);--> statement-breakpoint
CREATE INDEX `idx_release_icons_release_unicode` ON `release_icons` (`release_id`,`unicode`);--> statement-breakpoint
CREATE TABLE `releases` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`version` text NOT NULL,
	`seq_no` integer NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`publisher_id` text,
	`publisher_name` text NOT NULL,
	`published_at` integer NOT NULL,
	`font_config_json` text NOT NULL,
	`font_formats_json` text NOT NULL,
	`icon_count` integer NOT NULL,
	`font_icon_count` integer NOT NULL,
	`svg_only_count` integer NOT NULL,
	`changes_json` text NOT NULL,
	`breaking_changes_json` text NOT NULL,
	`zip_rel_path` text NOT NULL,
	`zip_sha256` text NOT NULL,
	`zip_size` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`publisher_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `releases_project_id_version_unique` ON `releases` (`project_id`,`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `releases_project_id_seq_no_unique` ON `releases` (`project_id`,`seq_no`);--> statement-breakpoint
CREATE INDEX `idx_releases_project_published_at` ON `releases` (`project_id`,`published_at`);