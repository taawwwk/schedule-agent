import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type * as schema from '../schema';

/**
 * 동기식 SQLite 드라이버로 만든 Drizzle DB.
 * 앱에서는 expo-sqlite, 테스트에서는 better-sqlite3가 들어온다.
 */
export type AppDatabase = BaseSQLiteDatabase<'sync', any, typeof schema>;

export interface RepositoryDeps {
  newId: () => string;
  now: () => Date;
}

/** SQLite의 바인딩 변수 개수 제한을 넘지 않도록 배열을 나눈다. */
export function chunk<T>(values: readonly T[], size = 500): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) {
    chunks.push(values.slice(i, i + size));
  }
  return chunks;
}
