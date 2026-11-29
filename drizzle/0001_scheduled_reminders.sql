ALTER TABLE `notices` ADD `provider_id` text;--> statement-breakpoint
ALTER TABLE `notices` ADD `lease` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `notices` ADD `obsolete` integer DEFAULT 0 NOT NULL;