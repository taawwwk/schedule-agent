import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ItemRepository } from '@/core/repositories';
import { createItemRepository } from '@/db/repositories/item-repository';
import * as schema from '@/db/schema';

// 실제 마이그레이션 SQL로 메모리 DB를 만들어, 스키마와 리포지토리를 함께 검증한다.
function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: './drizzle' });

  let idSeq = 0;
  let clock = new Date('2026-11-16T09:00:00Z').getTime();
  const repo = createItemRepository(db, {
    newId: () => `id-${++idSeq}`,
    now: () => new Date((clock += 1000)),
  });
  return { sqlite, db, repo };
}

describe('ItemRepository', () => {
  let repo: ItemRepository;
  let ctx: ReturnType<typeof setup>;

  beforeEach(() => {
    ctx = setup();
    repo = ctx.repo;
  });

  it('할 일을 만들고 다시 읽는다', async () => {
    const dueAt = new Date('2026-11-20T14:59:00Z');
    const created = await repo.createTask({
      title: '  보고서 초안  ',
      startAt: null,
      dueAt,
      priority: 'high',
    });

    expect(created).toMatchObject({
      id: 'id-1',
      type: 'task',
      title: '보고서 초안',
      calendarId: null,
      status: 'todo',
      priority: 'high',
    });

    const loaded = await repo.get(created.id);
    expect(loaded).toEqual(created);
    expect(loaded?.dueAt?.getTime()).toBe(dueAt.getTime());
    expect(await repo.list()).toHaveLength(1);
  });

  it('빈 제목은 거부한다', async () => {
    await expect(
      repo.createTask({ title: '   ', startAt: null, dueAt: null, priority: 'mid' }),
    ).rejects.toThrow();
    expect(await repo.list()).toHaveLength(0);
  });

  it('할 일을 수정하면 updatedAt이 바뀌고 createdAt은 유지된다', async () => {
    const created = await repo.createTask({
      title: '장보기',
      startAt: null,
      dueAt: null,
      priority: 'low',
    });
    const startAt = new Date('2026-11-17T01:00:00Z');
    const updated = await repo.updateTask(created.id, {
      title: '장보기 (마트)',
      startAt,
      dueAt: null,
      priority: 'mid',
    });

    expect(updated).toMatchObject({ title: '장보기 (마트)', priority: 'mid', startAt });
    expect(updated?.createdAt).toEqual(created.createdAt);
    expect(updated!.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });

  it('없는 항목을 수정하면 null을 돌려준다', async () => {
    const result = await repo.updateTask('missing', {
      title: 'x',
      startAt: null,
      dueAt: null,
      priority: 'mid',
    });
    expect(result).toBeNull();
  });

  it('완료 체크와 해제', async () => {
    const { id } = await repo.createTask({
      title: '운동',
      startAt: null,
      dueAt: null,
      priority: 'mid',
    });

    await repo.setDone(id, true);
    expect((await repo.get(id))?.status).toBe('done');

    await repo.setDone(id, false);
    expect((await repo.get(id))?.status).toBe('todo');
  });

  it('삭제', async () => {
    const a = await repo.createTask({ title: 'A', startAt: null, dueAt: null, priority: 'mid' });
    const b = await repo.createTask({ title: 'B', startAt: null, dueAt: null, priority: 'mid' });

    await repo.delete(a.id);

    expect(await repo.get(a.id)).toBeNull();
    expect((await repo.list()).map((i) => i.id)).toEqual([b.id]);
  });

  it('계정을 지우면 그 계정의 캘린더와 일정 캐시가 함께 지워진다', async () => {
    const { sqlite } = ctx;
    sqlite
      .prepare(`INSERT INTO accounts (id, provider, email) VALUES ('acc', 'google', 'a@example.com')`)
      .run();
    sqlite
      .prepare(
        `INSERT INTO calendars (id, account_id, external_id, name) VALUES ('cal', 'acc', 'ext', '개인')`,
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO items (id, type, calendar_id, title, created_at, updated_at) VALUES ('ev', 'event', 'cal', '회의', 0, 0)`,
      )
      .run();
    const task = await repo.createTask({ title: '할 일', startAt: null, dueAt: null, priority: 'mid' });

    sqlite.prepare(`DELETE FROM accounts WHERE id = 'acc'`).run();

    expect((await repo.list()).map((i) => i.id)).toEqual([task.id]);
  });
});
