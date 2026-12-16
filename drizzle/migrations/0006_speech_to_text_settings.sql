ALTER TABLE `user_settings` ADD `stt_engine` text DEFAULT 'browser' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `stt_connection_id` text REFERENCES provider_connections(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `stt_model` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `stt_language` text;