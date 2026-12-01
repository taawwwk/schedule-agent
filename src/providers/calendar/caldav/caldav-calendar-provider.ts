import {
  EventConflictError,
  EventGoneError,
  SyncTokenExpiredError,
  type CalendarProvider,
  type EventTarget,
  type RemoteEvent,
} from '../../../core/calendar-provider';
import { sameEtag, type CalDavClient } from './caldav-client';
import { expandCalendarData } from './ical-events';
import {
  applyEventUpdate,
  applyOccurrenceDelete,
  buildNewEvent,
  OccurrenceNotFoundError,
} from './ical-write';

/**
 * CalDAV 서버용 CalendarProvider. iCloud가 이 구현을 쓴다.
 *
 * 캘린더의 외부 ID는 캘린더 컬렉션의 주소다.
 * 일정의 외부 ID는 자원 경로(href)이고, 반복 일정의 회차는 `<href>#<원래 회차 시각>`이다.
 * 버전(etag)은 자원 단위라서 한 반복 일정의 모든 회차가 같은 값을 갖는다.
 *
 * 동기화 토큰으로는 ctag(캘린더 내용이 바뀔 때마다 달라지는 값)를 쓴다.
 * 바뀐 일정만 골라 받지는 않고, ctag가 같으면 건너뛰고 다르면 기간 전체를 다시 받는다.
 */
export function createCalDavCalendarProvider(
  client: CalDavClient,
  deps: { now: () => Date },
): CalendarProvider {
  // 캘린더 홈 주소는 계정마다 고정이라 한 번만 찾는다.
  let home: Promise<string> | null = null;
  const calendarHome = () => {
    home ??= client.discoverCalendarHome().catch((error) => {
      home = null;
      throw error;
    });
    return home;
  };

  /** 외부 ID를 자원 주소와 회차 표시로 나눈다. */
  const locate = (calendarUrl: string, target: EventTarget) => {
    const separator = target.externalId.indexOf('#');
    const href = separator === -1 ? target.externalId : target.externalId.slice(0, separator);
    return {
      url: new URL(href, calendarUrl).toString(),
      recurrenceId: separator === -1 ? null : target.externalId.slice(separator + 1),
    };
  };

  /**
   * 고치기 전에 자원의 현재 원문을 읽는다. 앱이 마지막으로 본 버전과 다르면
   * 그 사이 다른 곳에서 바뀐 것이므로 EventConflictError.
   */
  const readCurrent = async (url: string, target: EventTarget) => {
    const current = await client.getResource(url);
    if (target.etag && current.etag && !sameEtag(target.etag, current.etag)) {
      throw new EventConflictError();
    }
    return current;
  };

  /** 고치려는 회차가 원문에 없으면 이미 사라진 일정으로 본다. */
  const editing = <T>(edit: () => T): T => {
    try {
      return edit();
    } catch (error) {
      if (error instanceof OccurrenceNotFoundError) throw new EventGoneError();
      throw error;
    }
  };

  return {
    async listCalendars() {
      const calendars = await client.listCalendars(await calendarHome());
      return calendars.map((calendar) => ({
        externalId: calendar.url,
        name: calendar.name,
        color: calendar.color,
        readOnly: calendar.readOnly,
      }));
    },

    async fetchAllEvents(calendarUrl, window) {
      // ctag를 먼저 읽는다. 일정을 받는 사이에 바뀐 내용은 다음 동기화에서 다시 받게 된다.
      const ctag = await client.getCtag(calendarUrl);
      const resources = await client.queryEvents(calendarUrl, window);

      const upserted: RemoteEvent[] = [];
      for (const resource of resources) {
        try {
          upserted.push(
            ...expandCalendarData(resource.calendarData, resource.href, window, resource.etag),
          );
        } catch {
          // 해석할 수 없는 일정 하나 때문에 캘린더 전체를 못 가져오는 일은 피한다.
        }
      }
      return { upserted, deletedExternalIds: [], nextSyncToken: ctag };
    },

    async fetchEventChanges(calendarUrl, syncToken) {
      const ctag = await client.getCtag(calendarUrl);
      if (ctag === null || ctag !== syncToken) throw new SyncTokenExpiredError();
      return { upserted: [], deletedExternalIds: [], nextSyncToken: syncToken };
    },

    async createEvent(calendarUrl, draft, idempotencyKey) {
      // 키를 UID와 파일 이름으로 쓴다. 다시 시도하면 같은 주소라 서버가 412로 거절한다.
      const uid = idempotencyKey;
      const url = new URL(`${encodeURIComponent(uid)}.ics`, calendarUrl).toString();
      const etag = await client.putResource(url, buildNewEvent(uid, draft, deps.now()), {
        ifNoneMatch: '*',
      });
      // 서버가 조회 때 돌려주는 href와 같은 형태(경로)로 맞춘다.
      return { externalId: new URL(url).pathname, etag };
    },

    async updateEvent(calendarUrl, target, draft) {
      const { url, recurrenceId } = locate(calendarUrl, target);
      const current = await readCurrent(url, target);
      const updated = editing(() =>
        applyEventUpdate(current.calendarData, recurrenceId, draft, deps.now()),
      );
      const etag = await client.putResource(url, updated, { ifMatch: current.etag ?? target.etag });
      return {
        externalId: target.externalId,
        etag,
        // 회차 하나를 고쳐도 자원 전체가 바뀌므로, 같은 반복 일정의 다른 회차도 새 버전이 된다.
        ...(target.recurringEventId ? { seriesEtag: etag } : {}),
      };
    },

    async deleteEvent(calendarUrl, target) {
      const { url, recurrenceId } = locate(calendarUrl, target);
      if (recurrenceId === null) {
        await client.deleteResource(url, target.etag);
        return {};
      }

      // 반복 일정의 한 회차: 자원을 지우지 않고 그 회차만 뺀 내용으로 다시 쓴다.
      const current = await readCurrent(url, target);
      const remaining = editing(() =>
        applyOccurrenceDelete(current.calendarData, recurrenceId, deps.now()),
      );
      if (remaining === null) {
        await client.deleteResource(url, current.etag ?? target.etag);
        return {};
      }
      const etag = await client.putResource(url, remaining, {
        ifMatch: current.etag ?? target.etag,
      });
      return { seriesEtag: etag };
    },
  };
}
