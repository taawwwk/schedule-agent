import { visibleItems } from '@/core/agenda';
import type { Calendar, Item } from '@/core/models';
import { useCalendars, useItems } from '@/db/hooks';

/** 화면에 보여줄 항목(표시를 끈 캘린더의 일정은 제외)과 캘린더 조회용 맵. */
export function useAgenda(): {
  items: Item[];
  calendarsById: ReadonlyMap<string, Calendar>;
  error: Error | undefined;
} {
  const { items, error } = useItems();
  const calendars = useCalendars();
  const calendarsById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  return { items: visibleItems(items, calendarsById), calendarsById, error };
}
