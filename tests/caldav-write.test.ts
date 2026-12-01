import { describe, expect, it } from 'vitest';

import {
  AuthExpiredError,
  EventConflictError,
  EventGoneError,
  RemoteWriteRejectedError,
} from '@/core/calendar-provider';
import { createCalDavCalendarProvider } from '@/providers/calendar/caldav/caldav-calendar-provider';
import { CalDavError, createCalDavClient } from '@/providers/calendar/caldav/caldav-client';

const NOW = new Date('2026-11-16T09:00:00Z');
const HOME_URL = 'https://p42-caldav.icloud.com/1234567/calendars/home/';
const SERIES_HREF = '/1234567/calendars/home/weekly.ics';
const SERIES_URL = 'https://p42-caldav.icloud.com/1234567/calendars/home/weekly.ics';

const timed = {
  title: '치과',
  startAt: new Date('2026-11-18T03:00:00Z'),
  endAt: new Date('2026-11-18T04:00:00Z'),
  allDay: false,
};

const WEEKLY = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:weekly-1',
  'SUMMARY:주간 회의',
  'DTSTART:20261102T010000Z',
  'DTEND:20261102T020000Z',
  'RRULE:FREQ=WEEKLY;COUNT=3',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

/** 자원 요청(GET/PUT/DELETE)에 응답하는 가짜 fetch. ETag 헤더를 줄 수 있다. */
function fakeResources(responses: { status?: number; body?: string; etag?: string }[]) {
  const calls: { url: string; method?: string; headers: Record<string, string>; body: string }[] = [];
  const queue = [...responses];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: String(init?.body ?? ''),
    });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request: ${init?.method} ${url}`);
    const status = next.status ?? 200;
    return new Response(status === 204 ? null : (next.body ?? ''), {
      status,
      headers: next.etag ? { ETag: next.etag } : {},
    });
  };
  return { fetchFn, calls };
}

const provider = (fetchFn: ReturnType<typeof fakeResources>['fetchFn']) =>
  createCalDavCalendarProvider(
    createCalDavClient({
      serverUrl: 'https://caldav.icloud.com/',
      getCredentials: async () => ({ username: 'me@icloud.com', password: 'app-password' }),
      fetch: fetchFn,
    }),
    { now: () => NOW },
  );

/** 주간 회의의 두 번째 회차(11월 9일). */
const occurrence = (etag: string | null) => ({
  externalId: `${SERIES_HREF}#2026-11-09T01:00:00Z`,
  recurringEventId: SERIES_HREF,
  etag,
});

