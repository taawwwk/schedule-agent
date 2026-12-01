import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, formatDateTime } from '@/lib/format';

type PickerMode = 'datetime' | 'date';

interface PickerProps {
  value: Date;
  mode: PickerMode;
  onChange: (value: Date) => void;
}

/** 플랫폼별 날짜·시각 선택기. 값은 기기 로컬 시각이다. */
function Picker({ value, mode, onChange }: PickerProps) {
  const { i18n } = useTranslation();
  const theme = useTheme();

  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker
        value={value}
        mode={mode}
        display="compact"
        locale={i18n.language}
        onValueChange={(_event, date) => onChange(date)}
      />
    );
  }

  // 안드로이드는 날짜와 시각을 한 번에 고르는 선택기가 없어서 두 대화상자를 차례로 연다.
  const openAndroidPicker = () => {
    DateTimePickerAndroid.open({
      value,
      mode: 'date',
      onValueChange: (_event, date) => {
        if (mode === 'date') {
          onChange(date);
          return;
        }
        DateTimePickerAndroid.open({
          value: date,
          mode: 'time',
          onValueChange: (_timeEvent, dateTime) => onChange(dateTime),
        });
      },
    });
  };

  return (
    <Pressable
      accessibilityRole="button"
      disabled={Platform.OS !== 'android'}
      onPress={openAndroidPicker}
      style={[styles.androidValue, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText>
        {mode === 'date'
          ? formatDate(value, i18n.language)
          : formatDateTime(value, i18n.language)}
      </ThemedText>
    </Pressable>
  );
}

interface DateTimeFieldProps {
  label: string;
  value: Date | null;
  onChange: (value: Date | null) => void;
  /** 스위치를 켤 때 넣을 기본값. */
  defaultValue: () => Date;
}

/** 켜고 끌 수 있는 날짜·시각 입력. 꺼져 있으면 값은 null이다. */
export function DateTimeField({ label, value, onChange, defaultValue }: DateTimeFieldProps) {
  const theme = useTheme();

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <ThemedText>{label}</ThemedText>
        <Switch
          accessibilityLabel={label}
          value={value !== null}
          onValueChange={(enabled) => onChange(enabled ? defaultValue() : null)}
          trackColor={{ true: theme.tint }}
        />
      </View>

      {value !== null && (
        <View style={styles.picker}>
          <Picker value={value} mode="datetime" onChange={onChange} />
        </View>
      )}
    </View>
  );
}

interface DateTimeInputProps {
  label: string;
  value: Date;
  /** date: 날짜만 고른다(종일 일정). */
  mode: PickerMode;
  onChange: (value: Date) => void;
}

/** 값이 항상 있는 날짜·시각 입력. 이름과 선택기를 한 줄에 둔다. */
export function DateTimeInput({ label, value, mode, onChange }: DateTimeInputProps) {
  return (
    <View style={styles.row}>
      <ThemedText>{label}</ThemedText>
      <Picker value={value} mode={mode} onChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  picker: {
    alignItems: 'flex-end',
  },
  androidValue: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
});
