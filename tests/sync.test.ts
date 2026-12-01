import { beforeEach, describe, expect, it } from 'vitest';

import {
  AuthExpiredError,
  SyncTokenExpiredError,
  type CalendarProvider,
  type EventChanges,
  type RemoteCalendar,
  type RemoteEvent,
} from '@/core/calendar-provider';
import type { Account } from '@/core/models';
import { createSyncController } from '@/sync/sync-controller';
import { FULL_SYNC_INTERVAL_MS, syncAccount, syncAllAccounts, type SyncDeps } from '@/sync/sync-engine';

import { createTestDatabase } from './helpers';

const event = (externalId: string, title = externalId): RemoteEvent => ({
  externalId,
  title,
  startAt: new Date('2026-11-17T01:00:00Z'),
  endAt: new Date('2026-11-17T02:00:00Z'),
  allDay: false,
  recurringEventId: null,
});

/** 호출 기록을 남기는 가짜 제공자. 응답은 테스트가 바꿔 끼운다. */
function fakeProvider() {
  const calls: string[] = [];
  const state = {
    calendars: [{ externalId: 'cal-a', name: '개인', color: '#111111' }] as RemoteCalendar[],
    all: { upserted: [], deletedExternalIds: [], nextSyncToken: 'token-1' } as EventChanges,
    changes: { upserted: [], deletedExternalIds: [], nextSyncToken: 'token-2' } as EventChanges,
    changesError: null as Error | null,
    listError: null as Error | null,
  };
  const provider: CalendarProvider = {
    async listCalendars() {
      calls.push('list');
      if (state.listError) throw state.listError;
      return state.calendars;
    },
    async fetchAllEvents(calendarExternalId) {
      calls.push(`all:${calendarExternalId}`);
      return state.all;
    },
    async fetchEventChanges(calendarExternalId, syncToken) {
      calls.push(`changes:${calendarExternalId}:${syncToken}`);
      if (state.changesError) throw state.changesError;
      return state.changes;
    },
  };
  return { provider, calls, state };
}

