import type { EventDraft } from './models';

/**
 * 캘린더 제공자 공통 인터페이스.
 * 구글, iCloud(CalDAV), 나중의 기기 캘린더(EventKit 등)가 모두 이 형태로 구현된다.
 * 구현체는 src/providers/calendar/ 아래에 둔다.
 */

export interface RemoteCalendar {
  externalId: string;
  name: string;
  color: string | null;
  /** 이 계정으로는 일정을 만들거나 고칠 수 없는 캘린더(구독·공유받은 읽기 전용 등). */
  readOnly: boolean;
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
  /** 원격 버전 표시. 수정·삭제할 때 그 사이 다른 곳에서 바뀌었는지 확인하는 데 쓴다. */
  etag: string | null;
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

/** 수정·삭제할 원격 일정을 가리킨다. */
export interface EventTarget {
  externalId: string;
  /** 반복 일정의 한 회차이면 원본의 외부 ID. 이때 수정·삭제는 그 회차에만 적용된다. */
  recurringEventId: string | null;
  /** 앱이 마지막으로 본 버전. null이면 버전 확인 없이 쓴다. */
  etag: string | null;
}

export interface WrittenEvent {
  externalId: string;
  etag: string | null;
  /**
   * 반복 일정 전체가 하나의 버전을 공유하는 제공자(CalDAV)에서, 한 회차를 고친 뒤의 새 버전.
   * 주어지면 같은 반복 일정의 다른 회차들도 이 버전으로 맞춰야 한다. null은 "바뀌었지만 값은 모름"이다.
   */
  seriesEtag?: string | null;
}

export interface CalendarProvider {
  listCalendars(): Promise<RemoteCalendar[]>;
  /** 기간 안의 일정을 모두 가져온다. deletedExternalIds는 항상 비어 있다. */
  fetchAllEvents(calendarExternalId: string, window: SyncWindow): Promise<EventChanges>;
  /** 토큰 이후의 변경분만 가져온다. 토큰이 더는 유효하지 않으면 SyncTokenExpiredError. */
  fetchEventChanges(calendarExternalId: string, syncToken: string): Promise<EventChanges>;

  // 쓰기. 실패는 아래 오류 클래스로 구분한다. 그 밖의 오류(네트워크 등)는 나중에 다시 시도할 수 있다.
  /**
   * @param idempotencyKey 같은 변경을 다시 보낼 때마다 같은 값. 응답을 받지 못해 다시 시도해도
   *   일정이 두 번 만들어지지 않게 한다. 이미 만들어졌으면 EventConflictError.
   */
  createEvent(
    calendarExternalId: string,
    draft: EventDraft,
    idempotencyKey: string,
  ): Promise<WrittenEvent>;
  updateEvent(
    calendarExternalId: string,
    target: EventTarget,
    draft: EventDraft,
  ): Promise<WrittenEvent>;
  /** 돌려주는 seriesEtag의 뜻은 WrittenEvent와 같다(회차 하나를 지워 반복 일정이 바뀐 경우). */
  deleteEvent(
    calendarExternalId: string,
    target: EventTarget,
  ): Promise<{ seriesEtag?: string | null }>;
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

/** 앱이 마지막으로 본 뒤에 원격 일정이 다른 곳에서 바뀌었다. 원격 값을 우선한다. */
export class EventConflictError extends Error {
  constructor() {
    super('remote event changed since last sync');
    this.name = 'EventConflictError';
  }
}

/** 수정·삭제하려는 원격 일정이 이미 없다. */
export class EventGoneError extends Error {
  constructor() {
    super('remote event no longer exists');
    this.name = 'EventGoneError';
  }
}

/** 서버가 변경을 거부했다(권한 없음, 잘못된 요청 등). 다시 시도해도 소용없다. */
export class RemoteWriteRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteWriteRejectedError';
  }
}
