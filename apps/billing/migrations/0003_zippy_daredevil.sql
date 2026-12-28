ALTER TABLE `charges` ADD `attempts` text;--> statement-breakpoint
ALTER TABLE `charges` ADD `claimed_until` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `contact_name` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `address` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `country` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `vsk_number` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `domain` text;--> statement-breakpoint
ALTER TABLE `clients` ADD `provider_customer_id` text;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `anchor_day` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_charge` ON `invoices` (`charge_id`) WHERE kind = 'invoice';