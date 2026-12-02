import type { RemoteCalendar, RemoteEvent, WrittenEvent } from './calendar-provider';
import type {
  Account,
  AccountProvider,
  Calendar,
  EventDraft,
  Item,
  PendingChange,
  TaskInput,
} from './models';

/** 저장소 인터페이스. 구현체는 src/db에 둔다. */

export interface ItemRepository {
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  createTask(input: TaskInput): Promise<Item>;
  /** 없는 ID면 null을 돌려준다. */
  updateTask(id: string, input: TaskInput): Promise<Item | null>;
  setDone(id: string, done: boolean): Promise<void>;
  delete(id: string): Promise<void>;

  /** 앱에서 새로 만든 일정을 캐시에 먼저 넣는다. 원본에 반영되기 전이라 외부 ID가 없다. */
  createLocalEvent(calendarId: string, draft: EventDraft): Promise<Item>;
  /** 일정의 내용(제목, 시각)을 캐시에서 먼저 바꾼다. */
  updateEventContent(id: string, draft: EventDraft): Promise<void>;
  /** 원본에 반영된 뒤 받은 외부 ID와 버전을 기록한다. */
  markEventSynced(id: string, written: Pick<WrittenEvent, 'externalId' | 'etag'>): Promise<void>;
  /** 한 반복 일정에 속한 캐시된 회차들의 버전을 한꺼번에 바꾼다. */
  setSeriesEtag(calendarId: string, recurringEventId: string, etag: string | null): Promise<void>;

  /**
   * 캘린더의 일정 캐시를 원격 전체 목록으로 맞춘다. 목록에 없는 일정은 지운다.
   * 아직 원본에 반영되지 않은 새 일정(외부 ID 없음)은 그대로 둔다.
   * 앱 전용 메타데이터(중요도, 상태, 메모)는 유지한다.
   */
  replaceCalendarEvents(calendarId: string, events: RemoteEvent[]): Promise<void>;
  /** 증분 변경을 일정 캐시에 반영한다. 앱 전용 메타데이터는 유지한다. */
  applyCalendarEventChanges(
    calendarId: string,
    upserted: RemoteEvent[],
    deletedExternalIds: string[],
  ): Promise<void>;
}

export interface AccountRepository {
  list(): Promise<Account[]>;
  get(id: string): Promise<Account | null>;
  findByEmail(provider: AccountProvider, email: string): Promise<Account | null>;
  create(provider: AccountProvider, email: string): Promise<Account>;
  markSynced(id: string, at: Date): Promise<void>;
  /** 계정을 지운다. 그 계정의 캘린더와 일정 캐시도 함께 지워진다. */
  delete(id: string): Promise<void>;
}

export interface CalendarRepository {
  get(id: string): Promise<Calendar | null>;
  listByAccount(accountId: string): Promise<Calendar[]>;
  /** 새 일정의 기본 캘린더로 정한다. 기본 캘린더는 전체에서 하나뿐이다. */
  setDefault(id: string): Promise<void>;
  /**
   * 계정의 캘린더 목록을 원격 목록에 맞춘다(추가·이름/색 갱신·삭제).
   * 표시 여부 같은 사용자 설정과 동기화 상태는 유지한다. 맞춘 뒤의 목록을 돌려준다.
   */
  reconcile(accountId: string, remote: RemoteCalendar[]): Promise<Calendar[]>;
  setVisible(id: string, visible: boolean): Promise<void>;
  setSyncState(
    id: string,
    state: { syncToken: string | null; fullSyncedAt?: Date },
  ): Promise<void>;
}

/** 아직 원본 캘린더에 반영하지 못한 변경의 큐. */
export interface PendingChangeRepository {
  list(): Promise<PendingChange[]>;
  /** 만든 순서대로. */
  listByCalendar(calendarId: string): Promise<PendingChange[]>;
  /** 한 항목에는 대기 중인 변경이 많아야 하나다(나중 변경은 앞의 것에 합친다). */
  findByItem(itemId: string): Promise<PendingChange | null>;
  add(change: Omit<PendingChange, 'id' | 'createdAt' | 'lastError'>): Promise<PendingChange>;
  update(id: string, patch: Partial<Pick<PendingChange, 'kind' | 'draft' | 'title' | 'itemId'>>): Promise<void>;
  /** 한 반복 일정을 대상으로 대기 중인 변경들의 기준 버전을 바꾼다. */
  rebaseSeries(calendarId: string, recurringEventId: string, etag: string | null): Promise<void>;
  recordFailure(id: string, message: string): Promise<void>;
  delete(id: string): Promise<void>;
}

/** 앱 설정의 키-값 저장소. 값은 JSON으로 저장할 수 있는 것이어야 한다. */
export interface SettingsRepository {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}
