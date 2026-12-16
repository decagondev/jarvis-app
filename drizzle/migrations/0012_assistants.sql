CREATE TABLE `assistants` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`system_prompt` text NOT NULL,
	`temperature` real,
	`connection_id` text,
	`model_id` text,
	`stt_engine` text,
	`stt_connection_id` text,
	`tts_engine` text,
	`tts_connection_id` text,
	`tts_voice` text,
	`wake_word` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `provider_connections`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`stt_connection_id`) REFERENCES `provider_connections`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`tts_connection_id`) REFERENCES `provider_connections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `assistants_user_idx` ON `assistants` (`user_id`);--> statement-breakpoint
ALTER TABLE `user_settings` ADD `assistant_id` text REFERENCES assistants(id) ON DELETE set null;