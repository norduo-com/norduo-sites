CREATE TABLE `invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` integer NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`replaced_at` text,
	`accepted_at` text,
	`withdrawn_at` text,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invites_token_hash_unique` ON `invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invites_user` ON `invites` (`client_id`,`email`);--> statement-breakpoint
ALTER TABLE `client_users` ADD `access_state` text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `site_url` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `site_name` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `brand_color` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `logo_url` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `access_app_id` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `access_policy_id` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `access_locked_until` text;--> statement-breakpoint
CREATE UNIQUE INDEX `clients_access_app` ON `clients` (`access_app_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `clients_access_policy` ON `clients` (`access_policy_id`);