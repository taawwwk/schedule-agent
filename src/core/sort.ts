import type { Item, Priority } from './models';

const PRIORITY_RANK: Record<Priority, number> = { high: 0, mid: 1, low: 2 };

/** 목록 정렬에 쓰는 기준 시각: 마감 기한이 있으면 마감, 없으면 날짜. */
export function effectiveDate(item: Pick<Item, 'dueAt' | 'startAt'>): Date | null {
  return item.dueAt ?? item.startAt;
}

/**
 * 목록 정렬.
 * - 미완료가 먼저, 완료는 아래.
 * - 미완료: 기준 시각이 이른 순(없으면 뒤), 같으면 중요도 높은 순, 그다음 먼저 만든 순.
 * - 완료: 최근에 완료한 순.
 */
export function sortItems<T extends Item>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const aDone = a.status === 'done';
    const bDone = b.status === 'done';
    if (aDone !== bDone) return aDone ? 1 : -1;
    if (aDone) return b.updatedAt.getTime() - a.updatedAt.getTime();

    const aDate = effectiveDate(a)?.getTime() ?? Infinity;
    const bDate = effectiveDate(b)?.getTime() ?? Infinity;
    if (aDate !== bDate) return aDate < bDate ? -1 : 1;

    const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (byPriority !== 0) return byPriority;

    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** 마감 기한이 지났는데 아직 완료하지 않은 항목인지. */
export function isOverdue(item: Pick<Item, 'dueAt' | 'status'>, now: Date): boolean {
  return item.status !== 'done' && item.dueAt !== null && item.dueAt.getTime() < now.getTime();
}
