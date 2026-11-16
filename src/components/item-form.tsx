import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { DateTimeField } from '@/components/date-time-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { endOfDay, nextFullHour } from '@/core/dates';
import { PRIORITIES, TITLE_MAX_LENGTH, taskInputSchema, type TaskInput } from '@/core/models';
import { useTheme } from '@/hooks/use-theme';

interface ItemFormProps {
  initial?: TaskInput;
  onSubmit: (input: TaskInput) => Promise<void>;
  /** 주어지면 삭제 버튼을 보여준다. */
  onDelete?: () => void;
}

const EMPTY: TaskInput = { title: '', startAt: null, dueAt: null, priority: 'mid' };

/** 할 일 추가·수정 화면이 함께 쓰는 입력 폼. */
export function ItemForm({ initial = EMPTY, onSubmit, onDelete }: ItemFormProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  const [title, setTitle] = useState(initial.title);
  const [startAt, setStartAt] = useState(initial.startAt);
  const [dueAt, setDueAt] = useState(initial.dueAt);
  const [priority, setPriority] = useState(initial.priority);
  const [errorKey, setErrorKey] = useState<'item.titleRequired' | 'item.saveError' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const parsed = taskInputSchema.safeParse({ title, startAt, dueAt, priority });
    if (!parsed.success) {
      setErrorKey('item.titleRequired');
      return;
    }
    setSubmitting(true);
    setErrorKey(null);
    try {
      await onSubmit(parsed.data);
    } catch {
      setErrorKey('item.saveError');
      setSubmitting(false);
    }
  };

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
          value={title}
          onChangeText={(text) => {
            setTitle(text);
            setErrorKey(null);
          }}
          placeholder={t('item.fields.titlePlaceholder')}
          placeholderTextColor={theme.textSecondary}
          maxLength={TITLE_MAX_LENGTH}
          autoFocus={initial === EMPTY}
          returnKeyType="done"
          style={[
            styles.input,
            { color: theme.text, backgroundColor: theme.backgroundElement },
          ]}
        />
        {errorKey !== null && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {t(errorKey)}
          </ThemedText>
        )}
      </View>

      <DateTimeField
        label={t('item.fields.startAt')}
        value={startAt}
        onChange={setStartAt}
        defaultValue={() => nextFullHour(new Date())}
      />

      <DateTimeField
        label={t('item.fields.dueAt')}
        value={dueAt}
        onChange={setDueAt}
        defaultValue={() => endOfDay(new Date())}
      />

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('item.fields.priority')}
        </ThemedText>
        <View style={[styles.segments, { backgroundColor: theme.backgroundElement }]}>
          {PRIORITIES.map((value) => {
            const selected = value === priority;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setPriority(value)}
                style={[styles.segment, selected && { backgroundColor: theme.tint }]}>
                <ThemedText type="smallBold" style={selected && { color: theme.onTint }}>
                  {t(`item.priority.${value}`)}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      </View>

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
          <ThemedText type="smallBold" style={{ color: theme.danger }}>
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
  input: {
    fontSize: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: Spacing.two,
  },
  segments: {
    flexDirection: 'row',
    borderRadius: Spacing.two,
    padding: Spacing.half,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: 6,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: Spacing.two,
  },
});
