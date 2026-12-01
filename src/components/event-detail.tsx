import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Account, Calendar, Item } from '@/core/models';
import { accountRepository, calendarRepository } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, formatDateTime, formatTime } from '@/lib/format';

/** 일정의 시각을 한 줄로. 종일 일정은 UTC 날짜로 저장되어 있다(Item 설명 참고). */
function describeEventTime(item: Item, locale: string, allDayLabel: string): string {
  if (!item.startAt) return '';
  const now = new Date();

  if (item.allDay) {
    const first = formatDate(item.startAt, locale, now, 'UTC');
    // endAt은 마지막 날의 다음 날이므로 하루를 뺀다.
    const lastDay = item.endAt ? new Date(item.endAt.getTime() - 24 * 60 * 60 * 1000) : item.startAt;
    const last = formatDate(lastDay, locale, now, 'UTC');
    return first === last ? `${first} ${allDayLabel}` : `${first} – ${last} ${allDayLabel}`;
  }

  const start = formatDateTime(item.startAt, locale, now);
  if (!item.endAt || item.endAt.getTime() === item.startAt.getTime()) return start;
  const sameDay = item.startAt.toDateString() === item.endAt.toDateString();
  return `${start} – ${sameDay ? formatTime(item.endAt, locale) : formatDateTime(item.endAt, locale, now)}`;
}

/** 외부 캘린더 일정의 읽기 전용 상세 화면. */
export function EventDetail({ item }: { item: Item }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [source, setSource] = useState<{ calendar: Calendar; account: Account | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!item.calendarId) return;
      const calendar = await calendarRepository.get(item.calendarId);
      if (!calendar) return;
      const account = await accountRepository.get(calendar.accountId);
      if (!cancelled) setSource({ calendar, account });
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [item.calendarId]);

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content}>
      <ThemedText type="subtitle" style={styles.title}>
        {item.title || t('item.untitled')}
      </ThemedText>

      <Field label={t('item.fields.time')}>
        <ThemedText>{describeEventTime(item, i18n.language, t('item.allDay'))}</ThemedText>
      </Field>

      {source && (
        <Field label={t('item.fields.calendar')}>
          <View style={styles.calendar}>
            <View
              style={[styles.calendarDot, { backgroundColor: source.calendar.color ?? theme.tint }]}
            />
            <ThemedText>{source.calendar.name}</ThemedText>
          </View>
        </Field>
      )}

      {source?.account && (
        <Field label={t('item.fields.account')}>
          <ThemedText>
            {t(`settings.provider.${source.account.provider}`)} · {source.account.email}
          </ThemedText>
        </Field>
      )}

      <ThemedText type="small" themeColor="textSecondary">
        {t('item.eventReadOnly')}
      </ThemedText>
    </ScrollView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {label}
      </ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
  },
  title: {
    fontSize: 24,
    lineHeight: 32,
  },
  field: {
    gap: Spacing.one,
  },
  calendar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  calendarDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
});
