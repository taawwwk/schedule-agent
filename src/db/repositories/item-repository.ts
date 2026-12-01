import { and, eq, inArray } from 'drizzle-orm';

import type { RemoteEvent } from '../../core/calendar-provider';
import {
  eventDraftSchema,
  taskInputSchema,
  type Item,
  type TaskInput,
} from '../../core/models';
import type { ItemRepository } from '../../core/repositories';
import * as schema from '../schema';
import { chunk, type AppDatabase, type RepositoryDeps } from './shared';

export function createItemRepository(db: AppDatabase, deps: RepositoryDeps): ItemRepository {
  const { items } = schema;

  const get = (id: string): Item | null =>
    db.select().from(items).where(eq(items.id, id)).get() ?? null;

  // 이미 있는 일정이면 원격에서 온 필드만 덮어쓴다. 중요도·상태·메모는 앱 전용이라 건드리지 않는다.
  const upsertEvent = (tx: AppDatabase, calendarId: string, event: RemoteEvent, now: Date) => {
    const remoteFields = {
      title: event.title,
      startAt: event.startAt,
      endAt: event.endAt,
      allDay: event.allDay,
      recurringEventId: event.recurringEventId,
      etag: event.etag,
    };
    tx.insert(items)
      .values({
        id: deps.newId(),
        type: 'event',
        calendarId,
        externalId: event.externalId,
        ...remoteFields,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({ target: [items.calendarId, items.externalId], set: remoteFields })
      .run();
  };

  const deleteEvents = (tx: AppDatabase, calendarId: string, externalIds: string[]) => {
    for (const ids of chunk(externalIds)) {
      tx.delete(items)
        .where(and(eq(items.calendarId, calendarId), inArray(items.externalId, ids)))
        .run();
    }
  };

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
        allDay: false,
        recurringEventId: null,
        etag: null,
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

    async createLocalEvent(calendarId, draft) {
      const data = eventDraftSchema.parse(draft);
      const now = deps.now();
      const row: Item = {
        id: deps.newId(),
        type: 'event',
        calendarId,
        externalId: null,
        title: data.title,
        startAt: data.startAt,
        endAt: data.endAt,
        dueAt: null,
        allDay: data.allDay,
        recurringEventId: null,
        etag: null,
        priority: 'mid',
        status: 'todo',
        notes: null,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(items).values(row).run();
      return row;
    },

    async updateEventContent(id, draft) {
      const data = eventDraftSchema.parse(draft);
      db.update(items)
        .set({
          title: data.title,
          startAt: data.startAt,
          endAt: data.endAt,
          allDay: data.allDay,
          updatedAt: deps.now(),
        })
        .where(eq(items.id, id))
        .run();
    },

    async markEventSynced(id, written) {
      db.update(items)
        .set({ externalId: written.externalId, etag: written.etag })
        .where(eq(items.id, id))
        .run();
    },

    async setSeriesEtag(calendarId, recurringEventId, etag) {
      db.update(items)
        .set({ etag })
        .where(and(eq(items.calendarId, calendarId), eq(items.recurringEventId, recurringEventId)))
        .run();
    },

    async replaceCalendarEvents(calendarId, events) {
      const now = deps.now();
      db.transaction((tx) => {
        const keep = new Set(events.map((event) => event.externalId));
        const stale = tx
          .select({ externalId: items.externalId })
          .from(items)
          .where(eq(items.calendarId, calendarId))
          .all()
          .map((row) => row.externalId)
          .filter((externalId): externalId is string => externalId !== null && !keep.has(externalId));

        deleteEvents(tx, calendarId, stale);
        for (const event of events) upsertEvent(tx, calendarId, event, now);
      });
    },

    async applyCalendarEventChanges(calendarId, upserted, deletedExternalIds) {
      const now = deps.now();
      db.transaction((tx) => {
        deleteEvents(tx, calendarId, deletedExternalIds);
        for (const event of upserted) upsertEvent(tx, calendarId, event, now);
      });
    },
  };
}
