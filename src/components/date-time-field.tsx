import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/format';

interface DateTimeFieldProps {
  label: string;
  value: Date | null;
  onChange: (value: Date | null) => void;
  /** 스위치를 켤 때 넣을 기본값. */
  defaultValue: () => Date;
}

/** 켜고 끌 수 있는 날짜·시각 입력. 꺼져 있으면 값은 null이다. */
export function DateTimeField({ label, value, onChange, defaultValue }: DateTimeFieldProps) {
  const { i18n } = useTranslation();
  const theme = useTheme();

  // 안드로이드는 날짜와 시각을 한 번에 고르는 선택기가 없어서 두 대화상자를 차례로 연다.
  const openAndroidPicker = (current: Date) => {
    DateTimePickerAndroid.open({
      value: current,
      mode: 'date',
      onValueChange: (_event, date) => {
        DateTimePickerAndroid.open({
          value: date,
          mode: 'time',
          onValueChange: (_timeEvent, dateTime) => onChange(dateTime),
        });
      },
    });
  };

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
          {Platform.OS === 'ios' ? (
            <DateTimePicker
              value={value}
              mode="datetime"
              display="compact"
              locale={i18n.language}
              onValueChange={(_event, date) => onChange(date)}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={Platform.OS !== 'android'}
              onPress={() => openAndroidPicker(value)}
              style={[styles.androidValue, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText>{formatDateTime(value, i18n.language)}</ThemedText>
            </Pressable>
          )}
        </View>
      )}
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
