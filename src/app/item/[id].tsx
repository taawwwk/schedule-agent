import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet } from 'react-native';

import { EventDetail } from '@/components/event-detail';
import { EventForm } from '@/components/event-form';
import { ItemForm } from '@/components/item-form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { eventFormFromItem } from '@/core/event-form';
import type { Item } from '@/core/models';
import { itemRepository } from '@/db/client';
import { useAccounts, useCalendars } from '@/db/hooks';
import { canUse } from '@/entitlements';
import { deleteEvent, updateEvent } from '@/services';

/**
 * 항목 상세. 할 일은 수정 폼을 보여준다.
 * 외부 캘린더 일정은 쓸 수 있는 캘린더면 수정 폼, 읽기 전용이면 내용만 보여준다.
 */
export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const calendars = useCalendars();
  const accounts = useAccounts();
  // undefined: 불러오는 중, null: 없는 항목
  const [item, setItem] = useState<Item | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    itemRepository.get(id).then(
      (loaded) => {
        if (!cancelled) setItem(loaded);
      },
      () => {
        if (!cancelled) setItem(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (item === undefined) return <ThemedView style={styles.fill} />;

  if (item === null) {
    return (
      <ThemedView style={[styles.fill, styles.center]}>
        <ThemedText themeColor="textSecondary">{t('item.notFound')}</ThemedText>
      </ThemedView>
    );
  }

  const confirmDelete = (
    titleKey:
      | 'item.deleteConfirmTitle'
      | 'item.deleteEventConfirmTitle'
      | 'item.deleteOccurrenceConfirmTitle',
    remove: () => Promise<void>,
  ) => {
    Alert.alert(t(titleKey), t('item.deleteConfirmMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await remove();
          router.back();
        },
      },
    ]);
  };

  if (item.type === 'event') {
    const calendar = calendars.find((candidate) => candidate.id === item.calendarId);
    const editable = canUse('events.write') && calendar !== undefined && !calendar.readOnly;

    return (
      <>
        <Stack.Screen options={{ title: t(editable ? 'item.editEventTitle' : 'item.eventTitle') }} />
        {editable ? (
          <EventForm
            initial={eventFormFromItem(item)}
            calendars={[calendar]}
            accounts={accounts}
            initialCalendarId={calendar.id}
            recurring={item.recurringEventId !== null}
            onSubmit={async (_calendarId, draft) => {
              await updateEvent(item.id, draft);
              router.back();
            }}
            onDelete={() =>
              confirmDelete(
                item.recurringEventId !== null
                  ? 'item.deleteOccurrenceConfirmTitle'
                  : 'item.deleteEventConfirmTitle',
                () => deleteEvent(item.id),
              )
            }
          />
        ) : (
          <EventDetail item={item} />
        )}
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t('item.editTitle') }} />
      <ItemForm
        initial={{
          title: item.title,
          startAt: item.startAt,
          dueAt: item.dueAt,
          priority: item.priority,
        }}
        onSubmit={async (input) => {
          await itemRepository.updateTask(item.id, input);
          router.back();
        }}
        onDelete={() => confirmDelete('item.deleteConfirmTitle', () => itemRepository.delete(item.id))}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
});
