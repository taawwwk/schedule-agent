import { eventDraftSchema, type EventDraft, type Item } from '../core/models';
import type { ItemRepository, PendingChangeRepository } from '../core/repositories';

/**
 * 앱에서 외부 캘린더 일정을 만들고 고치고 지우는 지점.
 * 화면에는 바로 반영하고(로컬 캐시 수정), 원본 캘린더에 보낼 변경은 큐에 넣는다.
 * 큐는 다음 동기화 때 sync-engine이 순서대로 반영한다. 오프라인이어도 이 함수들은 성공한다.
 *
 * 한 일정에 대기 중인 변경은 하나만 둔다. 아직 반영되지 않은 일정을 또 고치면 앞의 변경에 합친다.
 */
export function createEventEditor(deps: { items: ItemRepository; pending: PendingChangeRepository }) {
  const requireEvent = async (itemId: string): Promise<Item & { calendarId: string }> => {
    const item = await deps.items.get(itemId);
    if (!item || item.type !== 'event' || item.calendarId === null) {
      throw new Error(`Not an editable event: ${itemId}`);
    }
    return item as Item & { calendarId: string };
  };

  return {
    async createEvent(calendarId: string, draft: EventDraft): Promise<Item> {
      const data = eventDraftSchema.parse(draft);
      const item = await deps.items.createLocalEvent(calendarId, data);
      await deps.pending.add({
        calendarId,
        itemId: item.id,
        kind: 'create',
        externalId: null,
        recurringEventId: null,
        baseEtag: null,
        title: data.title,
        draft: data,
      });
      return item;
    },

    async updateEvent(itemId: string, draft: EventDraft): Promise<void> {
      const data = eventDraftSchema.parse(draft);
      const item = await requireEvent(itemId);
      const queued = await deps.pending.findByItem(itemId);

      await deps.items.updateEventContent(itemId, data);

      if (queued) {
        // 대기 중인 만들기/고치기에 새 내용을 덮어쓴다. 종류와 기준 버전은 그대로다.
        await deps.pending.update(queued.id, { draft: data, title: data.title });
        return;
      }
      await deps.pending.add({
        calendarId: item.calendarId,
        itemId,
        kind: 'update',
        externalId: item.externalId,
        recurringEventId: item.recurringEventId,
        baseEtag: item.etag,
        title: data.title,
        draft: data,
      });
    },

    async deleteEvent(itemId: string): Promise<void> {
      const item = await requireEvent(itemId);
      const queued = await deps.pending.findByItem(itemId);

      await deps.items.delete(itemId);

      if (queued?.kind === 'create') {
        // 원본에 만들어지기도 전에 지웠다. 보낼 것이 없다.
        await deps.pending.delete(queued.id);
        return;
      }
      if (queued) {
        // 대기 중인 고치기를 지우기로 바꾼다. 기준 버전은 처음 고칠 때의 것을 유지한다.
        await deps.pending.update(queued.id, { kind: 'delete', draft: null, itemId: null });
        return;
      }
      await deps.pending.add({
        calendarId: item.calendarId,
        itemId: null,
        kind: 'delete',
        externalId: item.externalId,
        recurringEventId: item.recurringEventId,
        baseEtag: item.etag,
        title: item.title,
        draft: null,
      });
    },
  };
}

export type EventEditor = ReturnType<typeof createEventEditor>;
