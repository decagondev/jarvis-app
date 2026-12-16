ALTER TABLE `user_settings` ADD `voice_silence_ms` integer DEFAULT 900 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `vad_engine` text DEFAULT 'auto' NOT NULL;