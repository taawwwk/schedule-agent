import { and, eq } from 'drizzle-orm';

import type { Account } from '../../core/models';
import type { AccountRepository } from '../../core/repositories';
import * as schema from '../schema';
import type { AppDatabase, RepositoryDeps } from './shared';

export function createAccountRepository(
  db: AppDatabase,
  deps: Pick<RepositoryDeps, 'newId'>,
): AccountRepository {
  const { accounts } = schema;

  return {
    async list() {
      return db.select().from(accounts).all();
    },

    async get(id) {
      return db.select().from(accounts).where(eq(accounts.id, id)).get() ?? null;
    },

    async findByEmail(provider, email) {
      return (
        db
          .select()
          .from(accounts)
          .where(and(eq(accounts.provider, provider), eq(accounts.email, email)))
          .get() ?? null
      );
    },

    async create(provider, email) {
      const account: Account = { id: deps.newId(), provider, email, lastSyncedAt: null };
      db.insert(accounts).values(account).run();
      return account;
    },

    async markSynced(id, at) {
      db.update(accounts).set({ lastSyncedAt: at }).where(eq(accounts.id, id)).run();
    },

    async delete(id) {
      // calendars와 items는 외래 키의 ON DELETE CASCADE로 함께 지워진다.
      db.delete(accounts).where(eq(accounts.id, id)).run();
    },
  };
}
