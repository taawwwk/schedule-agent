import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, StyleSheet } from 'react-native';

import { ItemRow } from '@/components/item-row';
import { ScreenHeader } from '@/components/screen-header';
import { SyncNotice } from '@/components/sync-notice';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { listViewItems } from '@/core/agenda';
import type { Item } from '@/core/models';
import { itemRepository } from '@/db/client';
import { canUse } from '@/entitlements';
import { useAgenda } from '@/hooks/use-agenda';
import { useNow } from '@/hooks/use-now';
import { useSyncState } from '@/hooks/use-sync-state';
import { syncController } from '@/services';

export default function ListScreen() {
  const { t } = useTranslation();
  const now = useNow();
  const { items, calendarsById, pendingItemIds, error } = useAgenda();
  const { syncing } = useSyncState();

  const shown = listViewItems(items, now);

  const toggleDone = (item: Item) => {
    void itemRepository.setDone(item.id, item.status !== 'done');
  };

  const openItem = (item: Item) => {
    router.push({ pathname: '/item/[id]', params: { id: item.id } });
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title={t('list.title')}
        right={
          canUse('items.create') && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('list.add')}
              hitSlop={12}
              onPress={() => router.push('/item/new')}>
              <ThemedText themeColor="tint" style={styles.addIcon}>
                +
              </ThemedText>
            </Pressable>
          )
        }
      />
      <SyncNotice />

      <FlatList
        data={shown}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ItemRow
            item={item}
            calendar={item.calendarId ? calendarsById.get(item.calendarId) : undefined}
            now={now}
            pendingSync={pendingItemIds.has(item.id)}
            onToggleDone={toggleDone}
            onPress={openItem}
          />
        )}
        refreshControl={
          <RefreshControl refreshing={syncing} onRefresh={() => void syncController.syncNow()} />
        }
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <ThemedView style={styles.empty}>
            <ThemedText themeColor={error ? 'danger' : 'text'}>
              {t(error ? 'list.loadError' : 'list.empty')}
            </ThemedText>
            {!error && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('list.emptyHint')}
              </ThemedText>
            )}
          </ThemedView>
        }
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  addIcon: {
    fontSize: 32,
    lineHeight: 36,
  },
  listContent: {
    flexGrow: 1,
    paddingBottom: BottomTabInset + Spacing.three,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    padding: Spacing.four,
  },
});
