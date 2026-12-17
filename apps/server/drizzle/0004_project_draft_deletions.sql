CREATE TABLE `project_draft_deletions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`release_icon_id` text NOT NULL,
	`slug` text NOT NULL,
	`display_name` text NOT NULL,
	`unicode` integer,
	`mode` text NOT NULL,
	`last_svg` text NOT NULL,
	`deleted_by` text,
	`deleted_by_name` text NOT NULL,
	`deleted_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_project_draft_deletions_project_id` ON `project_draft_deletions` (`project_id`);