import type { RemoteCalendar, RemoteEvent } from './calendar-provider';
import type { Account, AccountProvider, Calendar, Item, TaskInput } from './models';

/** 저장소 인터페이스. 구현체는 src/db에 둔다. */

export interface ItemRepository {
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  createTask(input: TaskInput): Promise<Item>;
  /** 없는 ID면 null을 돌려준다. */
  updateTask(id: string, input: TaskInput): Promise<Item | null>;
  setDone(id: string, done: boolean): Promise<void>;
  delete(id: string): Promise<void>;

  /**
   * 캘린더의 일정 캐시를 원격 전체 목록으로 맞춘다. 목록에 없는 일정은 지운다.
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
