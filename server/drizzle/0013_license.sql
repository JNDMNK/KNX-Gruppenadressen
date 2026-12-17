CREATE TABLE `license_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`user_id` text,
	`plan` text NOT NULL,
	`seats` integer NOT NULL,
	`modules` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`handled_at` integer,
	`handled_by_user_id` text,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`handled_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `license_requests_company_idx` ON `license_requests` (`company_id`);--> statement-breakpoint
CREATE INDEX `license_requests_status_idx` ON `license_requests` (`status`);--> statement-breakpoint
ALTER TABLE `companies` ADD `license_plan` text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE `companies` ADD `license_seats` integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE `companies` ADD `license_until` integer;--> statement-breakpoint
ALTER TABLE `companies` ADD `license_modules` text DEFAULT '["csv","print","catalogs","ets"]' NOT NULL;--> statement-breakpoint
ALTER TABLE `companies` ADD `license_reminder` text;--> statement-breakpoint
UPDATE `companies` SET `license_seats` = max(5, (SELECT count(*) FROM `users` WHERE `users`.`company_id` = `companies`.`id`));
