import type { Calendar, Item } from './models';
import { sortItems } from './sort';

/**
 * 목록 뷰와 캘린더 뷰가 쓰는 날짜 계산.
 * 날짜는 'YYYY-MM-DD' 문자열(dayKey)로 다룬다. 일반 항목은 기기 로컬 시간대의 날짜,
 * 종일 일정은 UTC 날짜를 쓴다(models.ts의 Item 설명 참고).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** 목록 뷰에 보여줄 일정의 범위: 지금부터 2주. */
export const LIST_EVENT_HORIZON_DAYS = 14;

/** 여러 날에 걸친 항목을 캘린더에 펼칠 때의 상한. 잘못된 데이터로 무한히 도는 것을 막는다. */
const MAX_SPAN_DAYS = 370;

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function localDayKey(date: Date): string {
  return dayKey(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

function utcDayKey(date: Date): string {
  return dayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** 표시를 끈 캘린더의 일정을 걸러낸다. 할 일은 항상 보인다. */
export function visibleItems<T extends Item>(
  items: readonly T[],
  calendarsById: ReadonlyMap<string, Calendar>,
): T[] {
  return items.filter(
    (item) => item.calendarId === null || calendarsById.get(item.calendarId)?.visible === true,
  );
}

/** 일정이 끝나는 시각. 종일 일정은 마지막 날이 로컬 시간대로 끝나는 때. */
function eventEnd(item: Item): Date | null {
  if (!item.endAt) return item.startAt;
  if (!item.allDay) return item.endAt;
  const end = item.endAt;
  return new Date(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
}

/** 목록에서 정렬 기준으로 쓸 일정 시작 시각. 종일 일정은 그날의 로컬 자정. */
function eventStart(item: Item): Date | null {
  if (!item.startAt || !item.allDay) return item.startAt;
  const start = item.startAt;
  return new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
}

/**
 * 목록 뷰에 보여줄 항목. 할 일은 전부, 일정은 아직 끝나지 않았고 2주 안에 시작하는 것만.
 * 정렬은 sortItems 규칙을 따른다.
 */
export function listViewItems<T extends Item>(items: readonly T[], now: Date): T[] {
  const horizon = now.getTime() + LIST_EVENT_HORIZON_DAYS * DAY_MS;
  const shown = items.filter((item) => {
    if (item.type === 'task') return true;
    const start = eventStart(item);
    const end = eventEnd(item);
    return start !== null && end !== null && end.getTime() > now.getTime() && start.getTime() < horizon;
  });
  // 종일 일정은 UTC 자정으로 저장되어 있으므로, 정렬할 때만 로컬 자정으로 바꿔서 비교한다.
  const keyed = shown.map((item) => ({
    ...item,
    startAt: item.type === 'event' ? eventStart(item) : item.startAt,
    source: item,
  }));
  return sortItems(keyed).map((entry) => entry.source);
}

/** 항목이 걸쳐 있는 날짜들. 날짜가 없는 할 일은 빈 배열. */
export function dayKeysOf(item: Item): string[] {
  if (item.type === 'task') {
    const date = item.dueAt ?? item.startAt;
    return date ? [localDayKey(date)] : [];
  }
  if (!item.startAt) return [];

  const keys: string[] = [];
  if (item.allDay) {
    // endAt은 마지막 날의 다음 날이다.
    const end = item.endAt ? item.endAt.getTime() : item.startAt.getTime() + DAY_MS;
    for (let t = item.startAt.getTime(); t < end && keys.length < MAX_SPAN_DAYS; t += DAY_MS) {
      keys.push(utcDayKey(new Date(t)));
    }
    return keys.length > 0 ? keys : [utcDayKey(item.startAt)];
  }

  const end = item.endAt ?? item.startAt;
  const cursor = new Date(item.startAt.getFullYear(), item.startAt.getMonth(), item.startAt.getDate());
  // 자정에 정확히 끝나는 일정은 그 날짜에 포함하지 않는다.
  while (cursor.getTime() < end.getTime() && keys.length < MAX_SPAN_DAYS) {
    keys.push(localDayKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys.length > 0 ? keys : [localDayKey(item.startAt)];
}

/** 날짜별 항목. 캘린더 뷰가 한 번 만들어 두고 날짜마다 조회한다. */
export function groupByDay<T extends Item>(items: readonly T[]): Map<string, T[]> {
  const byDay = new Map<string, T[]>();
  for (const item of items) {
    for (const key of dayKeysOf(item)) {
      const list = byDay.get(key);
      if (list) list.push(item);
      else byDay.set(key, [item]);
    }
  }
  return byDay;
}

/** 하루 안에서의 표시 순서: 종일 일정, 시각이 있는 항목(이른 순), 그 밖. 완료한 항목은 아래. */
export function sortDayItems<T extends Item>(items: readonly T[]): T[] {
  const rank = (item: Item) => {
    if (item.status === 'done') return Infinity;
    if (item.allDay) return -Infinity;
    return (item.type === 'task' ? (item.dueAt ?? item.startAt) : item.startAt)?.getTime() ?? Infinity;
  };
  return [...items].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra === rb) return a.createdAt.getTime() - b.createdAt.getTime();
    return ra < rb ? -1 : 1;
  });
}

export interface MonthCell {
  key: string;
  day: number;
  /** 이 달에 속한 날인지. 앞뒤 달의 날짜는 false. */
  inMonth: boolean;
}

/**
 * 달력 한 달치 칸. 주 단위 배열이며, 그 달을 담는 데 필요한 주만 포함한다.
 * @param month 1~12
 * @param weekStartsOn 0=일요일, 1=월요일
 */
export function monthGrid(year: number, month: number, weekStartsOn: 0 | 1 = 0): MonthCell[][] {
  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() - weekStartsOn + 7) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const weekCount = Math.ceil((offset + daysInMonth) / 7);

  const weeks: MonthCell[][] = [];
  for (let week = 0; week < weekCount; week++) {
    const cells: MonthCell[] = [];
    for (let weekday = 0; weekday < 7; weekday++) {
      const date = new Date(year, month - 1, 1 - offset + week * 7 + weekday);
      cells.push({
        key: localDayKey(date),
        day: date.getDate(),
        inMonth: date.getMonth() === month - 1,
      });
    }
    weeks.push(cells);
  }
  return weeks;
}

/** 달을 앞뒤로 옮긴다. */
export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const date = new Date(year, month - 1 + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}
