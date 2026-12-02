// 자동 생성 파일입니다. 직접 수정하지 마세요. `npm run db:generate`로 갱신합니다.

interface BundledMigrations {
  journal: { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };
  migrations: Record<string, string>;
}

export const migrations: BundledMigrations = {
  "journal": {
    "entries": [
      {
        "idx": 0,
        "when": 1794810623469,
        "tag": "0000_married_tinkerer",
        "breakpoints": true
      },
      {
        "idx": 1,
        "when": 1794811901178,
        "tag": "0001_steep_tenebrous",
        "breakpoints": true
      },
      {
        "idx": 2,
        "when": 1796119555573,
        "tag": "0002_sturdy_piledriver",
        "breakpoints": true
      },
      {
        "idx": 3,
        "when": 1796121516210,
        "tag": "0003_dear_switch",
        "breakpoints": true
      }
    ]
  },
  "migrations": {
    "m0000": "CREATE TABLE `accounts` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`provider` text NOT NULL,\n\t`email` text NOT NULL,\n\t`last_synced_at` integer\n);\n--> statement-breakpoint\nCREATE TABLE `calendars` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`account_id` text NOT NULL,\n\t`external_id` text NOT NULL,\n\t`name` text NOT NULL,\n\t`color` text,\n\t`visible` integer DEFAULT true NOT NULL,\n\t`is_default` integer DEFAULT false NOT NULL,\n\tFOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade\n);\n--> statement-breakpoint\nCREATE INDEX `calendars_account_id_idx` ON `calendars` (`account_id`);--> statement-breakpoint\nCREATE TABLE `items` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`type` text NOT NULL,\n\t`calendar_id` text,\n\t`external_id` text,\n\t`title` text NOT NULL,\n\t`start_at` integer,\n\t`end_at` integer,\n\t`due_at` integer,\n\t`priority` text DEFAULT 'mid' NOT NULL,\n\t`status` text DEFAULT 'todo' NOT NULL,\n\t`notes` text,\n\t`created_at` integer NOT NULL,\n\t`updated_at` integer NOT NULL,\n\tFOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade\n);\n--> statement-breakpoint\nCREATE INDEX `items_calendar_id_idx` ON `items` (`calendar_id`);--> statement-breakpoint\nCREATE INDEX `items_start_at_idx` ON `items` (`start_at`);--> statement-breakpoint\nCREATE INDEX `items_due_at_idx` ON `items` (`due_at`);",
    "m0001": "ALTER TABLE `calendars` ADD `sync_token` text;--> statement-breakpoint\nALTER TABLE `calendars` ADD `full_synced_at` integer;--> statement-breakpoint\nCREATE UNIQUE INDEX `calendars_account_external_idx` ON `calendars` (`account_id`,`external_id`);--> statement-breakpoint\nALTER TABLE `items` ADD `all_day` integer DEFAULT false NOT NULL;--> statement-breakpoint\nALTER TABLE `items` ADD `recurring_event_id` text;--> statement-breakpoint\nCREATE UNIQUE INDEX `items_calendar_external_idx` ON `items` (`calendar_id`,`external_id`);--> statement-breakpoint\nCREATE UNIQUE INDEX `accounts_provider_email_idx` ON `accounts` (`provider`,`email`);",
    "m0002": "CREATE TABLE `pending_changes` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`calendar_id` text NOT NULL,\n\t`item_id` text,\n\t`kind` text NOT NULL,\n\t`external_id` text,\n\t`recurring_event_id` text,\n\t`base_etag` text,\n\t`title` text NOT NULL,\n\t`draft` text,\n\t`created_at` integer NOT NULL,\n\t`last_error` text,\n\tFOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade\n);\n--> statement-breakpoint\nCREATE INDEX `pending_changes_calendar_id_idx` ON `pending_changes` (`calendar_id`);--> statement-breakpoint\nALTER TABLE `calendars` ADD `read_only` integer DEFAULT false NOT NULL;--> statement-breakpoint\nALTER TABLE `items` ADD `etag` text;",
    "m0003": "CREATE TABLE `settings` (\n\t`key` text PRIMARY KEY NOT NULL,\n\t`value` text NOT NULL,\n\t`updated_at` integer NOT NULL\n);\n"
  }
};
