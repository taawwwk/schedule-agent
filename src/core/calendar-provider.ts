/**
 * 캘린더 제공자 공통 인터페이스.
 * 구글, iCloud(CalDAV), 나중의 기기 캘린더(EventKit 등)가 모두 이 형태로 구현된다.
 * 구현체는 src/providers/calendar/ 아래에 둔다.
 */

export interface RemoteCalendar {
  externalId: string;
  name: string;
  color: string | null;
}

export interface RemoteEvent {
  externalId: string;
  title: string;
  /** 종일 일정이면 해당 날짜의 UTC 자정. */
  startAt: Date;
  /** 종일 일정이면 마지막 날의 다음 날 UTC 자정. */
  endAt: Date;
  allDay: boolean;
  recurringEventId: string | null;
}

export interface SyncWindow {
  from: Date;
  to: Date;
}

export interface EventChanges {
  upserted: RemoteEvent[];
  deletedExternalIds: string[];
  /** 다음 증분 동기화에 쓸 토큰. 제공자가 주지 않으면 null. */
  nextSyncToken: string | null;
}

export interface CalendarProvider {
  listCalendars(): Promise<RemoteCalendar[]>;
  /** 기간 안의 일정을 모두 가져온다. deletedExternalIds는 항상 비어 있다. */
  fetchAllEvents(calendarExternalId: string, window: SyncWindow): Promise<EventChanges>;
  /** 토큰 이후의 변경분만 가져온다. 토큰이 더는 유효하지 않으면 SyncTokenExpiredError. */
  fetchEventChanges(calendarExternalId: string, syncToken: string): Promise<EventChanges>;
}

/** 동기화 토큰이 만료되어 전체를 다시 가져와야 한다. */
export class SyncTokenExpiredError extends Error {
  constructor() {
    super('sync token expired');
    this.name = 'SyncTokenExpiredError';
  }
}

/** 자격 증명이 더는 유효하지 않아 사용자가 계정을 다시 연결해야 한다. */
export class AuthExpiredError extends Error {
  constructor(message = 'authorization expired') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}
