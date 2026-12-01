import '@/i18n';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useColorScheme } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useDatabaseMigrations } from '@/db/hooks';
import { syncController } from '@/services';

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

  // 앱을 실행하면 DB 준비가 끝난 뒤 외부 캘린더를 한 번 가져온다.
  useEffect(() => {
    if (success) void syncController.syncNow();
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
      </Stack>
    </ThemeProvider>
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
