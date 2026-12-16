CREATE TABLE `provider_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`base_url` text,
	`transport` text DEFAULT 'server' NOT NULL,
	`key_ciphertext` text,
	`key_iv` text,
	`key_version` integer,
	`key_hint` text,
	`extra_headers` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `provider_connections_user_id_idx` ON `provider_connections` (`user_id`);