import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { EventForm } from '@/components/event-form';
import { ItemForm } from '@/components/item-form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { newEventForm } from '@/core/event-form';
import { ITEM_TYPES, type ItemType } from '@/core/models';
import { itemRepository } from '@/db/client';
import { useAccounts, useCalendars } from '@/db/hooks';
import { canUse } from '@/entitlements';
import { useTheme } from '@/hooks/use-theme';
import { createEvent } from '@/services';

/** 새 항목. 일정을 쓸 수 있는 캘린더가 연결되어 있으면 할 일과 일정 중에 고른다. */
export default function NewItemScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const accounts = useAccounts();
  // 숨겨 둔 캘린더에 만들면 만든 일정이 바로 안 보이므로, 보이는 캘린더만 고르게 한다.
  const writable = useCalendars().filter((calendar) => !calendar.readOnly && calendar.visible);
  const [type, setType] = useState<ItemType>('task');
  const [initialEvent] = useState(() => newEventForm(new Date()));

  const canCreateEvents = canUse('events.write') && writable.length > 0;
  const defaultCalendar = writable.find((calendar) => calendar.isDefault) ?? writable[0];

  return (
    <ThemedView style={styles.container}>
      {canCreateEvents && (
        <View style={[styles.segments, { backgroundColor: theme.backgroundElement }]}>
          {/* 할 일을 먼저 보여준다. */}
          {[...ITEM_TYPES].reverse().map((value) => {
            const selected = value === type;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setType(value)}
                style={[styles.segment, selected && { backgroundColor: theme.tint }]}>
                <ThemedText type="smallBold" style={selected && { color: theme.onTint }}>
                  {t(`item.type.${value}`)}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      )}

      {type === 'event' && canCreateEvents ? (
        <EventForm
          initial={initialEvent}
          calendars={writable}
          accounts={accounts}
          initialCalendarId={defaultCalendar.id}
          onSubmit={async (calendarId, draft) => {
            await createEvent(calendarId, draft);
            router.back();
          }}
        />
      ) : (
        <ItemForm
          onSubmit={async (input) => {
            await itemRepository.createTask(input);
            router.back();
          }}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  segments: {
    flexDirection: 'row',
    margin: Spacing.three,
    marginBottom: 0,
    borderRadius: Spacing.two,
    padding: Spacing.half,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: 6,
  },
});
