import { eq } from 'drizzle-orm';

import type { SettingsRepository } from '../../core/repositories';
import * as schema from '../schema';
import type { AppDatabase, RepositoryDeps } from './shared';

export function createSettingsRepository(
  db: AppDatabase,
  deps: Pick<RepositoryDeps, 'now'>,
): SettingsRepository {
  const { settings } = schema;

  return {
    async get<T>(key: string): Promise<T | null> {
      const row = db.select().from(settings).where(eq(settings.key, key)).get();
      return row ? (JSON.parse(row.value) as T) : null;
    },

    async set(key, value) {
      const row = { key, value: JSON.stringify(value), updatedAt: deps.now() };
      db.insert(settings)
        .values(row)
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: row.value, updatedAt: row.updatedAt },
        })
        .run();
    },

    async delete(key) {
      db.delete(settings).where(eq(settings.key, key)).run();
    },
  };
}
