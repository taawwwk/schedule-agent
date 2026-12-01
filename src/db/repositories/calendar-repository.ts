import { asc, eq } from 'drizzle-orm';

import type { CalendarRepository } from '../../core/repositories';
import * as schema from '../schema';
import type { AppDatabase, RepositoryDeps } from './shared';

export function createCalendarRepository(
  db: AppDatabase,
  deps: Pick<RepositoryDeps, 'newId'>,
): CalendarRepository {
  const { calendars } = schema;

  const listByAccount = (tx: AppDatabase, accountId: string) =>
    tx
      .select()
      .from(calendars)
      .where(eq(calendars.accountId, accountId))
      .orderBy(asc(calendars.name))
      .all();

  return {
    async get(id) {
      return db.select().from(calendars).where(eq(calendars.id, id)).get() ?? null;
    },

    async listByAccount(accountId) {
      return listByAccount(db, accountId);
    },

    async reconcile(accountId, remote) {
      return db.transaction((tx) => {
        const existing = new Map(
          listByAccount(tx, accountId).map((calendar) => [calendar.externalId, calendar]),
        );

        for (const remoteCalendar of remote) {
          const local = existing.get(remoteCalendar.externalId);
          existing.delete(remoteCalendar.externalId);
          if (local) {
            tx.update(calendars)
              .set({
                name: remoteCalendar.name,
                color: remoteCalendar.color,
                readOnly: remoteCalendar.readOnly,
              })
              .where(eq(calendars.id, local.id))
              .run();
          } else {
            tx.insert(calendars)
              .values({
                id: deps.newId(),
                accountId,
                externalId: remoteCalendar.externalId,
                name: remoteCalendar.name,
                color: remoteCalendar.color,
                readOnly: remoteCalendar.readOnly,
              })
              .run();
          }
        }

        // 원격에서 사라진 캘린더. 일정 캐시는 외래 키로 함께 지워진다.
        for (const removed of existing.values()) {
          tx.delete(calendars).where(eq(calendars.id, removed.id)).run();
        }

        return listByAccount(tx, accountId);
      });
    },

    async setDefault(id) {
      db.transaction((tx) => {
        tx.update(calendars).set({ isDefault: false }).where(eq(calendars.isDefault, true)).run();
        tx.update(calendars).set({ isDefault: true }).where(eq(calendars.id, id)).run();
      });
    },

    async setVisible(id, visible) {
      db.update(calendars).set({ visible }).where(eq(calendars.id, id)).run();
    },

    async setSyncState(id, state) {
      db.update(calendars)
        .set({
          syncToken: state.syncToken,
          ...(state.fullSyncedAt ? { fullSyncedAt: state.fullSyncedAt } : {}),
        })
        .where(eq(calendars.id, id))
        .run();
    },
  };
}
