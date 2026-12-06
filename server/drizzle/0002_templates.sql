CREATE TABLE `function_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`guideline_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`abbreviation` text DEFAULT '' NOT NULL,
	`color` text DEFAULT '#3E8E63' NOT NULL,
	`icon` text DEFAULT 'generic' NOT NULL,
	`main_group` integer NOT NULL,
	`middle_group_mode` text DEFAULT 'fixed' NOT NULL,
	`middle_group` integer,
	`middle_group_name` text DEFAULT '' NOT NULL,
	`objects` text NOT NULL,
	`reserve_per_instance` integer DEFAULT 0 NOT NULL,
	`reserve_at_end` integer DEFAULT 0 NOT NULL,
	`name_pattern` text DEFAULT '{name}{suffix}' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`guideline_id`) REFERENCES `guidelines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `function_templates_guideline_idx` ON `function_templates` (`guideline_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `guidelines` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text,
	`owner_company_id` text,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`address_scheme` text DEFAULT 'three_level' NOT NULL,
	`main_groups` text NOT NULL,
	`created_by_user_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `guidelines_user_idx` ON `guidelines` (`owner_user_id`);--> statement-breakpoint
CREATE INDEX `guidelines_company_idx` ON `guidelines` (`owner_company_id`);