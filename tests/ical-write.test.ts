import { describe, expect, it } from 'vitest';

import { expandCalendarData } from '@/providers/calendar/caldav/ical-events';
import {
  applyEventUpdate,
  applyOccurrenceDelete,
  buildNewEvent,
  OccurrenceNotFoundError,
} from '@/providers/calendar/caldav/ical-write';

// 만든 텍스트를 다시 읽어(ical-events) 결과를 확인한다. 서버와 다른 앱이 읽는 방식과 같다.
const HREF = '/cal/e.ics';
const NOW = new Date('2026-11-16T09:00:00Z');
const window = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-12-15T00:00:00Z') };
const read = (text: string) => expandCalendarData(text, HREF, window);
const summary = (text: string) => read(text).map((e) => [e.title, e.startAt.toISOString()]);

const lines = (...rows: string[]) => rows.join('\r\n');

const NEW_YORK = lines(
  'BEGIN:VTIMEZONE',
  'TZID:America/New_York',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0400',
  'DTSTART:20070311T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0400',
  'TZOFFSETTO:-0500',
  'DTSTART:20071104T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
);

const calendar = (...parts: string[]) =>
  lines('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//other app//EN', ...parts, 'END:VCALENDAR');

// 매주 월요일 10시(뉴욕), 알림과 참석자가 달려 있다.
const WEEKLY = calendar(
  NEW_YORK,
  'BEGIN:VEVENT',
  'UID:weekly-1',
  'SUMMARY:주간 회의',
  'LOCATION:3층 회의실',
  'SEQUENCE:2',
  'DTSTART;TZID=America/New_York:20261102T100000',
  'DTEND;TZID=America/New_York:20261102T110000',
  'RRULE:FREQ=WEEKLY;COUNT=4',
  'ATTENDEE;CN=Kim:mailto:kim@example.com',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'TRIGGER:-PT15M',
  'DESCRIPTION:알림',
  'END:VALARM',
  'END:VEVENT',
);

describe('buildNewEvent', () => {
  it('시각이 있는 새 일정', () => {
    const text = buildNewEvent(
      'uid-1',
      {
        title: '치과; 예약, 확인',
        startAt: new Date('2026-11-17T01:00:00Z'),
        endAt: new Date('2026-11-17T02:00:00Z'),
        allDay: false,
      },
      NOW,
    );

    expect(text).toContain('UID:uid-1');
    expect(text).toContain('DTSTART:20261117T010000Z');
    expect(text).toContain('DTSTAMP:20261116T090000Z');
    expect(read(text)).toEqual([
      {
        externalId: HREF,
        // 특수 문자는 이스케이프되어 저장되고, 읽으면 원래대로 돌아온다.
        title: '치과; 예약, 확인',
        startAt: new Date('2026-11-17T01:00:00Z'),
        endAt: new Date('2026-11-17T02:00:00Z'),
        allDay: false,
        recurringEventId: null,
        etag: null,
      },
    ]);
  });

  it('종일 새 일정은 날짜 값으로 적는다', () => {
    const text = buildNewEvent(
      'uid-2',
      {
        title: '휴가',
        startAt: new Date('2026-11-18T00:00:00Z'),
        endAt: new Date('2026-11-20T00:00:00Z'),
        allDay: true,
      },
      NOW,
    );

    expect(text).toContain('DTSTART;VALUE=DATE:20261118');
    expect(text).toContain('DTEND;VALUE=DATE:20261120');
    expect(read(text)[0]).toMatchObject({
      allDay: true,
      startAt: new Date('2026-11-18T00:00:00Z'),
      endAt: new Date('2026-11-20T00:00:00Z'),
    });
  });
});

describe('applyEventUpdate: 일정 자체를 고칠 때', () => {
  const SINGLE = calendar(
    NEW_YORK,
    'BEGIN:VEVENT',
    'UID:single-1',
    'SUMMARY:점심',
    'LOCATION:식당',
    'DTSTART;TZID=America/New_York:20261117T120000',
    'DURATION:PT1H',
    'END:VEVENT',
  );

  it('제목과 시각을 바꾸되 원래 시간대와 다른 속성은 유지한다', () => {
    const text = applyEventUpdate(
      SINGLE,
      null,
      {
        title: '점심 (변경)',
        startAt: new Date('2026-11-17T18:00:00Z'),
        endAt: new Date('2026-11-17T19:30:00Z'),
        allDay: false,
      },
      NOW,
    );

    expect(text).toContain('DTSTART;TZID=America/New_York:20261117T130000');
    expect(text).toContain('DTEND;TZID=America/New_York:20261117T143000');
    expect(text).not.toContain('DURATION');
    expect(text).toContain('LOCATION:식당');
    expect(text).toContain('SEQUENCE:1');
    expect(text).toContain('BEGIN:VTIMEZONE');
    expect(summary(text)).toEqual([['점심 (변경)', '2026-11-17T18:00:00.000Z']]);
  });

  it('시각 있는 일정을 종일로 바꾸면 시간대 표시가 사라진다', () => {
    const text = applyEventUpdate(
      SINGLE,
      null,
      {
        title: '점심',
        startAt: new Date('2026-11-17T00:00:00Z'),
        endAt: new Date('2026-11-18T00:00:00Z'),
        allDay: true,
      },
      NOW,
    );
    expect(text).toContain('DTSTART;VALUE=DATE:20261117');
    expect(text).not.toMatch(/DTSTART;[^:]*TZID/);
    expect(read(text)[0]).toMatchObject({ allDay: true });
  });

  it('종일 일정을 시각 있는 일정으로 바꾸면 UTC로 적는다', () => {
    const allDay = calendar('BEGIN:VEVENT', 'UID:a', 'SUMMARY:종일', 'DTSTART;VALUE=DATE:20261117', 'END:VEVENT');
    const text = applyEventUpdate(
      allDay,
      null,
      {
        title: '종일',
        startAt: new Date('2026-11-17T05:00:00Z'),
        endAt: new Date('2026-11-17T06:00:00Z'),
        allDay: false,
      },
      NOW,
    );
    expect(text).toContain('DTSTART:20261117T050000Z');
    expect(read(text)[0]).toMatchObject({ allDay: false, startAt: new Date('2026-11-17T05:00:00Z') });
  });
});

