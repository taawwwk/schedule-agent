import { z } from 'zod';

/**
 * 도메인 모델. 이 폴더(src/core)는 React Native·Expo·DB 드라이버에 의존하지 않는
 * 순수 TypeScript만 둔다. 평가 스크립트 등 Node 환경에서도 그대로 불러 쓸 수 있어야 한다.
 */

export const ITEM_TYPES = ['event', 'task'] as const;
export const PRIORITIES = ['high', 'mid', 'low'] as const;
export const ITEM_STATUSES = ['todo', 'done', 'delayed'] as const;
export const ACCOUNT_PROVIDERS = ['google', 'icloud'] as const;
export const PENDING_CHANGE_KINDS = ['create', 'update', 'delete'] as const;

export type ItemType = (typeof ITEM_TYPES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number];
export type PendingChangeKind = (typeof PENDING_CHANGE_KINDS)[number];

/** 연결된 외부 계정. 자격 증명은 여기 없고 기기 보안 저장소에 있다. */
export interface Account {
  id: string;
  provider: AccountProvider;
  email: string;
  lastSyncedAt: Date | null;
}

export interface Calendar {
  id: string;
  accountId: string;
  /** 제공자 쪽 캘린더 ID. */
  externalId: string;
  name: string;
  color: string | null;
  visible: boolean;
  /** 새 일정을 만들 때 기본으로 고르는 캘린더. 전체에서 하나뿐이다. */
  isDefault: boolean;
  /** 이 계정으로는 일정을 만들거나 고칠 수 없다. */
  readOnly: boolean;
  /** 증분 동기화 토큰. 없으면 다음 동기화 때 전체를 다시 가져온다. */
  syncToken: string | null;
  /** 마지막으로 전체를 가져온 시각. */
  fullSyncedAt: Date | null;
}

export interface Item {
  id: string;
  type: ItemType;
  /** 할 일(task)이면 null. 일정(event)이면 소속 캘린더. */
  calendarId: string | null;
  /** 외부 캘린더의 일정 ID. 할 일이면 null. */
  externalId: string | null;
  title: string;
  /**
   * 종일 일정이면 startAt/endAt은 해당 날짜의 UTC 자정이고(endAt은 마지막 날의 다음 날),
   * 기기 시간대와 무관하게 UTC 날짜로 해석한다.
   */
  startAt: Date | null;
  endAt: Date | null;
  dueAt: Date | null;
  allDay: boolean;
  /** 반복 일정의 한 회차이면 원본 반복 일정의 외부 ID. */
  recurringEventId: string | null;
  /** 원격 일정의 버전 표시. 아직 원본에 반영되지 않은 새 일정이면 null. */
  etag: string | null;
  priority: Priority;
  status: ItemStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const TITLE_MAX_LENGTH = 200;

/** 할 일을 직접 추가·수정할 때 받는 입력. */
export const taskInputSchema = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX_LENGTH),
  startAt: z.date().nullable(),
  dueAt: z.date().nullable(),
  priority: z.enum(PRIORITIES),
});

export type TaskInput = z.infer<typeof taskInputSchema>;

/**
 * 외부 캘린더 일정의 내용. 앱에서 일정을 만들거나 고칠 때 쓴다.
 * 종일 일정이면 startAt/endAt은 UTC 자정이고 endAt은 마지막 날의 다음 날이다(Item과 같은 규칙).
 */
export const eventDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(TITLE_MAX_LENGTH),
    startAt: z.date(),
    endAt: z.date(),
    allDay: z.boolean(),
  })
  .refine(
    (draft) =>
      draft.allDay
        ? draft.endAt.getTime() > draft.startAt.getTime()
        : draft.endAt.getTime() >= draft.startAt.getTime(),
    { path: ['endAt'] },
  );

export type EventDraft = z.infer<typeof eventDraftSchema>;

/**
 * 아직 원본 캘린더에 반영하지 못한 변경. 오프라인이거나 서버가 일시적으로 실패하면 여기 남아 있다가
 * 다음 동기화 때 순서대로 반영된다.
 */
export interface PendingChange {
  id: string;
  calendarId: string;
  /** 로컬 항목. 삭제 변경이면 항목이 이미 지워져 있다. */
  itemId: string | null;
  kind: PendingChangeKind;
  /** 대상 원격 일정. 새로 만드는 변경이면 null. */
  externalId: string | null;
  recurringEventId: string | null;
  /** 사용자가 고치기 시작할 때 앱이 알고 있던 원격 버전. */
  baseEtag: string | null;
  /** 사용자에게 알릴 때 쓰는 일정 제목. */
  title: string;
  /** 반영할 내용. 삭제 변경이면 null. */
  draft: EventDraft | null;
  createdAt: Date;
  lastError: string | null;
}
