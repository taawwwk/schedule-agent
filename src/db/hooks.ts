import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';

import type { Item } from '@/core/models';
import { sortItems } from '@/core/sort';

import { db } from './client';
import { migrations } from './migrations.generated';
import { items } from './schema';

/** 앱 시작 시 아직 적용되지 않은 마이그레이션을 실행한다. */
export function useDatabaseMigrations() {
  return useMigrations(db, migrations);
}

/** 정렬된 전체 항목. DB가 바뀌면 자동으로 갱신된다. */
export function useItems(): { items: Item[]; error: Error | undefined } {
  const { data, error } = useLiveQuery(db.select().from(items));
  return { items: sortItems(data), error };
}
