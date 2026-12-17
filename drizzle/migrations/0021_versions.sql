ALTER TABLE `messages` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `version_of` text;--> statement-breakpoint
ALTER TABLE `usage_events` ADD `action` text;