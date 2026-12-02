import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import type { Item } from '@/core/models';
import { createAccountRepository } from '@/db/repositories/account-repository';
import { createCalendarRepository } from '@/db/repositories/calendar-repository';
import { createItemRepository } from '@/db/repositories/item-repository';
import { createPendingChangeRepository } from '@/db/repositories/pending-change-repository';
import { createSettingsRepository } from '@/db/repositories/settings-repository';
import * as schema from '@/db/schema';

/** 실제 마이그레이션 SQL을 적용한 메모리 DB와 저장소들. */
export function createTestDatabase(start = '2026-11-16T09:00:00Z') {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: './drizzle' });

  let idSeq = 0;
  const clock = { now: new Date(start).getTime() };
  const deps = {
    newId: () => `id-${++idSeq}`,
    // 호출할 때마다 1초씩 흐른다.
    now: () => new Date((clock.now += 1000)),
  };

  return {
    sqlite,
    db,
    clock,
    items: createItemRepository(db, deps),
    accounts: createAccountRepository(db, deps),
    calendars: createCalendarRepository(db, deps),
    pending: createPendingChangeRepository(db, deps),
    settings: createSettingsRepository(db, deps),
  };
}

export function makeItem(overrides: Partial<Item> & { id: string }): Item {
  return {
    type: 'task',
    calendarId: null,
    externalId: null,
    title: overrides.id,
    startAt: null,
    endAt: null,
    dueAt: null,
    allDay: false,
    recurringEventId: null,
    etag: null,
    priority: 'mid',
    status: 'todo',
    notes: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

/** 미리 정해 둔 응답을 차례로 돌려주는 가짜 fetch. 받은 요청을 기록한다. */
export function fakeFetch(responses: { status?: number; body: unknown }[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const queue = [...responses];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request: ${url}`);
    // 본문이 null이면 내용 없는 응답(204 등)으로 돌려준다.
    return new Response(next.body === null ? null : JSON.stringify(next.body), {
      status: next.status ?? 200,
    });
  };
  return { fetchFn, calls };
}
