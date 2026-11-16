import { eq } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import { taskInputSchema, type Item, type TaskInput } from '../../core/models';
import type { ItemRepository } from '../../core/repositories';
import * as schema from '../schema';

/**
 * 동기식 SQLite 드라이버로 만든 Drizzle DB.
 * 앱에서는 expo-sqlite, 테스트에서는 better-sqlite3가 들어온다.
 */
export type AppDatabase = BaseSQLiteDatabase<'sync', any, typeof schema>;

export interface ItemRepositoryDeps {
  newId: () => string;
  now: () => Date;
}

export function createItemRepository(db: AppDatabase, deps: ItemRepositoryDeps): ItemRepository {
  const { items } = schema;

  const get = (id: string): Item | null =>
    db.select().from(items).where(eq(items.id, id)).get() ?? null;

  return {
    async list() {
      return db.select().from(items).all();
    },

    async get(id) {
      return get(id);
    },

    async createTask(input: TaskInput) {
      const data = taskInputSchema.parse(input);
      const now = deps.now();
      const row: Item = {
        id: deps.newId(),
        type: 'task',
        calendarId: null,
        externalId: null,
        title: data.title,
        startAt: data.startAt,
        endAt: null,
        dueAt: data.dueAt,
        priority: data.priority,
        status: 'todo',
        notes: null,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(items).values(row).run();
      return row;
    },

    async updateTask(id, input) {
      const data = taskInputSchema.parse(input);
      db.update(items)
        .set({
          title: data.title,
          startAt: data.startAt,
          dueAt: data.dueAt,
          priority: data.priority,
          updatedAt: deps.now(),
        })
        .where(eq(items.id, id))
        .run();
      return get(id);
    },

    async setDone(id, done) {
      db.update(items)
        .set({ status: done ? 'done' : 'todo', updatedAt: deps.now() })
        .where(eq(items.id, id))
        .run();
    },

    async delete(id) {
      db.delete(items).where(eq(items.id, id)).run();
    },
  };
}
