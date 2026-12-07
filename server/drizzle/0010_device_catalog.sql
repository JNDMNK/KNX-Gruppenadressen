CREATE TABLE `device_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text,
	`owner_company_id` text,
	`manufacturer` text NOT NULL,
	`name` text NOT NULL,
	`article` text DEFAULT '' NOT NULL,
	`type` text DEFAULT 'switch' NOT NULL,
	`channels` integer NOT NULL,
	`te_tenths` integer,
	`price_buy_cents` integer,
	`price_list_cents` integer,
	`description` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `device_catalog_user_idx` ON `device_catalog` (`owner_user_id`);--> statement-breakpoint
CREATE INDEX `device_catalog_company_idx` ON `device_catalog` (`owner_company_id`);