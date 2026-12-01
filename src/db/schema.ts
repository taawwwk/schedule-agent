import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// drizzle-kit이 이 파일을 직접 읽으므로 경로 별칭(@/) 대신 상대 경로를 쓴다.
import { ACCOUNT_PROVIDERS, ITEM_STATUSES, ITEM_TYPES, PRIORITIES } from '../core/models';

/**
 * 로컬 DB 스키마. 바꾼 뒤에는 `npm run db:generate`로 마이그레이션을 만든다.
 * 시각은 모두 UTC epoch 밀리초로 저장한다.
 */

/** 연결된 외부 계정. 자격 증명은 여기 두지 않고 기기 보안 저장소에 따로 저장한다. */
export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    provider: text('provider', { enum: ACCOUNT_PROVIDERS }).notNull(),
    email: text('email').notNull(),
    lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
  },
  (t) => [uniqueIndex('accounts_provider_email_idx').on(t.provider, t.email)],
);

export const calendars = sqliteTable(
  'calendars',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    color: text('color'),
    visible: integer('visible', { mode: 'boolean' }).notNull().default(true),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    syncToken: text('sync_token'),
    fullSyncedAt: integer('full_synced_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('calendars_account_id_idx').on(t.accountId),
    uniqueIndex('calendars_account_external_idx').on(t.accountId, t.externalId),
  ],
);

export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ITEM_TYPES }).notNull(),
    calendarId: text('calendar_id').references(() => calendars.id, { onDelete: 'cascade' }),
    externalId: text('external_id'),
    title: text('title').notNull(),
    startAt: integer('start_at', { mode: 'timestamp_ms' }),
    endAt: integer('end_at', { mode: 'timestamp_ms' }),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
    recurringEventId: text('recurring_event_id'),
    priority: text('priority', { enum: PRIORITIES }).notNull().default('mid'),
    status: text('status', { enum: ITEM_STATUSES }).notNull().default('todo'),
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    index('items_calendar_id_idx').on(t.calendarId),
    index('items_start_at_idx').on(t.startAt),
    index('items_due_at_idx').on(t.dueAt),
    // 할 일은 둘 다 NULL이라 이 제약에 걸리지 않는다.
    uniqueIndex('items_calendar_external_idx').on(t.calendarId, t.externalId),
  ],
);
