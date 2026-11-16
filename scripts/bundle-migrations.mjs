// drizzle/ 폴더의 SQL 마이그레이션을 앱에 넣을 수 있는 TypeScript 모듈로 묶는다.
// (Metro가 .sql 파일을 직접 불러오지 못하므로, 문자열로 만들어 번들에 포함한다.)
// `npm run db:generate`가 drizzle-kit generate 다음에 이 스크립트를 실행한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const drizzleDir = join(root, 'drizzle');
const outFile = join(root, 'src', 'db', 'migrations.generated.ts');

export function renderMigrationsModule() {
  const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta', '_journal.json'), 'utf8'));
  const migrations = {};
  for (const entry of journal.entries) {
    const key = `m${String(entry.idx).padStart(4, '0')}`;
    // 줄바꿈을 LF로 통일해 OS에 상관없이 같은 결과가 나오게 한다.
    migrations[key] = readFileSync(join(drizzleDir, `${entry.tag}.sql`), 'utf8').replace(/\r\n/g, '\n');
  }
  return [
    '// 자동 생성 파일입니다. 직접 수정하지 마세요. `npm run db:generate`로 갱신합니다.',
    '',
    'interface BundledMigrations {',
    '  journal: { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };',
    '  migrations: Record<string, string>;',
    '}',
    '',
    `export const migrations: BundledMigrations = ${JSON.stringify({ journal: { entries: journal.entries.map(({ idx, when, tag, breakpoints }) => ({ idx, when, tag, breakpoints })) }, migrations }, null, 2)};`,
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(outFile, renderMigrationsModule());
  console.log(`wrote ${outFile}`);
}
