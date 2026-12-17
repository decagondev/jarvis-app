ALTER TABLE `assistants` ADD `speak_limit` text DEFAULT '30s' NOT NULL;--> statement-breakpoint
ALTER TABLE `assistants` ADD `speech_rate` real;