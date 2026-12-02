import '@/i18n';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, StyleSheet, useColorScheme } from 'react-native';

import { ConsentNotice } from '@/components/consent-notice';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useDatabaseMigrations } from '@/db/hooks';
import { useLlmConsent } from '@/hooks/use-llm';
import { llmService, syncController } from '@/services';

SplashScreen.preventAutoHideAsync();

function CancelButton() {
  const { t } = useTranslation();
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.back()}>
      <ThemedText themeColor="tint">{t('common.cancel')}</ThemedText>
    </Pressable>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { t } = useTranslation();
  const { success, error } = useDatabaseMigrations();

  const settled = success || error !== undefined;
  useEffect(() => {
    if (settled) SplashScreen.hideAsync();
  }, [settled]);

  // 앱을 실행할 때와 다시 앞으로 가져올 때 동기화한다.
  // 오프라인에서 한 변경도 이때 원본 캘린더에 반영된다.
  useEffect(() => {
    if (!success) return;
    void syncController.syncNow();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncController.syncNow();
    });
    return () => subscription.remove();
  }, [success]);

  if (error) {
    return (
      <ThemedView style={styles.startupError}>
        <ThemedText type="smallBold">{t('startup.migrationError')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {error.message}
        </ThemedText>
      </ThemedView>
    );
  }

  // 마이그레이션이 끝나기 전에는 스플래시 화면이 보이는 상태다.
  if (!success) return null;

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <ConsentGate>
        <AppStack />
      </ConsentGate>
    </ThemeProvider>
  );
}

/**
 * 첫 실행 때(또는 고지 내용이 바뀌었을 때) AI 처리에 대한 고지와 동의 화면을 먼저 보여준다.
 * 사용자가 동의 여부를 정한 뒤에 앱 화면으로 넘어간다. DB가 준비된 뒤에만 그려야 한다.
 */
function ConsentGate({ children }: { children: React.ReactNode }) {
  const consent = useLlmConsent();
  if (!consent.loaded) return null;
  if (consent.status === 'undecided') {
    return <ConsentNotice onDecide={(granted) => void llmService.setConsent(granted)} />;
  }
  return children;
}

function AppStack() {
  const { t } = useTranslation();
  return (
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="item/new"
        options={{
          title: t('item.newTitle'),
          presentation: 'modal',
          headerLeft: () => <CancelButton />,
        }}
      />
      <Stack.Screen
        name="item/[id]"
        options={{
          // 제목은 화면이 항목 종류(할 일/일정)에 맞춰 정한다.
          title: '',
          presentation: 'modal',
          headerLeft: () => <CancelButton />,
        }}
      />
      <Stack.Screen
        name="account/icloud"
        options={{
          title: t('icloud.title'),
          presentation: 'modal',
          headerLeft: () => <CancelButton />,
        }}
      />
      <Stack.Screen
        name="llm-settings"
        options={{
          title: t('llm.title'),
          presentation: 'modal',
          headerLeft: () => <CancelButton />,
        }}
      />
    </Stack>
  );
}

const styles = StyleSheet.create({
  startupError: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.two,
  },
});
