ALTER TABLE `calendars` ADD `sync_token` text;--> statement-breakpoint
ALTER TABLE `calendars` ADD `full_synced_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `calendars_account_external_idx` ON `calendars` (`account_id`,`external_id`);--> statement-breakpoint
ALTER TABLE `items` ADD `all_day` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `recurring_event_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `items_calendar_external_idx` ON `items` (`calendar_id`,`external_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_provider_email_idx` ON `accounts` (`provider`,`email`);