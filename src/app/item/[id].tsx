import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet } from 'react-native';

import { ItemForm } from '@/components/item-form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import type { Item } from '@/core/models';
import { itemRepository } from '@/db/client';

export default function EditItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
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

  const confirmDelete = () => {
    Alert.alert(t('item.deleteConfirmTitle'), t('item.deleteConfirmMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await itemRepository.delete(item.id);
          router.back();
        },
      },
    ]);
  };

  return (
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
      onDelete={confirmDelete}
    />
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
