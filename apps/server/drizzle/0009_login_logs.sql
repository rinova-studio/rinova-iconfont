CREATE TABLE `login_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`username` text NOT NULL,
	`display_name` text,
	`ip_address` text,
	`device_name` text,
	`os_name` text,
	`browser_name` text,
	`status` text NOT NULL,
	`failure_reason` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_login_logs_created_at_id` ON `login_logs` (`created_at`, `id`);--> statement-breakpoint
CREATE INDEX `idx_login_logs_username_created_at` ON `login_logs` (`username`, `created_at`);--> statement-breakpoint
CREATE INDEX `idx_login_logs_status_created_at` ON `login_logs` (`status`, `created_at`);
