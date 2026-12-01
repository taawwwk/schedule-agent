import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { DateTimeInput } from '@/components/date-time-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  eventDraftFromForm,
  withAllDay,
  withEnd,
  withStart,
  type EventFormState,
} from '@/core/event-form';
import {
  eventDraftSchema,
  TITLE_MAX_LENGTH,
  type Account,
  type Calendar,
  type EventDraft,
} from '@/core/models';
import { useTheme } from '@/hooks/use-theme';

interface EventFormProps {
  initial: EventFormState;
  /** 고를 수 있는 캘린더. 새 일정이면 여러 개, 기존 일정이면 그 일정의 캘린더 하나다. */
  calendars: Calendar[];
  accounts: Account[];
  initialCalendarId: string;
  /** 반복 일정의 한 회차를 고치는 중이면 그 사실을 알린다. */
  recurring?: boolean;
  onSubmit: (calendarId: string, draft: EventDraft) => Promise<void>;
  /** 주어지면 삭제 버튼을 보여준다. */
  onDelete?: () => void;
}

/** 외부 캘린더 일정을 만들거나 고치는 입력 폼. */
export function EventForm({
  initial,
  calendars,
  accounts,
  initialCalendarId,
  recurring = false,
  onSubmit,
  onDelete,
}: EventFormProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  const [form, setForm] = useState(initial);
  const [calendarId, setCalendarId] = useState(initialCalendarId);
  const [errorKey, setErrorKey] = useState<'item.titleRequired' | 'item.saveError' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const parsed = eventDraftSchema.safeParse(eventDraftFromForm(form));
    if (!parsed.success) {
      setErrorKey('item.titleRequired');
      return;
    }
    setSubmitting(true);
    setErrorKey(null);
    try {
      await onSubmit(calendarId, parsed.data);
    } catch {
      setErrorKey('item.saveError');
      setSubmitting(false);
    }
  };

  const pickerMode = form.allDay ? 'date' : 'datetime';
  const accountEmail = (calendar: Calendar) =>
    accounts.find((account) => account.id === calendar.accountId)?.email;

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('item.fields.title')}
        </ThemedText>
        <TextInput
          value={form.title}
          onChangeText={(title) => {
            setForm({ ...form, title });
            setErrorKey(null);
          }}
          placeholder={t('item.fields.eventTitlePlaceholder')}
          placeholderTextColor={theme.textSecondary}
          maxLength={TITLE_MAX_LENGTH}
          returnKeyType="done"
          style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
        />
        {errorKey !== null && (
          <ThemedText type="small" themeColor="danger">
            {t(errorKey)}
          </ThemedText>
        )}
      </View>

      <View>
        <View style={styles.row}>
          <ThemedText>{t('item.allDay')}</ThemedText>
          <Switch
            accessibilityLabel={t('item.allDay')}
            value={form.allDay}
            onValueChange={(allDay) => setForm(withAllDay(form, allDay))}
            trackColor={{ true: theme.tint }}
          />
        </View>
        <DateTimeInput
          label={t('item.fields.start')}
          value={form.start}
          mode={pickerMode}
          onChange={(start) => setForm(withStart(form, start))}
        />
        <DateTimeInput
          label={t('item.fields.end')}
          value={form.end}
          mode={pickerMode}
          onChange={(end) => setForm(withEnd(form, end))}
        />
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('item.fields.calendar')}
        </ThemedText>
        {calendars.map((calendar) => {
          const selected = calendar.id === calendarId;
          return (
            <Pressable
              key={calendar.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              // 기존 일정은 캘린더를 옮길 수 없다(목록에 하나뿐이다).
              disabled={calendars.length === 1}
              onPress={() => setCalendarId(calendar.id)}
              style={[
                styles.calendarRow,
                { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
              ]}>
              <View style={[styles.calendarDot, { backgroundColor: calendar.color ?? theme.tint }]} />
              <View style={styles.calendarText}>
                <ThemedText type="small" numberOfLines={1}>
                  {calendar.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {accountEmail(calendar)}
                </ThemedText>
              </View>
              {selected && calendars.length > 1 && (
                <ThemedText type="smallBold" themeColor="tint">
                  ✓
                </ThemedText>
              )}
            </Pressable>
          );
        })}
      </View>

      {recurring && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('item.recurringNote')}
        </ThemedText>
      )}

      <Pressable
        accessibilityRole="button"
        disabled={submitting}
        onPress={submit}
        style={[styles.button, { backgroundColor: theme.tint, opacity: submitting ? 0.5 : 1 }]}>
        <ThemedText type="smallBold" style={{ color: theme.onTint }}>
          {t('common.save')}
        </ThemedText>
      </Pressable>

      {onDelete && (
        <Pressable accessibilityRole="button" onPress={onDelete} style={styles.button}>
          <ThemedText type="smallBold" themeColor="danger">
            {t('common.delete')}
          </ThemedText>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  field: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  input: {
    fontSize: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: Spacing.two,
  },
  calendarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
  calendarDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  calendarText: {
    flex: 1,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: Spacing.two,
  },
});
