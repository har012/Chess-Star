CREATE TABLE `replay_delivery` (
	`id` text PRIMARY KEY NOT NULL,
	`game` text NOT NULL,
	`player` text NOT NULL,
	`revision` integer NOT NULL,
	`provider` text,
	`state` text NOT NULL,
	`next` integer NOT NULL,
	`attempt` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `replay_due` ON `replay_delivery` (`state`,`next`);--> statement-breakpoint
CREATE INDEX `replay_game` ON `replay_delivery` (`game`,`revision`);