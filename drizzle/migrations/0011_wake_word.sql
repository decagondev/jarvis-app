ALTER TABLE `user_settings` ADD `wake_word` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `wake_sensitivity` real DEFAULT 0.5 NOT NULL;