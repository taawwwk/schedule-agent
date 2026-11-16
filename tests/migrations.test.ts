import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { renderMigrationsModule } from '../scripts/bundle-migrations.mjs';

describe('마이그레이션 번들', () => {
  it('src/db/migrations.generated.ts가 drizzle/ 폴더와 일치한다 (다르면 npm run db:generate)', () => {
    const onDisk = readFileSync('./src/db/migrations.generated.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(renderMigrationsModule());
  });
});
