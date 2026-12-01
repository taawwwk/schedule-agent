import ICAL from 'ical.js';

import type { RemoteEvent, SyncWindow } from '../../../core/calendar-provider';

/**
 * iCalendar(VCALENDAR) 텍스트를 공통 일정 형식으로 바꾼다.
 * CalDAV 서버는 반복 일정을 규칙(RRULE)째로 주므로, 여기서 기간 안의 회차를 직접 펼친다.
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

/** 오래된 반복 일정을 처음부터 훑을 때의 상한. 잘못된 규칙으로 끝없이 도는 것을 막는다. */
const MAX_OCCURRENCES_SCANNED = 20_000;

/** 종일 값(DATE)은 그 날짜의 UTC 자정으로, 그 밖에는 실제 시각으로 바꾼다. */
function toDate(time: ICAL.Time): Date {
  if (time.isDate) return new Date(Date.UTC(time.year, time.month - 1, time.day));
  return time.toJSDate();
}

function isCancelled(event: ICAL.Event): boolean {
  return String(event.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';
}

function overlaps(startAt: Date, endAt: Date, window: SyncWindow): boolean {
  // 길이가 0인 일정도 시작 시각이 기간 안이면 포함한다.
  return startAt.getTime() < window.to.getTime() && endAt.getTime() >= window.from.getTime();
}

/**
 * @param href 이 iCalendar 자원의 주소. 일정의 외부 ID로 쓴다.
 *   반복 일정의 회차는 `<href>#<회차 시각>`이 외부 ID이고, recurringEventId가 href다.
 * @param etag 자원의 버전 표시. 한 자원에서 나온 일정과 회차는 모두 같은 값을 갖는다.
 */
export function expandCalendarData(
  text: string,
  href: string,
  window: SyncWindow,
  etag: string | null = null,
): RemoteEvent[] {
  const vcalendar = new ICAL.Component(ICAL.parse(text));
  const vevents = vcalendar.getAllSubcomponents('vevent');
  const masters = vevents.filter((vevent) => !vevent.hasProperty('recurrence-id'));
  const events: RemoteEvent[] = [];

  const push = (
    source: ICAL.Event,
    start: ICAL.Time,
    end: ICAL.Time,
    externalId: string,
    recurringEventId: string | null,
  ) => {
    if (isCancelled(source)) return;
    const startAt = toDate(start);
    const endAt = toDate(end);
    if (!overlaps(startAt, endAt, window)) return;
    events.push({
      externalId,
      title: source.summary ?? '',
      startAt,
      endAt,
      allDay: start.isDate,
      recurringEventId,
      etag,
    });
  };

  for (const master of masters) {
    // 같은 VCALENDAR 안의 변경된 회차(RECURRENCE-ID)는 Event가 알아서 연결한다.
    const event = new ICAL.Event(master);
    if (!event.startDate) continue;

    if (!event.isRecurring()) {
      push(event, event.startDate, event.endDate, href, null);
      continue;
    }

    const iterator = event.iterator();
    for (let scanned = 0; scanned < MAX_OCCURRENCES_SCANNED; scanned++) {
      const next = iterator.next();
      if (!next) break;
      // 회차는 시간순으로 나오므로, 원래 시각이 기간을 넘으면 더 볼 필요가 없다.
      if (toDate(next).getTime() >= window.to.getTime()) break;

      const occurrence = event.getOccurrenceDetails(next);
      push(
        occurrence.item,
        occurrence.startDate,
        occurrence.endDate,
        `${href}#${occurrence.recurrenceId.toString()}`,
        href,
      );
    }
  }

  // 원본 없이 변경된 회차만 들어 있는 자원(반복 일정의 한 회차에만 초대받은 경우 등).
  if (masters.length === 0) {
    for (const vevent of vevents) {
      const event = new ICAL.Event(vevent);
      if (!event.startDate) continue;
      push(event, event.startDate, event.endDate, `${href}#${event.recurrenceId.toString()}`, href);
    }
  }

  return events;
}
