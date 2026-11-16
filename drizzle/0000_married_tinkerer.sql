CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`email` text NOT NULL,
	`last_synced_at` integer
);
--> statement-breakpoint
CREATE TABLE `calendars` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`external_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`visible` integer DEFAULT true NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `calendars_account_id_idx` ON `calendars` (`account_id`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`calendar_id` text,
	`external_id` text,
	`title` text NOT NULL,
	`start_at` integer,
	`end_at` integer,
	`due_at` integer,
	`priority` text DEFAULT 'mid' NOT NULL,
	`status` text DEFAULT 'todo' NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `items_calendar_id_idx` ON `items` (`calendar_id`);--> statement-breakpoint
CREATE INDEX `items_start_at_idx` ON `items` (`start_at`);--> statement-breakpoint
CREATE INDEX `items_due_at_idx` ON `items` (`due_at`);