import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing, type ThemeColor } from '@/constants/theme';
import type { Calendar, Item, Priority } from '@/core/models';
import { isOverdue } from '@/core/sort';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, formatDateTime, formatTime } from '@/lib/format';

const PRIORITY_COLOR: Record<Priority, ThemeColor> = {
  high: 'priorityHigh',
  mid: 'priorityMid',
  low: 'priorityLow',
};

interface ItemRowProps {
  item: Item;
  /** 일정이 속한 캘린더. 할 일이면 없다. */
  calendar?: Calendar;
  now: Date;
  /** 원본 캘린더에 아직 반영되지 않은 변경이 있다. */
  pendingSync?: boolean;
  /** day: 캘린더 뷰에서 하루치를 보여줄 때. 날짜는 생략하고 시각만 표시한다. */
  variant?: 'list' | 'day';
  onToggleDone: (item: Item) => void;
  onPress: (item: Item) => void;
}

export function ItemRow({
  item,
  calendar,
  now,
  pendingSync = false,
  variant = 'list',
  onToggleDone,
  onPress,
}: ItemRowProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const locale = i18n.language;

  const isEvent = item.type === 'event';
  const done = item.status === 'done';

  const formatPoint = (date: Date) =>
    variant === 'day' ? formatTime(date, locale) : formatDateTime(date, locale, now);

  const details: string[] = [];
  if (isEvent) {
    if (item.allDay) {
      details.push(
        variant === 'day' || !item.startAt
          ? t('item.allDay')
          : `${formatDate(item.startAt, locale, now, 'UTC')} ${t('item.allDay')}`,
      );
    } else if (item.startAt) {
      const end = item.endAt && item.endAt.getTime() !== item.startAt.getTime() ? item.endAt : null;
      details.push(
        end ? `${formatPoint(item.startAt)} – ${formatTime(end, locale)}` : formatPoint(item.startAt),
      );
    }
    if (calendar) details.push(calendar.name);
  } else {
    if (item.startAt) details.push(t('item.startAtLabel', { date: formatPoint(item.startAt) }));
    if (item.dueAt) details.push(t('item.dueAtLabel', { date: formatPoint(item.dueAt) }));
  }

  return (
    <View style={[styles.row, { borderBottomColor: theme.border }]}>
      {isEvent ? (
        // 일정은 체크박스 대신 출처 캘린더의 색으로 구분한다.
        <View style={styles.marker}>
          <View style={[styles.calendarDot, { backgroundColor: calendar?.color ?? theme.tint }]} />
        </View>
      ) : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={t(done ? 'list.markTodo' : 'list.markDone')}
          hitSlop={8}
          onPress={() => onToggleDone(item)}
          style={[
            styles.marker,
            styles.checkbox,
            { borderColor: done ? theme.tint : theme.textSecondary },
            done && { backgroundColor: theme.tint },
          ]}>
          {done && <ThemedText style={[styles.checkmark, { color: theme.onTint }]}>✓</ThemedText>}
        </Pressable>
      )}

      <Pressable accessibilityRole="button" onPress={() => onPress(item)} style={styles.body}>
        <ThemedText
          numberOfLines={2}
          themeColor={done ? 'textSecondary' : 'text'}
          style={done && styles.doneTitle}>
          {item.title || t('item.untitled')}
        </ThemedText>

        <View style={styles.meta}>
          {!isEvent && (
            <ThemedText type="smallBold" themeColor={PRIORITY_COLOR[item.priority]}>
              {t(`item.priority.${item.priority}`)}
            </ThemedText>
          )}
          {details.map((detail) => (
            <ThemedText key={detail} type="small" themeColor="textSecondary">
              {detail}
            </ThemedText>
          ))}
          {pendingSync && (
            <ThemedText type="small" themeColor="priorityMid">
              {t('item.pendingSync')}
            </ThemedText>
          )}
          {!isEvent && isOverdue(item, now) && (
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
  marker: {
    width: 24,
    height: 24,
    marginTop: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkbox: {
    borderRadius: 12,
    borderWidth: 2,
  },
  checkmark: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: 700,
  },
  calendarDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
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
