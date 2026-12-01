import { and, asc, eq } from 'drizzle-orm';

import type { EventDraft, PendingChange } from '../../core/models';
import type { PendingChangeRepository } from '../../core/repositories';
import * as schema from '../schema';
import type { AppDatabase, RepositoryDeps } from './shared';

type Row = typeof schema.pendingChanges.$inferSelect;

function serializeDraft(draft: EventDraft | null): string | null {
  // Date는 JSON.stringify가 ISO 문자열로 바꾼다.
  return draft ? JSON.stringify(draft) : null;
}

function parseDraft(raw: string | null): EventDraft | null {
  if (!raw) return null;
  const data = JSON.parse(raw) as { title: string; startAt: string; endAt: string; allDay: boolean };
  return {
    title: data.title,
    startAt: new Date(data.startAt),
    endAt: new Date(data.endAt),
    allDay: data.allDay,
  };
}

function toPendingChange(row: Row): PendingChange {
  return { ...row, draft: parseDraft(row.draft) };
}

export function createPendingChangeRepository(
  db: AppDatabase,
  deps: RepositoryDeps,
): PendingChangeRepository {
  const { pendingChanges } = schema;
  const inOrder = [asc(pendingChanges.createdAt), asc(pendingChanges.id)];

  return {
    async list() {
      return db.select().from(pendingChanges).orderBy(...inOrder).all().map(toPendingChange);
    },

    async listByCalendar(calendarId) {
      return db
        .select()
        .from(pendingChanges)
        .where(eq(pendingChanges.calendarId, calendarId))
        .orderBy(...inOrder)
        .all()
        .map(toPendingChange);
    },

    async findByItem(itemId) {
      const row = db.select().from(pendingChanges).where(eq(pendingChanges.itemId, itemId)).get();
      return row ? toPendingChange(row) : null;
    },

    async add(change) {
      const created: PendingChange = {
        ...change,
        id: deps.newId(),
        createdAt: deps.now(),
        lastError: null,
      };
      db.insert(pendingChanges)
        .values({ ...created, draft: serializeDraft(created.draft) })
        .run();
      return created;
    },

    async update(id, patch) {
      const { draft, ...rest } = patch;
      db.update(pendingChanges)
        .set({ ...rest, ...(draft !== undefined ? { draft: serializeDraft(draft) } : {}) })
        .where(eq(pendingChanges.id, id))
        .run();
    },

    async rebaseSeries(calendarId, recurringEventId, etag) {
      db.update(pendingChanges)
        .set({ baseEtag: etag })
        .where(
          and(
            eq(pendingChanges.calendarId, calendarId),
            eq(pendingChanges.recurringEventId, recurringEventId),
          ),
        )
        .run();
    },

    async recordFailure(id, message) {
      db.update(pendingChanges).set({ lastError: message }).where(eq(pendingChanges.id, id)).run();
    },

    async delete(id) {
      db.delete(pendingChanges).where(eq(pendingChanges.id, id)).run();
    },
  };
}
