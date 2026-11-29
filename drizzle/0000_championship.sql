CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_email_unique` ON `accounts` (`email`);--> statement-breakpoint
CREATE TABLE `challenges` (
	`ticket` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`digest` text NOT NULL,
	`attempts` integer NOT NULL,
	`created` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `challenges_email_unique` ON `challenges` (`email`);--> statement-breakpoint
CREATE TABLE `disputes` (
	`id` text PRIMARY KEY NOT NULL,
	`game` text NOT NULL,
	`player` text NOT NULL,
	`note` text NOT NULL,
	`created` integer NOT NULL,
	`resolution` text
);
--> statement-breakpoint
CREATE TABLE `entries` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`joined` integer NOT NULL,
	`pool` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `games` (
	`id` text PRIMARY KEY NOT NULL,
	`round` integer NOT NULL,
	`slot` integer NOT NULL,
	`white` text,
	`black` text,
	`winner` text,
	`result` text,
	`data` text NOT NULL,
	`version` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `round_slot` ON `games` (`round`,`slot`);--> statement-breakpoint
CREATE INDEX `game_white` ON `games` (`white`);--> statement-breakpoint
CREATE INDEX `game_black` ON `games` (`black`);--> statement-breakpoint
CREATE TABLE `guests` (
	`email` text PRIMARY KEY NOT NULL,
	`added` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notices` (
	`id` text PRIMARY KEY NOT NULL,
	`recipient` text NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`game` text,
	`appointment` integer,
	`due` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notices_due` ON `notices` (`due`);--> statement-breakpoint
CREATE TABLE `rounds` (
	`id` integer PRIMARY KEY NOT NULL,
	`published` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`token` text PRIMARY KEY NOT NULL,
	`user` text NOT NULL,
	`expires` integer NOT NULL
);