describe('applyEventUpdate: 반복 일정의 한 회차만 고칠 때', () => {
  const draft = {
    title: '주간 회의 (장소 변경)',
    startAt: new Date('2026-11-10T19:00:00Z'), // 뉴욕 화요일 14시
    endAt: new Date('2026-11-10T20:00:00Z'),
    allDay: false,
  };

  it('그 회차만 바뀌고 나머지 회차와 원본은 그대로다', () => {
    const text = applyEventUpdate(WEEKLY, '2026-11-09T10:00:00', draft, NOW);

    expect(summary(text)).toEqual([
      ['주간 회의', '2026-11-02T15:00:00.000Z'],
      ['주간 회의 (장소 변경)', '2026-11-10T19:00:00.000Z'],
      ['주간 회의', '2026-11-16T15:00:00.000Z'],
      ['주간 회의', '2026-11-23T15:00:00.000Z'],
    ]);
    // 회차의 외부 ID는 원래 시각 기준이라 옮긴 뒤에도 같다.
    expect(read(text)[1].externalId).toBe(`${HREF}#2026-11-09T10:00:00`);

    expect(text).toContain('RECURRENCE-ID;TZID=America/New_York:20261109T100000');
    expect(text).toContain('DTSTART;TZID=America/New_York:20261110T140000');
    // 원본의 반복 규칙은 하나뿐이고(회차 항목에 복사되지 않는다), 원본은 수정되지 않았다.
    expect(text.match(/RRULE:FREQ=WEEKLY/g)).toHaveLength(1);
    expect(text).toContain('SEQUENCE:2');
    // 회차 항목은 원본의 다른 속성을 물려받는다.
    expect(text.match(/LOCATION:3층 회의실/g)).toHaveLength(2);
    expect(text.match(/ATTENDEE/g)).toHaveLength(2);
  });

  it('이미 따로 고쳐 둔 회차를 다시 고치면 그 항목을 바꾼다(새로 만들지 않는다)', () => {
    const once = applyEventUpdate(WEEKLY, '2026-11-09T10:00:00', draft, NOW);
    const twice = applyEventUpdate(once, '2026-11-09T10:00:00', { ...draft, title: '다시 변경' }, NOW);

    expect(twice.match(/RECURRENCE-ID/g)).toHaveLength(1);
    expect(summary(twice)[1]).toEqual(['다시 변경', '2026-11-10T19:00:00.000Z']);
  });

  it('없는 회차를 고치려 하면 오류', () => {
    expect(() => applyEventUpdate(WEEKLY, '2026-11-10T10:00:00', draft, NOW)).toThrow(
      OccurrenceNotFoundError,
    );
  });
});

describe('applyOccurrenceDelete', () => {
  it('원본에 제외일을 추가해 그 회차만 뺀다', () => {
    const text = applyOccurrenceDelete(WEEKLY, '2026-11-09T10:00:00', NOW);

    expect(text).toContain('EXDATE;TZID=America/New_York:20261109T100000');
    expect(summary(text!)).toEqual([
      ['주간 회의', '2026-11-02T15:00:00.000Z'],
      ['주간 회의', '2026-11-16T15:00:00.000Z'],
      ['주간 회의', '2026-11-23T15:00:00.000Z'],
    ]);
    expect(text).toContain('SEQUENCE:3');
  });

  it('따로 고쳐 둔 회차를 지우면 그 항목도 함께 없앤다', () => {
    const edited = applyEventUpdate(
      WEEKLY,
      '2026-11-09T10:00:00',
      {
        title: '옮긴 회차',
        startAt: new Date('2026-11-10T19:00:00Z'),
        endAt: new Date('2026-11-10T20:00:00Z'),
        allDay: false,
      },
      NOW,
    );
    const text = applyOccurrenceDelete(edited, '2026-11-09T10:00:00', NOW)!;

    expect(text).not.toContain('RECURRENCE-ID');
    expect(summary(text).map(([title]) => title)).toEqual(['주간 회의', '주간 회의', '주간 회의']);
  });

  it('종일 반복 일정의 회차', () => {
    const daily = calendar(
      'BEGIN:VEVENT',
      'UID:d',
      'SUMMARY:매일',
      'DTSTART;VALUE=DATE:20261110',
      'RRULE:FREQ=DAILY;COUNT=3',
      'END:VEVENT',
    );
    const text = applyOccurrenceDelete(daily, '2026-11-11', NOW)!;

    expect(text).toContain('EXDATE;VALUE=DATE:20261111');
    expect(read(text).map((e) => e.startAt.toISOString().slice(0, 10))).toEqual([
      '2026-11-10',
      '2026-11-12',
    ]);
  });

  it('회차 하나만 들어 있는 자원이면 null(자원을 지워야 한다)', () => {
    const orphan = calendar(
      'BEGIN:VEVENT',
      'UID:o',
      'RECURRENCE-ID:20261117T010000Z',
      'SUMMARY:초대받은 회차',
      'DTSTART:20261117T030000Z',
      'DTEND:20261117T040000Z',
      'END:VEVENT',
    );
    expect(applyOccurrenceDelete(orphan, '2026-11-17T01:00:00Z', NOW)).toBeNull();
  });
});
