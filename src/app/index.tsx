import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ItemRow } from '@/components/item-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import type { Item } from '@/core/models';
import { itemRepository } from '@/db/client';
import { useItems } from '@/db/hooks';
import { canUse } from '@/entitlements';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/hooks/use-theme';

const FAB_SIZE = 56;

export default function ListScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const { items, error } = useItems();

  const toggleDone = (item: Item) => {
    void itemRepository.setDone(item.id, item.status !== 'done');
  };

  const openItem = (item: Item) => {
    router.push({ pathname: '/item/[id]', params: { id: item.id } });
  };

  return (
    <ThemedView style={styles.container}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ItemRow item={item} now={now} onToggleDone={toggleDone} onPress={openItem} />
        )}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + FAB_SIZE + Spacing.five },
        ]}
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

      {canUse('items.create') && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('list.add')}
          onPress={() => router.push('/item/new')}
          style={[
            styles.fab,
            { backgroundColor: theme.tint, bottom: insets.bottom + Spacing.three },
          ]}>
          <ThemedText style={[styles.fabIcon, { color: theme.onTint }]}>+</ThemedText>
        </Pressable>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    padding: Spacing.four,
  },
  fab: {
    position: 'absolute',
    right: Spacing.three,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  fabIcon: {
    fontSize: 30,
    lineHeight: 34,
    fontWeight: 500,
  },
});
