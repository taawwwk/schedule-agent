import { describe, expect, it } from 'vitest';

import {
  addMonths,
  dayKeysOf,
  groupByDay,
  listViewItems,
  monthGrid,
  sortDayItems,
  visibleItems,
} from '@/core/agenda';
import type { Calendar } from '@/core/models';

import { makeItem } from './helpers';

// 로컬 시간대에 상관없이 같은 결과가 나오도록, 시각 있는 항목은 로컬 시각으로 만든다.
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

const calendar = (id: string, visible: boolean): Calendar => ({
  id,
  accountId: 'acc',
  externalId: id,
  name: id,
  color: null,
  visible,
  isDefault: false,
  readOnly: false,
  syncToken: null,
  fullSyncedAt: null,
});

describe('visibleItems', () => {
  it('표시를 끈 캘린더의 일정만 걸러낸다', () => {
    const calendars = new Map([
      ['shown', calendar('shown', true)],
      ['hidden', calendar('hidden', false)],
    ]);
    const items = [
      makeItem({ id: 'task' }),
      makeItem({ id: 'a', type: 'event', calendarId: 'shown' }),
      makeItem({ id: 'b', type: 'event', calendarId: 'hidden' }),
      makeItem({ id: 'c', type: 'event', calendarId: 'unknown' }),
    ];
    expect(visibleItems(items, calendars).map((i) => i.id)).toEqual(['task', 'a']);
  });
});

