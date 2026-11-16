import { describe, expect, it } from 'vitest';

import { endOfDay, nextFullHour } from '@/core/dates';
import type { Item } from '@/core/models';
import { isOverdue, sortItems } from '@/core/sort';

function item(overrides: Partial<Item> & { id: string }): Item {
  return {
    type: 'task',
    calendarId: null,
    externalId: null,
    title: overrides.id,
    startAt: null,
    endAt: null,
    dueAt: null,
    priority: 'mid',
    status: 'todo',
    notes: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

const d = (iso: string) => new Date(iso);

describe('sortItems', () => {
  it('미완료가 먼저, 기준 시각이 이른 순, 날짜 없는 항목은 뒤', () => {
    const sorted = sortItems([
      item({ id: 'no-date' }),
      item({ id: 'done', status: 'done', dueAt: d('2026-11-01T00:00:00Z') }),
      item({ id: 'later', dueAt: d('2026-11-20T00:00:00Z') }),
      item({ id: 'sooner', startAt: d('2026-11-18T00:00:00Z') }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['sooner', 'later', 'no-date', 'done']);
  });

  it('마감 기한이 날짜보다 우선한다', () => {
    const sorted = sortItems([
      item({ id: 'a', startAt: d('2026-11-10T00:00:00Z'), dueAt: d('2026-11-30T00:00:00Z') }),
      item({ id: 'b', startAt: d('2026-11-20T00:00:00Z') }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['b', 'a']);
  });

  it('기준 시각이 같으면 중요도 높은 순, 그다음 먼저 만든 순', () => {
    const sorted = sortItems([
      item({ id: 'low', priority: 'low' }),
      item({ id: 'mid-new', priority: 'mid', createdAt: new Date(2000) }),
      item({ id: 'high', priority: 'high' }),
      item({ id: 'mid-old', priority: 'mid', createdAt: new Date(1000) }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['high', 'mid-old', 'mid-new', 'low']);
  });

  it('완료 항목은 최근에 완료한 순', () => {
    const sorted = sortItems([
      item({ id: 'old', status: 'done', updatedAt: new Date(1000) }),
      item({ id: 'new', status: 'done', updatedAt: new Date(2000) }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['new', 'old']);
  });

  it('입력 배열을 바꾸지 않는다', () => {
    const input = [item({ id: 'b', dueAt: d('2026-11-20T00:00:00Z') }), item({ id: 'a', dueAt: d('2026-11-10T00:00:00Z') })];
    sortItems(input);
    expect(input.map((i) => i.id)).toEqual(['b', 'a']);
  });
});

describe('isOverdue', () => {
  const now = d('2026-11-16T12:00:00Z');

  it('마감이 지난 미완료 항목만 해당한다', () => {
    expect(isOverdue(item({ id: 'x', dueAt: d('2026-11-16T11:59:00Z') }), now)).toBe(true);
    expect(isOverdue(item({ id: 'x', dueAt: d('2026-11-16T12:01:00Z') }), now)).toBe(false);
    expect(isOverdue(item({ id: 'x', dueAt: d('2026-11-01T00:00:00Z'), status: 'done' }), now)).toBe(false);
    expect(isOverdue(item({ id: 'x' }), now)).toBe(false);
  });
});

describe('날짜 기본값', () => {
  it('nextFullHour는 다음 정시', () => {
    const result = nextFullHour(new Date(2026, 10, 16, 14, 25, 30));
    expect(result).toEqual(new Date(2026, 10, 16, 15, 0, 0));
  });

  it('nextFullHour는 자정을 넘어간다', () => {
    const result = nextFullHour(new Date(2026, 10, 16, 23, 10));
    expect(result).toEqual(new Date(2026, 10, 17, 0, 0, 0));
  });

  it('endOfDay는 그날 23:59', () => {
    const result = endOfDay(new Date(2026, 10, 16, 8, 0));
    expect(result).toEqual(new Date(2026, 10, 16, 23, 59, 0));
  });
});
