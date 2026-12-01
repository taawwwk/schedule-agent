CREATE TABLE `pending_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`calendar_id` text NOT NULL,
	`item_id` text,
	`kind` text NOT NULL,
	`external_id` text,
	`recurring_event_id` text,
	`base_etag` text,
	`title` text NOT NULL,
	`draft` text,
	`created_at` integer NOT NULL,
	`last_error` text,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pending_changes_calendar_id_idx` ON `pending_changes` (`calendar_id`);--> statement-breakpoint
ALTER TABLE `calendars` ADD `read_only` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `etag` text;