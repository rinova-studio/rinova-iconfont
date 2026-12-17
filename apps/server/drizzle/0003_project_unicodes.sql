CREATE TABLE `project_unicodes` (
	`project_id` text NOT NULL,
	`codepoint` integer NOT NULL,
	`icon_id` text,
	`first_slug` text NOT NULL,
	`allocated_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `codepoint`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`icon_id`) REFERENCES `project_icons`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_project_unicodes_project_icon` ON `project_unicodes` (`project_id`,`icon_id`);