describe('dayKeysOf', () => {
  it('할 일은 마감일(없으면 날짜)에 놓인다. 날짜가 없으면 캘린더에 없다', () => {
    expect(dayKeysOf(makeItem({ id: 't', dueAt: local(2026, 11, 20, 23, 59) }))).toEqual(['2026-11-20']);
    expect(
      dayKeysOf(makeItem({ id: 't', startAt: local(2026, 11, 18, 9), dueAt: local(2026, 11, 20, 9) })),
    ).toEqual(['2026-11-20']);
    expect(dayKeysOf(makeItem({ id: 't', startAt: local(2026, 11, 18, 9) }))).toEqual(['2026-11-18']);
    expect(dayKeysOf(makeItem({ id: 't' }))).toEqual([]);
  });

  it('시각 있는 일정은 걸쳐 있는 모든 날에 놓인다', () => {
    const event = makeItem({
      id: 'e',
      type: 'event',
      startAt: local(2026, 11, 30, 22),
      endAt: local(2026, 12, 2, 1),
    });
    expect(dayKeysOf(event)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
  });

  it('자정에 끝나는 일정은 다음 날에 놓이지 않는다', () => {
    const event = makeItem({
      id: 'e',
      type: 'event',
      startAt: local(2026, 11, 17, 22),
      endAt: local(2026, 11, 18, 0),
    });
    expect(dayKeysOf(event)).toEqual(['2026-11-17']);
  });

  it('길이가 0인 일정도 시작한 날에 놓인다', () => {
    const at = local(2026, 11, 17, 10);
    expect(dayKeysOf(makeItem({ id: 'e', type: 'event', startAt: at, endAt: at }))).toEqual([
      '2026-11-17',
    ]);
  });

  it('종일 일정은 UTC 날짜로 해석하고, 끝 날짜는 포함하지 않는다', () => {
    const event = makeItem({
      id: 'e',
      type: 'event',
      allDay: true,
      startAt: utc('2026-11-18'),
      endAt: utc('2026-11-20'),
    });
    expect(dayKeysOf(event)).toEqual(['2026-11-18', '2026-11-19']);
  });
});

describe('groupByDay / sortDayItems', () => {
  it('날짜별로 묶는다', () => {
    const a = makeItem({ id: 'a', dueAt: local(2026, 11, 20, 9) });
    const b = makeItem({
      id: 'b',
      type: 'event',
      allDay: true,
      startAt: utc('2026-11-20'),
      endAt: utc('2026-11-22'),
    });
    const byDay = groupByDay([a, b, makeItem({ id: 'no-date' })]);
    expect([...byDay.keys()].sort()).toEqual(['2026-11-20', '2026-11-21']);
    expect(byDay.get('2026-11-20')?.map((i) => i.id)).toEqual(['a', 'b']);
  });

  it('하루 안에서는 종일 일정, 이른 시각 순, 완료한 항목 순', () => {
    const sorted = sortDayItems([
      makeItem({ id: 'done', status: 'done', dueAt: local(2026, 11, 20, 8) }),
      makeItem({ id: 'afternoon', type: 'event', startAt: local(2026, 11, 20, 15) }),
      makeItem({ id: 'task-noon', dueAt: local(2026, 11, 20, 12) }),
      makeItem({ id: 'allday', type: 'event', allDay: true, startAt: utc('2026-11-20') }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['allday', 'task-noon', 'afternoon', 'done']);
  });
});

describe('listViewItems', () => {
  const now = local(2026, 11, 16, 12);

  it('할 일은 모두, 일정은 아직 안 끝났고 2주 안에 시작하는 것만 보여준다', () => {
    const items = [
      makeItem({ id: 'task-no-date' }),
      makeItem({ id: 'past', type: 'event', startAt: local(2026, 11, 16, 9), endAt: local(2026, 11, 16, 10) }),
      makeItem({ id: 'ongoing', type: 'event', startAt: local(2026, 11, 16, 11), endAt: local(2026, 11, 16, 13) }),
      makeItem({ id: 'soon', type: 'event', startAt: local(2026, 11, 20, 9), endAt: local(2026, 11, 20, 10) }),
      makeItem({ id: 'far', type: 'event', startAt: local(2026, 12, 25, 9), endAt: local(2026, 12, 25, 10) }),
      makeItem({ id: 'task-due', dueAt: local(2026, 11, 18, 18) }),
    ];
    expect(listViewItems(items, now).map((i) => i.id)).toEqual([
      'ongoing',
      'task-due',
      'soon',
      'task-no-date',
    ]);
  });

  it('오늘의 종일 일정은 하루가 끝날 때까지 보이고, 그날 일정 중 맨 앞에 온다', () => {
    const items = [
      makeItem({ id: 'evening', type: 'event', startAt: local(2026, 11, 16, 19), endAt: local(2026, 11, 16, 20) }),
      makeItem({ id: 'today-allday', type: 'event', allDay: true, startAt: utc('2026-11-16'), endAt: utc('2026-11-17') }),
      makeItem({ id: 'yesterday-allday', type: 'event', allDay: true, startAt: utc('2026-11-15'), endAt: utc('2026-11-16') }),
    ];
    const shown = listViewItems(items, now);
    expect(shown.map((i) => i.id)).toEqual(['today-allday', 'evening']);
    // 원래 객체를 그대로 돌려준다(정렬용으로 바꾼 값이 새어 나오지 않는다).
    expect(shown[0]).toBe(items[1]);
  });
});

describe('monthGrid', () => {
  it('2026년 11월: 일요일 시작, 5주', () => {
    const weeks = monthGrid(2026, 11);
    expect(weeks).toHaveLength(5);
    expect(weeks[0].map((c) => c.day)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(weeks[4].map((c) => c.day)).toEqual([29, 30, 1, 2, 3, 4, 5]);
    expect(weeks[4][2]).toEqual({ key: '2026-12-01', day: 1, inMonth: false });
    expect(weeks[0][0]).toEqual({ key: '2026-11-01', day: 1, inMonth: true });
  });

  it('월요일 시작이면 앞 달의 날짜로 채운다', () => {
    const weeks = monthGrid(2026, 11, 1);
    expect(weeks[0].map((c) => c.day)).toEqual([26, 27, 28, 29, 30, 31, 1]);
    expect(weeks[0][0]).toEqual({ key: '2026-10-26', day: 26, inMonth: false });
    expect(weeks).toHaveLength(6);
  });

  it('4주로 딱 떨어지는 달과 6주가 필요한 달', () => {
    expect(monthGrid(2026, 2)).toHaveLength(4); // 2026-02-01은 일요일, 28일
    expect(monthGrid(2026, 8)).toHaveLength(6); // 2026-08-01은 토요일, 31일
  });

  it('addMonths는 해를 넘긴다', () => {
    expect(addMonths(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });
});
