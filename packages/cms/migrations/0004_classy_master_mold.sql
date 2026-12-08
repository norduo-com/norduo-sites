ALTER TABLE `enquiries` ADD `locale` text DEFAULT 'is' NOT NULL;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `answers` text;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `email_status` text DEFAULT 'pending' NOT NULL;