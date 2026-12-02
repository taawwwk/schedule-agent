import { randomUUID } from 'expo-crypto';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import type {
  AccountRepository,
  CalendarRepository,
  ItemRepository,
  PendingChangeRepository,
  SettingsRepository,
} from '@/core/repositories';

import { createAccountRepository } from './repositories/account-repository';
import { createCalendarRepository } from './repositories/calendar-repository';
import { createItemRepository } from './repositories/item-repository';
import { createPendingChangeRepository } from './repositories/pending-change-repository';
import { createSettingsRepository } from './repositories/settings-repository';
import * as schema from './schema';

const DATABASE_NAME = 'schedule-agent.db';

// enableChangeListener: 화면이 DB 변경을 바로 반영하도록 한다(useLiveQuery).
const sqlite = openDatabaseSync(DATABASE_NAME, { enableChangeListener: true });
// SQLite는 연결마다 외래 키 검사를 켜야 한다.
sqlite.execSync('PRAGMA foreign_keys = ON;');

export const db = drizzle(sqlite, { schema });

const deps = { newId: randomUUID, now: () => new Date() };

export const itemRepository: ItemRepository = createItemRepository(db, deps);
export const accountRepository: AccountRepository = createAccountRepository(db, deps);
export const calendarRepository: CalendarRepository = createCalendarRepository(db, deps);
export const pendingChangeRepository: PendingChangeRepository = createPendingChangeRepository(
  db,
  deps,
);
export const settingsRepository: SettingsRepository = createSettingsRepository(db, deps);
