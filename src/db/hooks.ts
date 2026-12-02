import { asc, eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';

import type { Account, Calendar, Item } from '@/core/models';

import { db } from './client';
import { migrations } from './migrations.generated';
import { accounts, calendars, items, pendingChanges, settings } from './schema';

/** 앱 시작 시 아직 적용되지 않은 마이그레이션을 실행한다. */
export function useDatabaseMigrations() {
  return useMigrations(db, migrations);
}

// 아래 훅들은 DB가 바뀌면 자동으로 갱신된다.

/** 모든 항목(할 일과 일정 캐시). 걸러내기와 정렬은 화면이 src/core/agenda로 한다. */
export function useItems(): { items: Item[]; error: Error | undefined } {
  const { data, error } = useLiveQuery(db.select().from(items));
  return { items: data, error };
}

export function useAccounts(): Account[] {
  return useLiveQuery(db.select().from(accounts).orderBy(asc(accounts.email))).data;
}

export function useCalendars(): Calendar[] {
  return useLiveQuery(db.select().from(calendars).orderBy(asc(calendars.name))).data;
}

/** 아직 원본 캘린더에 반영되지 않은 변경이 있는 항목의 ID. */
export function usePendingItemIds(): ReadonlySet<string> {
  const { data } = useLiveQuery(db.select({ itemId: pendingChanges.itemId }).from(pendingChanges));
  return new Set(data.map((row) => row.itemId).filter((id): id is string => id !== null));
}

/**
 * 설정 값 하나. loaded가 false인 동안은 아직 DB에서 읽지 못한 것이므로,
 * "값이 없다"(null)와 구분해야 하는 화면은 loaded를 확인한다.
 */
export function useSetting<T>(key: string): { loaded: boolean; value: T | null } {
  const { data, updatedAt } = useLiveQuery(
    db.select().from(settings).where(eq(settings.key, key)),
    [key],
  );
  const row = data[0];
  return { loaded: updatedAt !== undefined, value: row ? (JSON.parse(row.value) as T) : null };
}
