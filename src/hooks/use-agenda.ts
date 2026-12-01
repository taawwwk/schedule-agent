import { visibleItems } from '@/core/agenda';
import type { Calendar, Item } from '@/core/models';
import { useCalendars, useItems, usePendingItemIds } from '@/db/hooks';

/** 화면에 보여줄 항목(표시를 끈 캘린더의 일정은 제외)과 캘린더 조회용 맵. */
export function useAgenda(): {
  items: Item[];
  calendarsById: ReadonlyMap<string, Calendar>;
  /** 원본 캘린더에 아직 반영되지 않은 변경이 있는 항목. */
  pendingItemIds: ReadonlySet<string>;
  error: Error | undefined;
} {
  const { items, error } = useItems();
  const calendars = useCalendars();
  const calendarsById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  const pendingItemIds = usePendingItemIds();
  return { items: visibleItems(items, calendarsById), calendarsById, pendingItemIds, error };
}
