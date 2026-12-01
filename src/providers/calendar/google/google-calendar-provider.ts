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
  type WrittenEvent,
} from '../../../core/calendar-provider';
import type { EventDraft } from '../../../core/models';
import type { FetchLike } from './google-oauth';
import type { GoogleTokenSource } from './google-token-source';

/**
 * Google Calendar API v3를 기기에서 직접 호출하는 CalendarProvider 구현.
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

const API_BASE = 'https://www.googleapis.com/calendar/v3';
const EVENT_FIELDS =
  'items(id,etag,status,summary,start,end,recurringEventId),nextPageToken,nextSyncToken';
const CALENDAR_FIELDS =
  'items(id,summary,summaryOverride,backgroundColor,accessRole,deleted),nextPageToken';

/** 일정을 고칠 수 있는 접근 권한. 그 밖(reader, freeBusyReader)은 읽기 전용이다. */
const WRITABLE_ROLES = new Set(['owner', 'writer']);

interface GoogleEventTime {
  date?: string | null;
  dateTime?: string | null;
  timeZone?: string | null;
}

interface GoogleEvent {
  id: string;
  etag?: string;
  status?: string;
  summary?: string;
  start?: GoogleEventTime;
  end?: GoogleEventTime;
  recurringEventId?: string;
}

interface GoogleCalendarListEntry {
  id: string;
  summary?: string;
  summaryOverride?: string;
  backgroundColor?: string;
  accessRole?: string;
  deleted?: boolean;
}

export class GoogleCalendarApiError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`Google Calendar API ${status}: ${body.slice(0, 200)}`);
    this.name = 'GoogleCalendarApiError';
  }
}

/** 'YYYY-MM-DD'를 그 날짜의 UTC 자정으로. */
function parseAllDayDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** UTC 자정으로 저장된 종일 날짜를 'YYYY-MM-DD'로. */
function formatAllDayDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 구글 일정을 공통 형식으로 바꾼다. 시각 정보가 없으면 null. */
export function toRemoteEvent(event: GoogleEvent): RemoteEvent | null {
  const { start, end } = event;
  const common = {
    externalId: event.id,
    title: event.summary ?? '',
    recurringEventId: event.recurringEventId ?? null,
    etag: event.etag ?? null,
  };
  if (start?.date && end?.date) {
    return {
      ...common,
      startAt: parseAllDayDate(start.date),
      endAt: parseAllDayDate(end.date),
      allDay: true,
    };
  }
  if (start?.dateTime && end?.dateTime) {
    return {
      ...common,
      startAt: new Date(start.dateTime),
      endAt: new Date(end.dateTime),
      allDay: false,
    };
  }
  return null;
}

/**
 * 일정 내용을 구글 요청 본문으로 바꾼다.
 * 종일↔시각 전환 때 반대쪽 필드가 남지 않도록, 쓰지 않는 필드는 null로 명시한다.
 */
export function toGoogleEventBody(draft: EventDraft, timeZone: string) {
  const time = (date: Date): GoogleEventTime =>
    draft.allDay
      ? { date: formatAllDayDate(date), dateTime: null, timeZone: null }
      : { date: null, dateTime: date.toISOString(), timeZone };
  return { summary: draft.title, start: time(draft.startAt), end: time(draft.endAt) };
}

