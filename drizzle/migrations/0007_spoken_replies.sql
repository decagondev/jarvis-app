ALTER TABLE `user_settings` ADD `tts_auto_speak` text DEFAULT 'after-voice' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `tts_voice` text;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `tts_rate` real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `tts_pitch` real DEFAULT 1 NOT NULL;