describe('CalDAV 캘린더 제공자: 쓰기', () => {
  it('새 일정: 키를 파일 이름으로 써서, 이미 있으면 덮어쓰지 않게 한다', async () => {
    const { fetchFn, calls } = fakeResources([{ status: 201, etag: '"new"' }]);

    const written = await provider(fetchFn).createEvent(HOME_URL, timed, 'change-1');

    expect(written).toEqual({
      externalId: '/1234567/calendars/home/change-1.ics',
      etag: '"new"',
    });
    expect(calls[0]).toMatchObject({
      method: 'PUT',
      url: `${HOME_URL}change-1.ics`,
      headers: { 'If-None-Match': '*', 'Content-Type': 'text/calendar; charset=utf-8' },
    });
    expect(calls[0].body).toContain('UID:change-1');
    expect(calls[0].body).toContain('SUMMARY:치과');
  });

  it('이미 만들어진 일정을 다시 만들려 하면 EventConflictError', async () => {
    const { fetchFn } = fakeResources([{ status: 412 }]);
    await expect(provider(fetchFn).createEvent(HOME_URL, timed, 'change-1')).rejects.toBeInstanceOf(
      EventConflictError,
    );
  });

  it('반복 일정의 한 회차 수정: 원문을 읽어 그 회차만 고친 뒤 버전을 조건으로 다시 쓴다', async () => {
    const { fetchFn, calls } = fakeResources([
      { body: WEEKLY, etag: '"v1"' },
      { status: 204, etag: '"v2"' },
    ]);

    const written = await provider(fetchFn).updateEvent(HOME_URL, occurrence('"v1"'), timed);

    expect(written).toEqual({
      externalId: `${SERIES_HREF}#2026-11-09T01:00:00Z`,
      etag: '"v2"',
      seriesEtag: '"v2"',
    });
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['GET', SERIES_URL],
      ['PUT', SERIES_URL],
    ]);
    expect(calls[1].headers['If-Match']).toBe('"v1"');
    expect(calls[1].body).toContain('RECURRENCE-ID:20261109T010000Z');
    expect(calls[1].body).toContain('RRULE:FREQ=WEEKLY;COUNT=3');
  });

  it('앱이 본 뒤에 원본이 바뀌었으면 쓰지 않고 EventConflictError', async () => {
    const { fetchFn, calls } = fakeResources([{ body: WEEKLY, etag: '"v9"' }]);

    await expect(
      provider(fetchFn).updateEvent(HOME_URL, occurrence('"v1"'), timed),
    ).rejects.toBeInstanceOf(EventConflictError);
    expect(calls).toHaveLength(1);
  });

  it('약한 검증 표시(W/)만 다른 버전은 같은 것으로 본다', async () => {
    const { fetchFn, calls } = fakeResources([{ body: WEEKLY, etag: 'W/"v1"' }, { status: 204 }]);

    await provider(fetchFn).updateEvent(HOME_URL, occurrence('"v1"'), timed);

    expect(calls).toHaveLength(2);
  });

  it('앱이 버전을 모르면 방금 읽은 버전을 조건으로 쓴다', async () => {
    const { fetchFn, calls } = fakeResources([{ body: WEEKLY, etag: '"v5"' }, { status: 204 }]);

    const written = await provider(fetchFn).updateEvent(HOME_URL, occurrence(null), timed);

    expect(calls[1].headers['If-Match']).toBe('"v5"');
    // 서버가 새 버전을 알려 주지 않으면 "바뀌었지만 값은 모름"으로 돌려준다.
    expect(written).toMatchObject({ etag: null, seriesEtag: null });
  });

  it('원문에 없는 회차를 고치려 하면 EventGoneError', async () => {
    const { fetchFn } = fakeResources([{ body: WEEKLY, etag: '"v1"' }]);
    const missing = { ...occurrence('"v1"'), externalId: `${SERIES_HREF}#2026-12-25T01:00:00Z` };

    await expect(provider(fetchFn).updateEvent(HOME_URL, missing, timed)).rejects.toBeInstanceOf(
      EventGoneError,
    );
  });

  it('단일 일정 수정은 반복 일정 버전을 돌려주지 않는다', async () => {
    const single = WEEKLY.replace('RRULE:FREQ=WEEKLY;COUNT=3\r\n', '');
    const { fetchFn, calls } = fakeResources([
      { body: single, etag: '"v1"' },
      { status: 204, etag: '"v2"' },
    ]);

    const written = await provider(fetchFn).updateEvent(
      HOME_URL,
      { externalId: SERIES_HREF, recurringEventId: null, etag: '"v1"' },
      timed,
    );

    expect(written).toEqual({ externalId: SERIES_HREF, etag: '"v2"' });
    expect(calls[1].body).toContain('SUMMARY:치과');
    expect(calls[1].body).toContain('DTSTART:20261118T030000Z');
  });

  it('단일 일정 삭제는 자원을 지운다', async () => {
    const { fetchFn, calls } = fakeResources([{ status: 204 }]);

    const result = await provider(fetchFn).deleteEvent(HOME_URL, {
      externalId: '/1234567/calendars/home/a.ics',
      recurringEventId: null,
      etag: '"e1"',
    });

    expect(result).toEqual({});
    expect(calls[0]).toMatchObject({
      method: 'DELETE',
      url: 'https://p42-caldav.icloud.com/1234567/calendars/home/a.ics',
      headers: { 'If-Match': '"e1"' },
    });
  });

  it('반복 일정의 한 회차 삭제는 자원을 지우지 않고 제외일을 추가해 다시 쓴다', async () => {
    const { fetchFn, calls } = fakeResources([
      { body: WEEKLY, etag: '"v1"' },
      { status: 204, etag: '"v2"' },
    ]);

    const result = await provider(fetchFn).deleteEvent(HOME_URL, occurrence('"v1"'));

    expect(result).toEqual({ seriesEtag: '"v2"' });
    expect(calls.map((call) => call.method)).toEqual(['GET', 'PUT']);
    expect(calls[1].body).toContain('EXDATE:20261109T010000Z');
  });

  it('자원 요청 실패를 종류별로 구분한다', async () => {
    const target = { externalId: '/x.ics', recurringEventId: null, etag: null };
    const failWith = (status: number) =>
      provider(fakeResources([{ status }]).fetchFn).deleteEvent(HOME_URL, target);

    await expect(failWith(412)).rejects.toBeInstanceOf(EventConflictError);
    await expect(failWith(404)).rejects.toBeInstanceOf(EventGoneError);
    await expect(failWith(403)).rejects.toBeInstanceOf(RemoteWriteRejectedError);
    await expect(failWith(401)).rejects.toBeInstanceOf(AuthExpiredError);
    // 다시 시도할 수 있는 오류는 변경을 버리지 않도록 다른 종류로 둔다.
    await expect(failWith(503)).rejects.toBeInstanceOf(CalDavError);
  });
});
