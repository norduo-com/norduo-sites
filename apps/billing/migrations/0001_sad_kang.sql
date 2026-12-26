CREATE TABLE `card_links` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` integer NOT NULL,
	`user_email` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `card_links_client` ON `card_links` (`client_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_methods_provider` ON `payment_methods` (`client_id`,`provider_id`);