import {
  AuthExpiredError,
  SyncTokenExpiredError,
  type CalendarProvider,
  type EventChanges,
  type RemoteCalendar,
  type RemoteEvent,
} from '../../../core/calendar-provider';
import type { FetchLike } from './google-oauth';
import type { GoogleTokenSource } from './google-token-source';

/**
 * Google Calendar API v3를 기기에서 직접 호출하는 CalendarProvider 구현.
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

const API_BASE = 'https://www.googleapis.com/calendar/v3';
const EVENT_FIELDS =
  'items(id,status,summary,start,end,recurringEventId),nextPageToken,nextSyncToken';
const CALENDAR_FIELDS = 'items(id,summary,summaryOverride,backgroundColor,deleted),nextPageToken';

interface GoogleEventTime {
  date?: string;
  dateTime?: string;
}

interface GoogleEvent {
  id: string;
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

/** 구글 일정을 공통 형식으로 바꾼다. 시각 정보가 없으면 null. */
export function toRemoteEvent(event: GoogleEvent): RemoteEvent | null {
  const { start, end } = event;
  const common = {
    externalId: event.id,
    title: event.summary ?? '',
    recurringEventId: event.recurringEventId ?? null,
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

export function createGoogleCalendarProvider(deps: {
  tokens: GoogleTokenSource;
  fetch: FetchLike;
}): CalendarProvider {
  const request = async <T>(path: string, query: Record<string, string>): Promise<T> => {
    const url = `${API_BASE}${path}?${new URLSearchParams(query).toString()}`;
    const send = async (forceRefresh: boolean) => {
      const accessToken = await deps.tokens.getAccessToken({ forceRefresh });
      return deps.fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    };

    let response = await send(false);
    // 액세스 토큰이 서버에서 먼저 무효가 된 경우. 한 번만 갱신해서 다시 시도한다.
    if (response.status === 401) response = await send(true);

    if (response.status === 401) throw new AuthExpiredError();
    if (response.status === 410) throw new SyncTokenExpiredError();
    if (!response.ok) throw new GoogleCalendarApiError(response.status, await response.text());
    return (await response.json()) as T;
  };

  const fetchEvents = async (
    calendarExternalId: string,
    query: Record<string, string>,
  ): Promise<EventChanges> => {
    const changes: EventChanges = { upserted: [], deletedExternalIds: [], nextSyncToken: null };
    let pageToken: string | undefined;

    do {
      const page = await request<{
        items?: GoogleEvent[];
        nextPageToken?: string;
        nextSyncToken?: string;
      }>(`/calendars/${encodeURIComponent(calendarExternalId)}/events`, {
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

  return {
    async listCalendars() {
      const calendars: RemoteCalendar[] = [];
      let pageToken: string | undefined;

      do {
        const page = await request<{ items?: GoogleCalendarListEntry[]; nextPageToken?: string }>(
          '/users/me/calendarList',
          { maxResults: '250', fields: CALENDAR_FIELDS, ...(pageToken ? { pageToken } : {}) },
        );
        for (const entry of page.items ?? []) {
          if (entry.deleted) continue;
          calendars.push({
            externalId: entry.id,
            name: entry.summaryOverride ?? entry.summary ?? entry.id,
            color: entry.backgroundColor ?? null,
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
  };
}
