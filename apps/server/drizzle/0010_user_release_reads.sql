CREATE TABLE `user_release_reads` (
	`user_id` text NOT NULL,
	`version` text NOT NULL,
	`read_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `version`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_user_release_reads_user_read_at` ON `user_release_reads` (`user_id`, `read_at`);
