import { beforeEach, describe, expect, it } from 'vitest';

import {
  AuthExpiredError,
  EventConflictError,
  EventGoneError,
  RemoteWriteRejectedError,
  SyncTokenExpiredError,
  type CalendarProvider,
  type EventChanges,
  type EventTarget,
  type RemoteCalendar,
  type RemoteEvent,
} from '@/core/calendar-provider';
import type { Account, EventDraft } from '@/core/models';
import { createEventEditor, type EventEditor } from '@/sync/event-editor';
import { createSyncController } from '@/sync/sync-controller';
import {
  FULL_SYNC_INTERVAL_MS,
  syncAccount,
  syncAllAccounts,
  type SyncDeps,
  type SyncNotice,
} from '@/sync/sync-engine';

import { createTestDatabase } from './helpers';

const event = (externalId: string, title = externalId, extra: Partial<RemoteEvent> = {}): RemoteEvent => ({
  externalId,
  title,
  startAt: new Date('2026-11-17T01:00:00Z'),
  endAt: new Date('2026-11-17T02:00:00Z'),
  allDay: false,
  recurringEventId: null,
  etag: `etag-${externalId}`,
  ...extra,
});

const draft = (title: string): EventDraft => ({
  title,
  startAt: new Date('2026-11-18T03:00:00Z'),
  endAt: new Date('2026-11-18T04:00:00Z'),
  allDay: false,
});

/** 호출 기록을 남기는 가짜 제공자. 응답과 실패는 테스트가 바꿔 끼운다. */
function fakeProvider() {
  const calls: string[] = [];
  const writes: { op: string; target?: EventTarget; draft?: EventDraft; key?: string }[] = [];
  const state = {
    calendars: [
      { externalId: 'cal-a', name: '개인', color: '#111111', readOnly: false },
    ] as RemoteCalendar[],
    all: { upserted: [], deletedExternalIds: [], nextSyncToken: 'token-1' } as EventChanges,
    changes: { upserted: [], deletedExternalIds: [], nextSyncToken: 'token-2' } as EventChanges,
    changesError: null as Error | null,
    listError: null as Error | null,
    /** 다음 쓰기 요청들이 차례로 던질 오류. null은 성공. */
    writeErrors: [] as (Error | null)[],
    seriesEtag: undefined as string | null | undefined,
  };
  const failIfQueued = () => {
    const error = state.writeErrors.shift();
    if (error) throw error;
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
    async createEvent(calendarExternalId, eventDraft, key) {
      calls.push(`create:${calendarExternalId}`);
      writes.push({ op: 'create', draft: eventDraft, key });
      failIfQueued();
      return { externalId: `new-${writes.length}`, etag: 'etag-new' };
    },
    async updateEvent(calendarExternalId, target, eventDraft) {
      calls.push(`update:${target.externalId}`);
      writes.push({ op: 'update', target, draft: eventDraft });
      failIfQueued();
      return {
        externalId: target.externalId,
        etag: 'etag-updated',
        ...(state.seriesEtag !== undefined ? { seriesEtag: state.seriesEtag } : {}),
      };
    },
    async deleteEvent(calendarExternalId, target) {
      calls.push(`delete:${target.externalId}`);
      writes.push({ op: 'delete', target });
      failIfQueued();
      return state.seriesEtag !== undefined ? { seriesEtag: state.seriesEtag } : {};
    },
  };
  return { provider, calls, writes, state };
}

