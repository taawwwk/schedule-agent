import { describe, expect, it } from 'vitest';

import { expandCalendarData } from '@/providers/calendar/caldav/ical-events';

const HREF = '/123/calendars/home/event-1.ics';
const window = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-11-25T00:00:00Z') };

const lines = (...rows: string[]) => rows.join('\r\n');

const NEW_YORK = lines(
  'BEGIN:VTIMEZONE',
  'TZID:America/New_York',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0400',
  'TZNAME:EDT',
  'DTSTART:20070311T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0400',
  'TZOFFSETTO:-0500',
  'TZNAME:EST',
  'DTSTART:20071104T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
);

const SEOUL = lines(
  'BEGIN:VTIMEZONE',
  'TZID:Asia/Seoul',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0900',
  'TZOFFSETTO:+0900',
  'TZNAME:KST',
  'DTSTART:19881009T020000',
  'END:STANDARD',
  'END:VTIMEZONE',
);

const calendar = (...parts: string[]) =>
  lines('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...parts, 'END:VCALENDAR');

describe('expandCalendarData', () => {
  it('시간대가 있는 단일 일정을 UTC 시각으로 바꾼다', () => {
    const events = expandCalendarData(
      calendar(
        SEOUL,
        'BEGIN:VEVENT',
        'UID:single-1',
        'SUMMARY:점심 약속',
        'DTSTART;TZID=Asia/Seoul:20261117T120000',
        'DTEND;TZID=Asia/Seoul:20261117T133000',
        'END:VEVENT',
      ),
      HREF,
      window,
    );

    expect(events).toEqual([
      {
        externalId: HREF,
        title: '점심 약속',
        startAt: new Date('2026-11-17T03:00:00Z'),
        endAt: new Date('2026-11-17T04:30:00Z'),
        allDay: false,
        recurringEventId: null,
        etag: null,
      },
    ]);
  });

  it('UTC로 적힌 시각(Z)도 그대로 읽는다', () => {
    const [event] = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:utc-1',
        'SUMMARY:UTC',
        'DTSTART:20261117T010000Z',
        'DTEND:20261117T020000Z',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(event.startAt).toEqual(new Date('2026-11-17T01:00:00Z'));
    expect(event.endAt).toEqual(new Date('2026-11-17T02:00:00Z'));
  });

  it('종일 일정은 UTC 자정으로 저장하고, 끝 날짜가 없으면 하루짜리로 본다', () => {
    const events = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:allday-1',
        'SUMMARY:출장',
        'DTSTART;VALUE=DATE:20261118',
        'DTEND;VALUE=DATE:20261120',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(events).toEqual([
      {
        externalId: HREF,
        title: '출장',
        startAt: new Date('2026-11-18T00:00:00Z'),
        endAt: new Date('2026-11-20T00:00:00Z'),
        allDay: true,
        recurringEventId: null,
        etag: null,
      },
    ]);

    const [oneDay] = expandCalendarData(
      calendar('BEGIN:VEVENT', 'UID:allday-2', 'DTSTART;VALUE=DATE:20261118', 'END:VEVENT'),
      HREF,
      window,
    );
    expect(oneDay).toMatchObject({
      title: '',
      startAt: new Date('2026-11-18T00:00:00Z'),
      endAt: new Date('2026-11-19T00:00:00Z'),
    });
  });

  it('반복 일정을 기간 안의 회차로 펼친다: 서머타임, 제외일, 변경된 회차', () => {
    const events = expandCalendarData(
      calendar(
        NEW_YORK,
        // 매주 월요일 10시(뉴욕). 11월 1일에 서머타임이 끝난다.
        'BEGIN:VEVENT',
        'UID:weekly-1',
        'SUMMARY:주간 회의',
        'DTSTART;TZID=America/New_York:20261026T100000',
        'DTEND;TZID=America/New_York:20261026T110000',
        'RRULE:FREQ=WEEKLY',
        'EXDATE;TZID=America/New_York:20261109T100000',
        'END:VEVENT',
        // 11월 16일 회차는 다음 날 오후 3시로 옮기고 제목을 바꿨다.
        'BEGIN:VEVENT',
        'UID:weekly-1',
        'RECURRENCE-ID;TZID=America/New_York:20261116T100000',
        'SUMMARY:주간 회의 (연기)',
        'DTSTART;TZID=America/New_York:20261117T150000',
        'DTEND;TZID=America/New_York:20261117T160000',
        'END:VEVENT',
      ),
      HREF,
      window,
    );

    expect(events.map((e) => [e.title, e.startAt.toISOString()])).toEqual([
      ['주간 회의', '2026-10-26T14:00:00.000Z'], // EDT (UTC-4)
      ['주간 회의', '2026-11-02T15:00:00.000Z'], // EST (UTC-5)
      ['주간 회의 (연기)', '2026-11-17T20:00:00.000Z'],
      ['주간 회의', '2026-11-23T15:00:00.000Z'],
    ]);
    expect(events.every((e) => e.recurringEventId === HREF)).toBe(true);
    expect(events[0].endAt).toEqual(new Date('2026-10-26T15:00:00Z'));

    // 회차마다 외부 ID가 다르고, 원래 회차 시각을 기준으로 한다(옮겨도 바뀌지 않는다).
    expect(new Set(events.map((e) => e.externalId)).size).toBe(events.length);
    expect(events[2].externalId).toBe(`${HREF}#2026-11-16T10:00:00`);
  });

  it('오래전에 시작한 반복 일정도 기간 안의 회차만 돌려준다', () => {
    const events = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:daily-1',
        'SUMMARY:매일',
        'DTSTART:20200101T000000Z',
        'DTEND:20200101T003000Z',
        'RRULE:FREQ=DAILY',
        'END:VEVENT',
      ),
      HREF,
      { from: new Date('2026-11-16T00:00:00Z'), to: new Date('2026-11-19T00:00:00Z') },
    );
    expect(events.map((e) => e.startAt.toISOString().slice(0, 10))).toEqual([
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
    ]);
  });

  it('끝이 정해진 반복(COUNT)과 종일 반복', () => {
    const events = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:count-1',
        'SUMMARY:3일 연속',
        'DTSTART;VALUE=DATE:20261110',
        'RRULE:FREQ=DAILY;COUNT=3',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(events.map((e) => [e.startAt.toISOString().slice(0, 10), e.allDay])).toEqual([
      ['2026-11-10', true],
      ['2026-11-11', true],
      ['2026-11-12', true],
    ]);
    expect(events[0].externalId).toBe(`${HREF}#2026-11-10`);
  });

  it('취소된 일정과 취소된 회차는 뺀다', () => {
    const cancelled = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:c-1',
        'STATUS:CANCELLED',
        'DTSTART:20261117T010000Z',
        'DTEND:20261117T020000Z',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(cancelled).toEqual([]);

    const withCancelledOccurrence = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:c-2',
        'SUMMARY:반복',
        'DTSTART:20261116T010000Z',
        'DTEND:20261116T020000Z',
        'RRULE:FREQ=DAILY;COUNT=3',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:c-2',
        'RECURRENCE-ID:20261117T010000Z',
        'STATUS:CANCELLED',
        'DTSTART:20261117T010000Z',
        'DTEND:20261117T020000Z',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(withCancelledOccurrence.map((e) => e.startAt.toISOString().slice(0, 10))).toEqual([
      '2026-11-16',
      '2026-11-18',
    ]);
  });

  it('원본 없이 변경된 회차만 있는 자원도 일정으로 읽는다', () => {
    const events = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:orphan-1',
        'RECURRENCE-ID:20261117T010000Z',
        'SUMMARY:초대받은 회차',
        'DTSTART:20261117T030000Z',
        'DTEND:20261117T040000Z',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: '초대받은 회차', recurringEventId: HREF });
  });

  it('기간 밖의 단일 일정은 뺀다', () => {
    const events = expandCalendarData(
      calendar(
        'BEGIN:VEVENT',
        'UID:out-1',
        'DTSTART:20270101T010000Z',
        'DTEND:20270101T020000Z',
        'END:VEVENT',
      ),
      HREF,
      window,
    );
    expect(events).toEqual([]);
  });
});
