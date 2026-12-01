import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { monthGrid } from '@/core/agenda';
import { useTheme } from '@/hooks/use-theme';
import { weekdayLabels } from '@/lib/format';

const MAX_DOTS = 3;

interface MonthGridProps {
  year: number;
  /** 1~12 */
  month: number;
  selectedKey: string;
  todayKey: string;
  /** 날짜(dayKey)별로 찍을 점의 색. 앞에서부터 최대 3개만 그린다. */
  dotsByDay: ReadonlyMap<string, readonly string[]>;
  onSelect: (dayKey: string) => void;
}

/** 한 달치 달력. 날짜를 누르면 선택된다. */
export function MonthGrid({ year, month, selectedKey, todayKey, dotsByDay, onSelect }: MonthGridProps) {
  const { i18n } = useTranslation();
  const theme = useTheme();

  return (
    <View style={styles.grid}>
      <View style={styles.week}>
        {weekdayLabels(i18n.language).map((label) => (
          <ThemedText key={label} type="small" themeColor="textSecondary" style={styles.weekday}>
            {label}
          </ThemedText>
        ))}
      </View>

      {monthGrid(year, month).map((week) => (
        <View key={week[0].key} style={styles.week}>
          {week.map((cell) => {
            const selected = cell.key === selectedKey;
            const today = cell.key === todayKey;
            const dots = dotsByDay.get(cell.key) ?? [];
            return (
              <Pressable
                key={cell.key}
                accessibilityRole="button"
                accessibilityLabel={cell.key}
                accessibilityState={{ selected }}
                onPress={() => onSelect(cell.key)}
                style={styles.cell}>
                <View style={[styles.dayCircle, selected && { backgroundColor: theme.tint }]}>
                  <ThemedText
                    type={today ? 'smallBold' : 'small'}
                    style={{
                      color: selected
                        ? theme.onTint
                        : today
                          ? theme.tint
                          : cell.inMonth
                            ? theme.text
                            : theme.textSecondary,
                      opacity: cell.inMonth || selected ? 1 : 0.5,
                    }}>
                    {cell.day}
                  </ThemedText>
                </View>
                <View style={styles.dots}>
                  {dots.slice(0, MAX_DOTS).map((color, index) => (
                    <View key={index} style={[styles.dot, { backgroundColor: color }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    paddingHorizontal: Spacing.two,
  },
  week: {
    flexDirection: 'row',
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    paddingVertical: Spacing.one,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.one,
    gap: Spacing.half,
  },
  dayCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: {
    flexDirection: 'row',
    gap: 3,
    height: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
