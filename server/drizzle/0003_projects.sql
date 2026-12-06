CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`guideline_id` text,
	`name` text NOT NULL,
	`customer` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`sharing` text DEFAULT 'private' NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`plan` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`address_count` integer DEFAULT 0 NOT NULL,
	`updated_by_user_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`guideline_id`) REFERENCES `guidelines`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `projects_owner_idx` ON `projects` (`owner_user_id`);