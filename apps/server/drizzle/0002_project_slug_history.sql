CREATE TABLE `project_slug_history` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`slug` text NOT NULL,
	`last_unicode` integer,
	`last_mode` text NOT NULL,
	`last_svg` text NOT NULL,
	`fate` text NOT NULL,
	`renamed_to_slug` text,
	`recorded_by_name` text NOT NULL,
	`recorded_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_project_slug_history_project_slug_at` ON `project_slug_history` (`project_id`,`slug`,`recorded_at`);