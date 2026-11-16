import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing, type ThemeColor } from '@/constants/theme';
import type { Item, Priority } from '@/core/models';
import { isOverdue } from '@/core/sort';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/format';

const PRIORITY_COLOR: Record<Priority, ThemeColor> = {
  high: 'priorityHigh',
  mid: 'priorityMid',
  low: 'priorityLow',
};

interface ItemRowProps {
  item: Item;
  now: Date;
  onToggleDone: (item: Item) => void;
  onPress: (item: Item) => void;
}

export function ItemRow({ item, now, onToggleDone, onPress }: ItemRowProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();

  const done = item.status === 'done';
  const overdue = isOverdue(item, now);

  const details: string[] = [];
  if (item.startAt) {
    details.push(t('item.startAtLabel', { date: formatDateTime(item.startAt, i18n.language, now) }));
  }
  if (item.dueAt) {
    details.push(t('item.dueAtLabel', { date: formatDateTime(item.dueAt, i18n.language, now) }));
  }

  return (
    <View style={[styles.row, { borderBottomColor: theme.border }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={t(done ? 'list.markTodo' : 'list.markDone')}
        hitSlop={8}
        onPress={() => onToggleDone(item)}
        style={[
          styles.checkbox,
          { borderColor: done ? theme.tint : theme.textSecondary },
          done && { backgroundColor: theme.tint },
        ]}>
        {done && <ThemedText style={[styles.checkmark, { color: theme.onTint }]}>✓</ThemedText>}
      </Pressable>

      <Pressable accessibilityRole="button" onPress={() => onPress(item)} style={styles.body}>
        <ThemedText
          numberOfLines={2}
          themeColor={done ? 'textSecondary' : 'text'}
          style={done && styles.doneTitle}>
          {item.title}
        </ThemedText>

        <View style={styles.meta}>
          <ThemedText type="smallBold" themeColor={PRIORITY_COLOR[item.priority]}>
            {t(`item.priority.${item.priority}`)}
          </ThemedText>
          {details.map((detail) => (
            <ThemedText key={detail} type="small" themeColor="textSecondary">
              {detail}
            </ThemedText>
          ))}
          {overdue && (
            <ThemedText type="smallBold" themeColor="danger">
              {t('item.overdue')}
            </ThemedText>
          )}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  checkbox: {
    width: 24,
    height: 24,
    marginTop: 2,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkmark: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: 700,
  },
  body: {
    flex: 1,
    gap: Spacing.one,
  },
  doneTitle: {
    textDecorationLine: 'line-through',
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.two,
  },
});
