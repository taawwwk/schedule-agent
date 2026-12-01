import { describe, expect, it } from 'vitest';

import {
  EventConflictError,
  EventGoneError,
  RemoteWriteRejectedError,
} from '@/core/calendar-provider';
import {
  createGoogleCalendarProvider,
  GoogleCalendarApiError,
} from '@/providers/calendar/google/google-calendar-provider';

import { fakeFetch } from './helpers';

describe('구글 캘린더 제공자: 쓰기', () => {
  const timed = {
    title: '치과',
    startAt: new Date('2026-11-18T03:00:00Z'),
    endAt: new Date('2026-11-18T04:00:00Z'),
    allDay: false,
  };
  const provider = (fetchFn: ReturnType<typeof fakeFetch>['fetchFn']) =>
    createGoogleCalendarProvider({
      tokens: { getAccessToken: async () => 'access-1' },
      fetch: fetchFn,
      timeZone: () => 'Asia/Seoul',
    });
  const jsonBody = (call: { init?: RequestInit }) => JSON.parse(String(call.init?.body));
  const headers = (call: { init?: RequestInit }) => call.init?.headers as Record<string, string>;

  it('새 일정: 기기 시간대를 적고, 다시 시도해도 중복되지 않게 ID를 정해 보낸다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: { id: 'abc', etag: '"v1"' } }]);

    const written = await provider(fetchFn).createEvent(
      'cal/1',
      timed,
      '0B5E2D7A-93C1-4F6E-8A1B-2C3D4E5F6A7B',
    );

    expect(written).toEqual({ externalId: 'abc', etag: '"v1"' });
    expect(calls[0].init?.method).toBe('POST');
    expect(new URL(calls[0].url).pathname).toBe('/calendar/v3/calendars/cal%2F1/events');
    expect(jsonBody(calls[0])).toEqual({
      id: '0b5e2d7a93c14f6e8a1b2c3d4e5f6a7b',
      summary: '치과',
      start: { date: null, dateTime: '2026-11-18T03:00:00.000Z', timeZone: 'Asia/Seoul' },
      end: { date: null, dateTime: '2026-11-18T04:00:00.000Z', timeZone: 'Asia/Seoul' },
    });
  });

  it('종일 일정은 날짜로 보내고, 시각 필드는 비운다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: { id: 'abc' } }]);

    const written = await provider(fetchFn).createEvent(
      'cal',
      {
        title: '휴가',
        startAt: new Date('2026-11-18T00:00:00Z'),
        endAt: new Date('2026-11-20T00:00:00Z'),
        allDay: true,
      },
      'key-12345',
    );

    expect(written.etag).toBeNull();
    expect(jsonBody(calls[0])).toMatchObject({
      start: { date: '2026-11-18', dateTime: null, timeZone: null },
      end: { date: '2026-11-20', dateTime: null, timeZone: null },
    });
  });

  it('수정: 앱이 본 버전일 때만 고치도록 If-Match를 보낸다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: { id: 'e1_20261117T010000Z', etag: '"v2"' } }]);

    const written = await provider(fetchFn).updateEvent(
      'cal',
      { externalId: 'e1_20261117T010000Z', recurringEventId: 'e1', etag: '"v1"' },
      timed,
    );

    // 구글은 회차마다 버전이 따로라서 반복 일정 버전을 돌려주지 않는다.
    expect(written).toEqual({ externalId: 'e1_20261117T010000Z', etag: '"v2"' });
    expect(calls[0].init?.method).toBe('PATCH');
    expect(new URL(calls[0].url).pathname).toBe(
      '/calendar/v3/calendars/cal/events/e1_20261117T010000Z',
    );
    expect(headers(calls[0])['If-Match']).toBe('"v1"');
  });

  it('삭제: 버전을 모르면 조건 없이 지운다', async () => {
    const { fetchFn, calls } = fakeFetch([
      { status: 204, body: null },
      { status: 204, body: null },
    ]);
    const google = provider(fetchFn);

    const result = await google.deleteEvent('cal', {
      externalId: 'e1',
      recurringEventId: null,
      etag: '"v1"',
    });
    await google.deleteEvent('cal', { externalId: 'e2', recurringEventId: null, etag: null });

    expect(result).toEqual({});
    expect(calls[0].init?.method).toBe('DELETE');
    expect(headers(calls[0])['If-Match']).toBe('"v1"');
    expect(headers(calls[1])).not.toHaveProperty('If-Match');
  });

  it('쓰기 실패를 종류별로 구분한다', async () => {
    const target = { externalId: 'e1', recurringEventId: null, etag: '"v1"' };
    const failWith = (status: number) =>
      provider(fakeFetch([{ status, body: { error: 'x' } }]).fetchFn).updateEvent(
        'cal',
        target,
        timed,
      );

    await expect(failWith(412)).rejects.toBeInstanceOf(EventConflictError);
    await expect(failWith(409)).rejects.toBeInstanceOf(EventConflictError);
    await expect(failWith(404)).rejects.toBeInstanceOf(EventGoneError);
    await expect(failWith(410)).rejects.toBeInstanceOf(EventGoneError);
    await expect(failWith(403)).rejects.toBeInstanceOf(RemoteWriteRejectedError);
    await expect(failWith(400)).rejects.toBeInstanceOf(RemoteWriteRejectedError);
    // 다시 시도할 수 있는 오류는 변경을 버리지 않도록 다른 종류로 둔다.
    await expect(failWith(503)).rejects.toBeInstanceOf(GoogleCalendarApiError);
    await expect(failWith(429)).rejects.toBeInstanceOf(GoogleCalendarApiError);
  });
});
