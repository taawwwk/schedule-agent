import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const POINT_KEYS = [
  'consent.points.whatIsSent',
  'consent.points.whereItGoes',
  'consent.points.noDeveloperServer',
  'consent.points.withoutConsent',
  'consent.points.changeLater',
] as const;

/** AI 처리에 대한 고지 내용. 동의 화면과 AI 설정 화면이 같은 글을 보여준다. */
export function ConsentPoints() {
  const { t } = useTranslation();
  return (
    <View style={styles.points}>
      {POINT_KEYS.map((key) => (
        <View key={key} style={styles.point}>
          <ThemedText type="small" themeColor="textSecondary">
            •
          </ThemedText>
          <ThemedText type="small" style={styles.pointText}>
            {t(key)}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

interface ConsentNoticeProps {
  onDecide: (granted: boolean) => void;
}

/**
 * 첫 실행 때 보여주는 고지와 동의 화면. 사용자가 둘 중 하나를 고르기 전에는 앱의 다른 화면으로 넘어가지 않는다.
 * 동의하지 않아도 AI 기능 없이 앱을 쓸 수 있다.
 */
export function ConsentNotice({ onDecide }: ConsentNoticeProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <ThemedView style={styles.container}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + Spacing.five, paddingBottom: Spacing.four },
        ]}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {t('consent.title')}
        </ThemedText>
        <ThemedText>{t('consent.intro')}</ThemedText>
        <ConsentPoints />
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + Spacing.three }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => onDecide(true)}
          style={[styles.button, { backgroundColor: theme.tint }]}>
          <ThemedText type="smallBold" style={{ color: theme.onTint }}>
            {t('consent.accept')}
          </ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => onDecide(false)}
          style={[styles.button, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">{t('consent.decline')}</ThemedText>
        </Pressable>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
  points: {
    gap: Spacing.two,
  },
  point: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  pointText: {
    flex: 1,
  },
  actions: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    gap: Spacing.two,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: Spacing.two,
  },
});
