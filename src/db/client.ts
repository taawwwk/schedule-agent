import { randomUUID } from 'expo-crypto';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import type { ItemRepository } from '@/core/repositories';

import { createItemRepository } from './repositories/item-repository';
import * as schema from './schema';

const DATABASE_NAME = 'schedule-agent.db';

// enableChangeListener: 목록 화면이 DB 변경을 바로 반영하도록 한다(useLiveQuery).
const sqlite = openDatabaseSync(DATABASE_NAME, { enableChangeListener: true });
// SQLite는 연결마다 외래 키 검사를 켜야 한다.
sqlite.execSync('PRAGMA foreign_keys = ON;');

export const db = drizzle(sqlite, { schema });

export const itemRepository: ItemRepository = createItemRepository(db, {
  newId: randomUUID,
  now: () => new Date(),
});
