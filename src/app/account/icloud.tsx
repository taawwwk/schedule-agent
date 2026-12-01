import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addICloudAccount } from '@/services';

const APPLE_ACCOUNT_URL = 'https://account.apple.com/';

type ErrorKey = 'icloud.required' | 'icloud.invalidCredentials' | 'icloud.connectError';

/** Apple ID와 앱 암호를 받아 iCloud 캘린더를 연결한다. 다시 연결할 때는 Apple ID가 채워져 열린다. */
export default function ICloudAccountScreen() {
  const params = useLocalSearchParams<{ appleId?: string }>();
  const { t } = useTranslation();
  const theme = useTheme();

  const [appleId, setAppleId] = useState(params.appleId ?? '');
  const [appPassword, setAppPassword] = useState('');
  const [errorKey, setErrorKey] = useState<ErrorKey | null>(null);
  const [connecting, setConnecting] = useState(false);

  const connect = async () => {
    if (!appleId.trim() || !appPassword.trim()) {
      setErrorKey('icloud.required');
      return;
    }
    setConnecting(true);
    setErrorKey(null);
    try {
      const result = await addICloudAccount(appleId, appPassword);
      if (result === 'connected') {
        router.back();
        return;
      }
      setErrorKey('icloud.invalidCredentials');
    } catch {
      setErrorKey('icloud.connectError');
    }
    setConnecting(false);
  };

  const inputStyle = [styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <ThemedText type="small">{t('icloud.intro')}</ThemedText>

      <View style={styles.field}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('icloud.howTo')}
        </ThemedText>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(APPLE_ACCOUNT_URL)}>
          <ThemedText type="smallBold" themeColor="tint">
            {t('icloud.openAppleAccount')}
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('icloud.appleId')}
        </ThemedText>
        <TextInput
          value={appleId}
          onChangeText={(text) => {
            setAppleId(text);
            setErrorKey(null);
          }}
          placeholder={t('icloud.appleIdPlaceholder')}
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="username"
          style={inputStyle}
        />
      </View>

      <View style={styles.field}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('icloud.appPassword')}
        </ThemedText>
        <TextInput
          value={appPassword}
          onChangeText={(text) => {
            setAppPassword(text);
            setErrorKey(null);
          }}
          placeholder={t('icloud.appPasswordPlaceholder')}
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          // 앱 암호는 Apple 계정 암호가 아니므로, 키체인이 계정 암호를 채우거나 저장하지 않게 한다.
          textContentType="none"
          style={inputStyle}
        />
        <ThemedText type="small" themeColor="textSecondary">
          {t('icloud.storageNote')}
        </ThemedText>
      </View>

      {errorKey !== null && (
        <ThemedText type="small" themeColor="danger">
          {t(errorKey)}
        </ThemedText>
      )}

      <Pressable
        accessibilityRole="button"
        disabled={connecting}
        onPress={connect}
        style={[styles.button, { backgroundColor: theme.tint, opacity: connecting ? 0.5 : 1 }]}>
        <ThemedText type="smallBold" style={{ color: theme.onTint }}>
          {t(connecting ? 'icloud.connecting' : 'icloud.connect')}
        </ThemedText>
      </Pressable>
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
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: Spacing.two,
  },
});