describe('동기화 엔진', () => {
  let ctx: ReturnType<typeof createTestDatabase>;
  let fake: ReturnType<typeof fakeProvider>;
  let deps: SyncDeps;
  let account: Account;

  const titles = async () => (await ctx.items.list()).map((item) => item.title).sort();

  beforeEach(async () => {
    ctx = createTestDatabase();
    fake = fakeProvider();
    deps = {
      accounts: ctx.accounts,
      calendars: ctx.calendars,
      items: ctx.items,
      providerFor: () => fake.provider,
      now: () => new Date(ctx.clock.now),
    };
    account = await ctx.accounts.create('google', 'me@example.com');
  });

  it('첫 동기화는 캘린더를 만들고 전체를 가져온 뒤 토큰을 저장한다', async () => {
    fake.state.all.upserted = [event('e1', '회의'), event('e2', '점심')];

    const result = await syncAccount(deps, account);

    expect(result).toEqual({ accountId: account.id, ok: true });
    expect(fake.calls).toEqual(['list', 'all:cal-a']);
    expect(await titles()).toEqual(['점심', '회의']);

    const [calendar] = await ctx.calendars.listByAccount(account.id);
    expect(calendar).toMatchObject({ name: '개인', syncToken: 'token-1', visible: true });
    expect(calendar.fullSyncedAt).not.toBeNull();
    expect((await ctx.accounts.get(account.id))?.lastSyncedAt).not.toBeNull();
  });

  it('두 번째부터는 증분으로 가져와 추가·수정·삭제를 반영한다', async () => {
    fake.state.all.upserted = [event('e1', '회의'), event('e2', '점심')];
    await syncAccount(deps, account);

    fake.state.changes = {
      upserted: [event('e1', '회의 (변경)'), event('e3', '새 일정')],
      deletedExternalIds: ['e2'],
      nextSyncToken: 'token-2',
    };
    fake.calls.length = 0;
    await syncAccount(deps, account);

    expect(fake.calls).toEqual(['list', 'changes:cal-a:token-1']);
    expect(await titles()).toEqual(['새 일정', '회의 (변경)']);
    expect((await ctx.calendars.listByAccount(account.id))[0].syncToken).toBe('token-2');
  });

  it('동기화해도 앱 전용 메타데이터(상태 등)는 유지된다', async () => {
    fake.state.all.upserted = [event('e1', '회의')];
    await syncAccount(deps, account);
    const [cached] = await ctx.items.list();
    await ctx.items.setDone(cached.id, true);

    fake.state.changes.upserted = [event('e1', '회의 (변경)')];
    await syncAccount(deps, account);

    const [after] = await ctx.items.list();
    expect(after).toMatchObject({ id: cached.id, title: '회의 (변경)', status: 'done' });
  });

  it('토큰이 만료되면 전체를 다시 가져오고, 원격에 없는 일정은 지운다', async () => {
    fake.state.all.upserted = [event('e1'), event('e2')];
    await syncAccount(deps, account);

    fake.state.changesError = new SyncTokenExpiredError();
    fake.state.all = { upserted: [event('e2')], deletedExternalIds: [], nextSyncToken: 'token-9' };
    fake.calls.length = 0;
    const result = await syncAccount(deps, account);

    expect(result.ok).toBe(true);
    expect(fake.calls).toEqual(['list', 'changes:cal-a:token-1', 'all:cal-a']);
    expect(await titles()).toEqual(['e2']);
    expect((await ctx.calendars.listByAccount(account.id))[0].syncToken).toBe('token-9');
  });

  it('마지막 전체 동기화가 오래되었으면 토큰이 있어도 전체를 다시 가져온다', async () => {
    await syncAccount(deps, account);
    ctx.clock.now += FULL_SYNC_INTERVAL_MS;
    fake.calls.length = 0;

    await syncAccount(deps, account);

    expect(fake.calls).toEqual(['list', 'all:cal-a']);
  });

  it('표시를 끈 캘린더는 가져오지 않고, 설정은 다음 동기화에도 유지된다', async () => {
    fake.state.calendars.push({ externalId: 'cal-b', name: '업무', color: null });
    await syncAccount(deps, account);
    const work = (await ctx.calendars.listByAccount(account.id)).find((c) => c.name === '업무')!;
    await ctx.calendars.setVisible(work.id, false);

    fake.calls.length = 0;
    await syncAccount(deps, account);

    expect(fake.calls).toEqual(['list', 'changes:cal-a:token-1']);
    expect((await ctx.calendars.get(work.id))?.visible).toBe(false);
  });

  it('원격에서 사라진 캘린더는 일정 캐시와 함께 지운다', async () => {
    fake.state.all.upserted = [event('e1')];
    await syncAccount(deps, account);

    fake.state.calendars = [];
    await syncAccount(deps, account);

    expect(await ctx.calendars.listByAccount(account.id)).toEqual([]);
    expect(await ctx.items.list()).toEqual([]);
  });

  it('할 일은 동기화의 영향을 받지 않는다', async () => {
    await ctx.items.createTask({ title: '내 할 일', startAt: null, dueAt: null, priority: 'mid' });
    fake.state.all.upserted = [event('e1')];
    await syncAccount(deps, account);
    fake.state.calendars = [];
    await syncAccount(deps, account);

    expect(await titles()).toEqual(['내 할 일']);
  });

  it('자격 증명이 만료되면 재연결이 필요하다고 알려주고, 다른 계정은 계속 동기화한다', async () => {
    const other = await ctx.accounts.create('google', 'other@example.com');
    const failing = fakeProvider();
    failing.state.listError = new AuthExpiredError();
    deps.providerFor = (a) => (a.id === account.id ? failing.provider : fake.provider);

    const results = await syncAllAccounts(deps);

    expect(results.find((r) => r.accountId === account.id)).toMatchObject({
      ok: false,
      reason: 'auth',
    });
    expect(results.find((r) => r.accountId === other.id)).toEqual({ accountId: other.id, ok: true });
    expect((await ctx.accounts.get(account.id))?.lastSyncedAt).toBeNull();
  });

  it('그 밖의 오류는 other로 분류한다', async () => {
    fake.state.listError = new Error('network down');
    expect(await syncAccount(deps, account)).toEqual({
      accountId: account.id,
      ok: false,
      reason: 'other',
      message: 'network down',
    });
  });

  describe('동기화 컨트롤러', () => {
    it('진행 상태를 알리고 계정별 결과를 남긴다', async () => {
      const controller = createSyncController(deps);
      const seen: boolean[] = [];
      controller.subscribe(() => seen.push(controller.getState().syncing));

      await controller.syncNow();

      expect(seen[0]).toBe(true);
      expect(controller.getState()).toEqual({
        syncing: false,
        results: { [account.id]: { accountId: account.id, ok: true } },
      });

      controller.forget(account.id);
      expect(controller.getState().results).toEqual({});
    });

    it('진행 중에 다시 요청하면 끝난 뒤 한 번 더 돈다', async () => {
      const controller = createSyncController(deps);

      const first = controller.syncNow();
      const second = controller.syncNow();
      await Promise.all([first, second]);

      expect(second).toBe(first);
      expect(fake.calls.filter((call) => call === 'list')).toHaveLength(2);
      expect(controller.getState().syncing).toBe(false);
    });
  });
});
