import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet } from 'react-native';

import { EventDetail } from '@/components/event-detail';
import { ItemForm } from '@/components/item-form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import type { Item } from '@/core/models';
import { itemRepository } from '@/db/client';

/** 항목 상세. 할 일은 수정 폼, 외부 캘린더 일정은 읽기 전용 화면을 보여준다. */
export default function ItemScreen() {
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

  if (item.type === 'event') {
    return (
      <>
        <Stack.Screen options={{ title: t('item.eventTitle') }} />
        <EventDetail item={item} />
      </>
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
        onDelete={confirmDelete}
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
