import { z } from 'zod';

/**
 * 도메인 모델. 이 폴더(src/core)는 React Native·Expo·DB 드라이버에 의존하지 않는
 * 순수 TypeScript만 둔다. 평가 스크립트 등 Node 환경에서도 그대로 불러 쓸 수 있어야 한다.
 */

export const ITEM_TYPES = ['event', 'task'] as const;
export const PRIORITIES = ['high', 'mid', 'low'] as const;
export const ITEM_STATUSES = ['todo', 'done', 'delayed'] as const;
export const ACCOUNT_PROVIDERS = ['google', 'icloud'] as const;

export type ItemType = (typeof ITEM_TYPES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number];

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
  isDefault: boolean;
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
