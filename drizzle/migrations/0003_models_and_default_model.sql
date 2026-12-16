CREATE TABLE `models` (
	`connection_id` text NOT NULL,
	`model_id` text NOT NULL,
	`label` text NOT NULL,
	`context_window` integer,
	`supports_tools` integer,
	`supports_vision` integer,
	`pricing_json` text,
	`fetched_at` integer NOT NULL,
	PRIMARY KEY(`connection_id`, `model_id`),
	FOREIGN KEY (`connection_id`) REFERENCES `provider_connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `default_connection_id` text REFERENCES provider_connections(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `default_model_id` text;