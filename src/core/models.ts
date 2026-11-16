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

export interface Item {
  id: string;
  type: ItemType;
  /** 할 일(task)이면 null. 일정(event)이면 소속 캘린더. */
  calendarId: string | null;
  /** 외부 캘린더의 일정 ID. 할 일이면 null. */
  externalId: string | null;
  title: string;
  startAt: Date | null;
  endAt: Date | null;
  dueAt: Date | null;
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