export function createGoogleCalendarProvider(deps: {
  tokens: GoogleTokenSource;
  fetch: FetchLike;
  /** 기기의 시간대(IANA 이름). 시각이 있는 일정을 만들 때 그 일정의 시간대로 기록한다. */
  timeZone: () => string;
}): CalendarProvider {
  const send = async (
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      query?: Record<string, string>;
      body?: unknown;
      ifMatch?: string | null;
    } = {},
  ): Promise<Response> => {
    const query = options.query ? `?${new URLSearchParams(options.query).toString()}` : '';
    const attempt = async (forceRefresh: boolean) => {
      const accessToken = await deps.tokens.getAccessToken({ forceRefresh });
      return deps.fetch(`${API_BASE}${path}${query}`, {
        method: options.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(options.ifMatch ? { 'If-Match': options.ifMatch } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    };

    let response = await attempt(false);
    // 액세스 토큰이 서버에서 먼저 무효가 된 경우. 한 번만 갱신해서 다시 시도한다.
    if (response.status === 401) response = await attempt(true);
    if (response.status === 401) throw new AuthExpiredError();
    return response;
  };

  const read = async <T>(path: string, query: Record<string, string>): Promise<T> => {
    const response = await send(path, { query });
    if (response.status === 410) throw new SyncTokenExpiredError();
    if (!response.ok) throw new GoogleCalendarApiError(response.status, await response.text());
    return (await response.json()) as T;
  };

  /** 쓰기 요청의 실패를 공통 오류로 바꾼다. 5xx와 429는 나중에 다시 시도할 수 있는 오류로 둔다. */
  const checkWrite = async (response: Response): Promise<Response> => {
    if (response.ok) return response;
    // 412: 버전이 다르다. 409: 같은 ID의 일정이 이미 있다(만들기를 다시 시도한 경우).
    if (response.status === 412 || response.status === 409) throw new EventConflictError();
    if (response.status === 404 || response.status === 410) throw new EventGoneError();
    const body = await response.text();
    if (response.status >= 500 || response.status === 429) {
      throw new GoogleCalendarApiError(response.status, body);
    }
    throw new RemoteWriteRejectedError(`Google Calendar API ${response.status}: ${body.slice(0, 200)}`);
  };

  const eventsPath = (calendarExternalId: string, eventId?: string) =>
    `/calendars/${encodeURIComponent(calendarExternalId)}/events` +
    (eventId ? `/${encodeURIComponent(eventId)}` : '');

  const fetchEvents = async (
    calendarExternalId: string,
    query: Record<string, string>,
  ): Promise<EventChanges> => {
    const changes: EventChanges = { upserted: [], deletedExternalIds: [], nextSyncToken: null };
    let pageToken: string | undefined;

    do {
      const page = await read<{
        items?: GoogleEvent[];
        nextPageToken?: string;
        nextSyncToken?: string;
      }>(eventsPath(calendarExternalId), {
        // 반복 일정을 개별 회차로 펼쳐서 받는다.
        singleEvents: 'true',
        maxResults: '2500',
        fields: EVENT_FIELDS,
        ...query,
        ...(pageToken ? { pageToken } : {}),
      });

      for (const event of page.items ?? []) {
        if (event.status === 'cancelled') {
          changes.deletedExternalIds.push(event.id);
          continue;
        }
        const remote = toRemoteEvent(event);
        if (remote) changes.upserted.push(remote);
      }

      pageToken = page.nextPageToken;
      // 동기화 토큰은 마지막 페이지에만 들어 있다.
      changes.nextSyncToken = page.nextSyncToken ?? null;
    } while (pageToken);

    return changes;
  };

  const written = async (response: Response): Promise<WrittenEvent> => {
    const event = (await response.json()) as { id: string; etag?: string };
    return { externalId: event.id, etag: event.etag ?? null };
  };

  return {
    async listCalendars() {
      const calendars: RemoteCalendar[] = [];
      let pageToken: string | undefined;

      do {
        const page = await read<{ items?: GoogleCalendarListEntry[]; nextPageToken?: string }>(
          '/users/me/calendarList',
          { maxResults: '250', fields: CALENDAR_FIELDS, ...(pageToken ? { pageToken } : {}) },
        );
        for (const entry of page.items ?? []) {
          if (entry.deleted) continue;
          calendars.push({
            externalId: entry.id,
            name: entry.summaryOverride ?? entry.summary ?? entry.id,
            color: entry.backgroundColor ?? null,
            readOnly: !WRITABLE_ROLES.has(entry.accessRole ?? ''),
          });
        }
        pageToken = page.nextPageToken;
      } while (pageToken);

      return calendars;
    },

    fetchAllEvents(calendarExternalId, window) {
      return fetchEvents(calendarExternalId, {
        timeMin: window.from.toISOString(),
        timeMax: window.to.toISOString(),
      });
    },

    fetchEventChanges(calendarExternalId, syncToken) {
      return fetchEvents(calendarExternalId, { syncToken });
    },

    async createEvent(calendarExternalId, draft, idempotencyKey) {
      // 구글은 일정 ID를 클라이언트가 정할 수 있다(a-v와 숫자, 5자 이상).
      const id = idempotencyKey.toLowerCase().replace(/[^a-v0-9]/g, '');
      const response = await send(eventsPath(calendarExternalId), {
        method: 'POST',
        query: { fields: 'id,etag' },
        body: { ...toGoogleEventBody(draft, deps.timeZone()), ...(id.length >= 5 ? { id } : {}) },
      });
      return written(await checkWrite(response));
    },

    // 반복 일정의 회차는 구글에서 고유한 ID를 가지므로, 그 ID를 고치면 그 회차만 바뀐다.
    async updateEvent(calendarExternalId, target: EventTarget, draft) {
      const response = await send(eventsPath(calendarExternalId, target.externalId), {
        method: 'PATCH',
        query: { fields: 'id,etag' },
        body: toGoogleEventBody(draft, deps.timeZone()),
        ifMatch: target.etag,
      });
      return written(await checkWrite(response));
    },

    async deleteEvent(calendarExternalId, target: EventTarget) {
      const response = await send(eventsPath(calendarExternalId, target.externalId), {
        method: 'DELETE',
        ifMatch: target.etag,
      });
      await checkWrite(response);
      return {};
    },
  };
}
