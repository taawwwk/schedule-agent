import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { ItemRow } from '@/components/item-row';
import { MonthGrid } from '@/components/month-grid';
import { ScreenHeader } from '@/components/screen-header';
import { SyncNotice } from '@/components/sync-notice';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { addMonths, groupByDay, localDayKey, sortDayItems } from '@/core/agenda';
import type { Item } from '@/core/models';
import { itemRepository } from '@/db/client';
import { useAgenda } from '@/hooks/use-agenda';
import { useNow } from '@/hooks/use-now';
import { useSyncState } from '@/hooks/use-sync-state';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, formatMonth } from '@/lib/format';
import { syncController } from '@/services';

/** 'YYYY-MM-DD'를 그 날짜의 로컬 자정으로. */
function dateFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export default function CalendarScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const now = useNow();
  const { items, calendarsById, pendingItemIds } = useAgenda();
  const { syncing } = useSyncState();

  const todayKey = localDayKey(now);
  const [selectedKey, setSelectedKey] = useState(todayKey);
  const [view, setView] = useState(() => ({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  }));

  const byDay = groupByDay(items);

  // 날짜마다 점으로 표시할 색: 일정은 출처 캘린더의 색, 할 일은 앱의 강조색.
  const dotsByDay = new Map<string, string[]>();
  for (const [key, dayItems] of byDay) {
    const colors = new Set<string>();
    for (const item of dayItems) {
      const calendar = item.calendarId ? calendarsById.get(item.calendarId) : undefined;
      colors.add(item.type === 'event' ? (calendar?.color ?? theme.tint) : theme.tint);
    }
    dotsByDay.set(key, [...colors]);
  }

  const dayItems = sortDayItems(byDay.get(selectedKey) ?? []);

  const selectDay = (key: string) => {
    setSelectedKey(key);
    // 앞뒤 달의 날짜를 누르면 그 달로 넘어간다.
    const date = dateFromKey(key);
    setView({ year: date.getFullYear(), month: date.getMonth() + 1 });
  };

  const toggleDone = (item: Item) => {
    void itemRepository.setDone(item.id, item.status !== 'done');
  };

  const openItem = (item: Item) => {
    router.push({ pathname: '/item/[id]', params: { id: item.id } });
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title={t('calendar.title')}
        right={
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => selectDay(todayKey)}>
            <ThemedText themeColor="tint">{t('calendar.today')}</ThemedText>
          </Pressable>
        }
      />
      <SyncNotice />

      <FlatList
        data={dayItems}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ItemRow
            item={item}
            calendar={item.calendarId ? calendarsById.get(item.calendarId) : undefined}
            now={now}
            pendingSync={pendingItemIds.has(item.id)}
            variant="day"
            onToggleDone={toggleDone}
            onPress={openItem}
          />
        )}
        refreshControl={
          <RefreshControl refreshing={syncing} onRefresh={() => void syncController.syncNow()} />
        }
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View>
            <View style={styles.monthBar}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('calendar.previousMonth')}
                hitSlop={12}
                onPress={() => setView(addMonths(view.year, view.month, -1))}>
                <ThemedText themeColor="tint" style={styles.monthArrow}>
                  ‹
                </ThemedText>
              </Pressable>
              <ThemedText type="smallBold">
                {formatMonth(view.year, view.month, i18n.language)}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('calendar.nextMonth')}
                hitSlop={12}
                onPress={() => setView(addMonths(view.year, view.month, 1))}>
                <ThemedText themeColor="tint" style={styles.monthArrow}>
                  ›
                </ThemedText>
              </Pressable>
            </View>

            <MonthGrid
              year={view.year}
              month={view.month}
              selectedKey={selectedKey}
              todayKey={todayKey}
              dotsByDay={dotsByDay}
              onSelect={selectDay}
            />

            <ThemedText
              type="smallBold"
              themeColor="textSecondary"
              style={[styles.dayHeading, { borderBottomColor: theme.border }]}>
              {formatDate(dateFromKey(selectedKey), i18n.language, now)}
            </ThemedText>
          </View>
        }
        ListEmptyComponent={
          <ThemedText type="small" themeColor="textSecondary" style={styles.emptyDay}>
            {t('calendar.emptyDay')}
          </ThemedText>
        }
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    paddingBottom: BottomTabInset + Spacing.three,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  monthArrow: {
    fontSize: 28,
    lineHeight: 32,
  },
  dayHeading: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  emptyDay: {
    padding: Spacing.three,
  },
});
