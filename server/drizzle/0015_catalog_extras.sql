CREATE TABLE `catalog_favorites` (
	`user_id` text NOT NULL,
	`item_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `device_catalog`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_favorites_user_item_idx` ON `catalog_favorites` (`user_id`,`item_id`);--> statement-breakpoint
CREATE TABLE `catalog_prices` (
	`company_id` text NOT NULL,
	`item_id` text NOT NULL,
	`price_buy_cents` integer,
	`price_list_cents` integer,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `device_catalog`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_prices_company_item_idx` ON `catalog_prices` (`company_id`,`item_id`);--> statement-breakpoint
ALTER TABLE `companies` ADD `catalog_default_source` text;