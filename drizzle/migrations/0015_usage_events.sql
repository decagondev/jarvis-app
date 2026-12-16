CREATE TABLE `usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`transport` text NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`connection_id` text,
	`conversation_id` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`audio_seconds` real,
	`characters` integer,
	`ttft_ms` integer,
	`total_ms` integer,
	`first_audio_ms` integer,
	`cost_usd` real,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `usage_events_user_created_idx` ON `usage_events` (`user_id`,`created_at`);