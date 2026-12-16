ALTER TABLE `user_settings` ADD `tts_engine` text DEFAULT 'browser' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `tts_connection_id` text REFERENCES provider_connections(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `tts_model` text;