describe('동기화 엔진', () => {
  let ctx: ReturnType<typeof createTestDatabase>;
  let fake: ReturnType<typeof fakeProvider>;
  let deps: SyncDeps;
  let account: Account;
  let notices: SyncNotice[];

  const titles = async () => (await ctx.items.list()).map((item) => item.title).sort();
  const calendar = async () => (await ctx.calendars.listByAccount(account.id))[0];
  const itemByTitle = async (title: string) =>
    (await ctx.items.list()).find((item) => item.title === title)!;

  beforeEach(async () => {
    ctx = createTestDatabase();
    fake = fakeProvider();
    notices = [];
    deps = {
      accounts: ctx.accounts,
      calendars: ctx.calendars,
      items: ctx.items,
      pending: ctx.pending,
      providerFor: () => fake.provider,
      now: () => new Date(ctx.clock.now),
      onNotice: (notice) => notices.push(notice),
    };
    account = await ctx.accounts.create('google', 'me@example.com');
  });

  describe('가져오기', () => {
    it('첫 동기화는 캘린더를 만들고 전체를 가져온 뒤 토큰을 저장한다', async () => {
      fake.state.all.upserted = [event('e1', '회의'), event('e2', '점심')];

      const result = await syncAccount(deps, account);

      expect(result).toEqual({ accountId: account.id, ok: true });
      expect(fake.calls).toEqual(['list', 'all:cal-a']);
      expect(await titles()).toEqual(['점심', '회의']);

      expect(await calendar()).toMatchObject({
        name: '개인',
        syncToken: 'token-1',
        visible: true,
        readOnly: false,
      });
      expect((await calendar()).fullSyncedAt).not.toBeNull();
      expect((await ctx.accounts.get(account.id))?.lastSyncedAt).not.toBeNull();
      expect((await itemByTitle('회의')).etag).toBe('etag-e1');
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
      expect((await calendar()).syncToken).toBe('token-2');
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
      expect((await calendar()).syncToken).toBe('token-9');
    });

    it('마지막 전체 동기화가 오래되었으면 토큰이 있어도 전체를 다시 가져온다', async () => {
      await syncAccount(deps, account);
      ctx.clock.now += FULL_SYNC_INTERVAL_MS;
      fake.calls.length = 0;

      await syncAccount(deps, account);

      expect(fake.calls).toEqual(['list', 'all:cal-a']);
    });

    it('표시를 끈 캘린더는 가져오지 않고, 설정은 다음 동기화에도 유지된다', async () => {
      fake.state.calendars.push({ externalId: 'cal-b', name: '업무', color: null, readOnly: true });
      await syncAccount(deps, account);
      const work = (await ctx.calendars.listByAccount(account.id)).find((c) => c.name === '업무')!;
      expect(work.readOnly).toBe(true);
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
  });

  describe('앱에서 한 변경을 원본에 반영', () => {
    let editor: EventEditor;
    let calendarId: string;

    // 일정 e1, e2가 캐시에 있는 상태에서 시작한다.
    beforeEach(async () => {
      editor = createEventEditor({ items: ctx.items, pending: ctx.pending });
      fake.state.all.upserted = [event('e1', '회의'), event('e2', '점심')];
      await syncAccount(deps, account);
      calendarId = (await calendar()).id;
      fake.calls.length = 0;
    });

    it('새 일정: 화면에 바로 보이고, 동기화하면 원본에 만들어져 외부 ID와 버전을 받는다', async () => {
      const created = await editor.createEvent(calendarId, draft('치과'));
      expect(created).toMatchObject({ title: '치과', externalId: null, etag: null, type: 'event' });
      expect(await ctx.pending.list()).toHaveLength(1);

      await syncAccount(deps, account);

      expect(fake.calls).toEqual(['list', 'create:cal-a', 'changes:cal-a:token-1']);
      expect(fake.writes[0]).toMatchObject({ op: 'create', draft: { title: '치과' } });
      expect(await ctx.items.get(created.id)).toMatchObject({
        externalId: 'new-1',
        etag: 'etag-new',
      });
      expect(await ctx.pending.list()).toEqual([]);
      expect(notices).toEqual([]);
    });

    it('방금 만든 일정이 이어지는 가져오기에 다시 들어와도 중복되지 않는다', async () => {
      const created = await editor.createEvent(calendarId, draft('치과'));
      fake.state.changes.upserted = [event('new-1', '치과', { etag: 'etag-server' })];

      await syncAccount(deps, account);

      const matching = (await ctx.items.list()).filter((item) => item.title === '치과');
      expect(matching).toHaveLength(1);
      expect(matching[0]).toMatchObject({ id: created.id, etag: 'etag-server' });
    });

    it('수정: 고치기 시작할 때의 버전을 기준으로 보내고, 새 버전을 받는다', async () => {
      const item = await itemByTitle('회의');
      await editor.updateEvent(item.id, draft('회의 (연기)'));
      expect((await ctx.items.get(item.id))?.title).toBe('회의 (연기)');

      await syncAccount(deps, account);

      expect(fake.writes).toEqual([
        {
          op: 'update',
          target: { externalId: 'e1', recurringEventId: null, etag: 'etag-e1' },
          draft: draft('회의 (연기)'),
        },
      ]);
      expect((await ctx.items.get(item.id))?.etag).toBe('etag-updated');
      expect(await ctx.pending.list()).toEqual([]);
    });

    it('삭제: 화면에서 바로 사라지고, 동기화하면 원본에서 지운다', async () => {
      const item = await itemByTitle('점심');
      await editor.deleteEvent(item.id);
      expect(await titles()).toEqual(['회의']);

      await syncAccount(deps, account);

      expect(fake.writes).toEqual([
        { op: 'delete', target: { externalId: 'e2', recurringEventId: null, etag: 'etag-e2' } },
      ]);
      expect(await ctx.pending.list()).toEqual([]);
    });

    it('반영되기 전에 여러 번 고치면 마지막 내용으로 한 번만 보낸다', async () => {
      const created = await editor.createEvent(calendarId, draft('초안'));
      await editor.updateEvent(created.id, draft('수정 1'));
      await editor.updateEvent(created.id, draft('수정 2'));
      const existing = await itemByTitle('회의');
      await editor.updateEvent(existing.id, draft('회의 A'));
      await editor.updateEvent(existing.id, draft('회의 B'));

      await syncAccount(deps, account);

      expect(fake.writes.map((w) => [w.op, w.draft?.title])).toEqual([
        ['create', '수정 2'],
        ['update', '회의 B'],
      ]);
      // 기준 버전은 처음 고칠 때의 것이다.
      expect(fake.writes[1].target?.etag).toBe('etag-e1');
    });

    it('만들고 반영되기 전에 지우면 아무것도 보내지 않는다', async () => {
      const created = await editor.createEvent(calendarId, draft('취소할 일정'));
      await editor.deleteEvent(created.id);

      await syncAccount(deps, account);

      expect(fake.writes).toEqual([]);
      expect(await titles()).toEqual(['점심', '회의']);
    });

    it('고친 뒤 반영되기 전에 지우면 지우기만 보낸다', async () => {
      const item = await itemByTitle('회의');
      await editor.updateEvent(item.id, draft('회의 (연기)'));
      await editor.deleteEvent(item.id);

      await syncAccount(deps, account);

      expect(fake.writes).toEqual([
        { op: 'delete', target: { externalId: 'e1', recurringEventId: null, etag: 'etag-e1' } },
      ]);
    });

    it('오프라인: 변경은 큐에 남고 화면에는 유지되며, 다음 동기화 때 반영된다', async () => {
      const item = await itemByTitle('회의');
      await editor.updateEvent(item.id, draft('회의 (연기)'));
      fake.state.listError = new Error('network down');

      expect((await syncAccount(deps, account)).ok).toBe(false);
      expect(await ctx.pending.list()).toHaveLength(1);
      expect((await ctx.items.get(item.id))?.title).toBe('회의 (연기)');

      fake.state.listError = null;
      expect((await syncAccount(deps, account)).ok).toBe(true);
      expect(fake.writes).toHaveLength(1);
      expect(await ctx.pending.list()).toEqual([]);
    });

    it('반영 중 일시적 오류: 변경을 남기고, 화면의 내용이 옛 값으로 덮이지 않게 가져오기를 건너뛴다', async () => {
      const item = await itemByTitle('회의');
      await editor.updateEvent(item.id, draft('회의 (연기)'));
      fake.state.writeErrors = [new Error('503')];
      // 가져오기를 했다면 옛 제목으로 덮였을 것이다.
      fake.state.changes.upserted = [event('e1', '회의')];

      const result = await syncAccount(deps, account);

      expect(result).toMatchObject({ ok: false, reason: 'other' });
      expect(fake.calls).toEqual(['list', 'update:e1']);
      expect((await ctx.items.get(item.id))?.title).toBe('회의 (연기)');
      const [queued] = await ctx.pending.list();
      expect(queued).toMatchObject({ kind: 'update', lastError: '503' });
      expect(notices).toEqual([]);
    });

    it('충돌: 원본의 최신 값을 따르고 사용자에게 알린다', async () => {
      const item = await itemByTitle('회의');
      await editor.updateEvent(item.id, draft('회의 (내가 고침)'));
      fake.state.writeErrors = [new EventConflictError()];
      fake.state.all = {
        upserted: [event('e1', '회의 (다른 곳에서 고침)', { etag: 'etag-remote' }), event('e2', '점심')],
        deletedExternalIds: [],
        nextSyncToken: 'token-3',
      };

      const result = await syncAccount(deps, account);

      expect(result.ok).toBe(true);
      // 버린 변경을 되돌리려고 증분이 아니라 전체를 가져온다.
      expect(fake.calls).toEqual(['list', 'update:e1', 'all:cal-a']);
      expect(await ctx.items.get(item.id)).toMatchObject({
        title: '회의 (다른 곳에서 고침)',
        etag: 'etag-remote',
      });
      expect(await ctx.pending.list()).toEqual([]);
      expect(notices).toEqual([
        { kind: 'conflict', changeKind: 'update', title: '회의 (내가 고침)' },
      ]);
    });

    it('삭제가 충돌하면 원본의 일정이 되살아난다', async () => {
      const item = await itemByTitle('점심');
      await editor.deleteEvent(item.id);
      fake.state.writeErrors = [new EventConflictError()];
      fake.state.all.upserted = [event('e1', '회의'), event('e2', '점심 (시간 변경)')];

      await syncAccount(deps, account);

      expect(await titles()).toEqual(['점심 (시간 변경)', '회의']);
      expect(notices).toEqual([{ kind: 'conflict', changeKind: 'delete', title: '점심' }]);
    });

    it('고치려던 일정이 원본에서 이미 지워졌으면 캐시에서도 지우고 알린다', async () => {
      const item = await itemByTitle('회의');
      await editor.updateEvent(item.id, draft('회의 (연기)'));
      fake.state.writeErrors = [new EventGoneError()];
      fake.state.all.upserted = [event('e2', '점심')];

      await syncAccount(deps, account);

      expect(await titles()).toEqual(['점심']);
      expect(notices).toEqual([{ kind: 'gone', changeKind: 'update', title: '회의 (연기)' }]);
    });

    it('지우려던 일정이 이미 없으면 조용히 넘어간다', async () => {
      const item = await itemByTitle('점심');
      await editor.deleteEvent(item.id);
      fake.state.writeErrors = [new EventGoneError()];
      fake.state.all.upserted = [event('e1', '회의')];

      await syncAccount(deps, account);

      expect(await titles()).toEqual(['회의']);
      expect(notices).toEqual([]);
    });

    it('서버가 거부한 새 일정은 화면에서 지우고 알린다', async () => {
      await editor.createEvent(calendarId, draft('권한 없는 캘린더'));
      fake.state.writeErrors = [new RemoteWriteRejectedError('403')];

      const result = await syncAccount(deps, account);

      expect(result.ok).toBe(true);
      expect(await titles()).toEqual(['점심', '회의']);
      expect(notices).toEqual([
        { kind: 'rejected', changeKind: 'create', title: '권한 없는 캘린더' },
      ]);
    });

    it('만들기를 다시 시도했는데 이미 만들어져 있었으면: 같은 키로 보내고, 중복 없이 조용히 정리한다', async () => {
      const created = await editor.createEvent(calendarId, draft('치과'));
      // 첫 시도: 서버에는 만들어졌지만 응답을 받지 못했다.
      fake.state.writeErrors = [new Error('timeout')];
      await syncAccount(deps, account);
      // 다시 시도: 서버가 "이미 있다"고 답한다. 전체 가져오기에 그 일정이 들어 있다.
      fake.state.writeErrors = [new EventConflictError()];
      fake.state.all.upserted = [event('e1', '회의'), event('e2', '점심'), event('srv-1', '치과')];
      await syncAccount(deps, account);

      expect(fake.writes[0].key).toBe(fake.writes[1].key);
      expect(await titles()).toEqual(['점심', '치과', '회의']);
      expect(await ctx.items.get(created.id)).toBeNull();
      expect(notices).toEqual([]);
    });

    it('한 변경이 버려져도 뒤따르는 변경은 계속 반영한다', async () => {
      await editor.updateEvent((await itemByTitle('회의')).id, draft('회의 A'));
      await editor.updateEvent((await itemByTitle('점심')).id, draft('점심 B'));
      fake.state.writeErrors = [new EventConflictError(), null];

      await syncAccount(deps, account);

      expect(fake.writes.map((w) => w.target?.externalId)).toEqual(['e1', 'e2']);
      expect(await ctx.pending.list()).toEqual([]);
      expect(notices).toHaveLength(1);
    });

    it('표시를 끈 캘린더의 변경도 반영하고, 버려진 변경이 있으면 다시 켤 때 전체를 가져온다', async () => {
      await editor.updateEvent((await itemByTitle('회의')).id, draft('회의 A'));
      await ctx.calendars.setVisible(calendarId, false);
      fake.state.writeErrors = [new EventConflictError()];

      await syncAccount(deps, account);

      expect(fake.calls).toEqual(['list', 'update:e1']);
      expect((await calendar()).syncToken).toBeNull();
    });

    describe('반복 일정의 버전을 회차들이 함께 쓰는 제공자(CalDAV)', () => {
      const instance = (n: number) =>
        event(`series.ics#${n}`, `회차 ${n}`, { recurringEventId: 'series.ics', etag: 'etag-old' });

      beforeEach(async () => {
        fake.state.changes = {
          upserted: [instance(1), instance(2), instance(3)],
          deletedExternalIds: [],
          nextSyncToken: 'token-2',
        };
        await syncAccount(deps, account);
        fake.state.changes = { upserted: [], deletedExternalIds: [], nextSyncToken: 'token-3' };
        fake.state.seriesEtag = 'etag-after-first';
      });

      it('한 회차를 고치면, 같은 반복 일정의 대기 중인 변경과 다른 회차의 기준 버전도 새 버전이 된다', async () => {
        await editor.updateEvent((await itemByTitle('회차 1')).id, draft('회차 1 수정'));
        await editor.updateEvent((await itemByTitle('회차 2')).id, draft('회차 2 수정'));

        await syncAccount(deps, account);

        // 두 번째 변경이 옛 버전을 기준으로 보냈다면 서버가 충돌로 거절했을 것이다.
        expect(fake.writes.map((w) => w.target?.etag)).toEqual(['etag-old', 'etag-after-first']);
        expect((await itemByTitle('회차 3')).etag).toBe('etag-after-first');
        expect(notices).toEqual([]);
      });

      it('한 회차를 지운 뒤에도 마찬가지다', async () => {
        await editor.deleteEvent((await itemByTitle('회차 1')).id);
        await editor.updateEvent((await itemByTitle('회차 2')).id, draft('회차 2 수정'));

        await syncAccount(deps, account);

        expect(fake.writes.map((w) => [w.op, w.target?.etag])).toEqual([
          ['delete', 'etag-old'],
          ['update', 'etag-after-first'],
        ]);
      });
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
        notices: [],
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

    it('버려진 변경에 대한 알림을 모아 두고, 사용자가 확인하면 비운다', async () => {
      const controller = createSyncController(deps);
      await controller.syncNow();
      const editor = createEventEditor({ items: ctx.items, pending: ctx.pending });
      await editor.createEvent((await calendar()).id, draft('거부될 일정'));
      fake.state.writeErrors = [new RemoteWriteRejectedError('403')];

      await controller.syncNow();

      expect(controller.getState().notices).toEqual([
        { kind: 'rejected', changeKind: 'create', title: '거부될 일정' },
      ]);
      controller.dismissNotices();
      expect(controller.getState().notices).toEqual([]);
    });
  });
});
