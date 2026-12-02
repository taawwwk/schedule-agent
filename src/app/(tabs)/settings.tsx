import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { ScreenHeader } from '@/components/screen-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import type { Account, Calendar } from '@/core/models';
import { useAccounts, useCalendars } from '@/db/hooks';
import { canUse } from '@/entitlements';
import { useLlmConsent, useLlmSettings } from '@/hooks/use-llm';
import { useNow } from '@/hooks/use-now';
import { useSyncState } from '@/hooks/use-sync-state';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/format';
import {
  addGoogleAccount,
  disconnectAccount,
  setCalendarVisible,
  setDefaultCalendar,
} from '@/services';
import type { AccountSyncResult } from '@/sync/sync-engine';

export default function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const accounts = useAccounts();
  const calendars = useCalendars();
  const { syncing, results } = useSyncState();
  const [connecting, setConnecting] = useState(false);

  const connectGoogle = async () => {
    setConnecting(true);
    try {
      const result = await addGoogleAccount();
      if (result === 'not-configured') {
        Alert.alert(
          t('settings.googleNotConfiguredTitle'),
          t('settings.googleNotConfiguredMessage'),
        );
      } else if (result === 'missing-permissions') {
        Alert.alert(t('settings.missingPermissionsTitle'), t('settings.missingPermissionsMessage'));
      }
    } catch (error) {
      Alert.alert(
        t('settings.connectErrorTitle'),
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setConnecting(false);
    }
  };

  const openICloudForm = (appleId?: string) => {
    router.push({ pathname: '/account/icloud', params: appleId ? { appleId } : {} });
  };

  const confirmDisconnect = (account: Account) => {
    Alert.alert(
      t('settings.disconnectConfirmTitle', { email: account.email }),
      t(`settings.disconnectConfirmMessage.${account.provider}`),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.disconnect'),
          style: 'destructive',
          onPress: () => void disconnectAccount(account),
        },
      ],
    );
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title={t('settings.title')} />

      <ScrollView contentContainerStyle={styles.content}>
        {canUse('llm.use') && <AiSection />}

        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('settings.accounts')}
        </ThemedText>

        {accounts.length === 0 && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('settings.noAccounts')}
          </ThemedText>
        )}

        {accounts.map((account) => (
          <AccountCard
            key={account.id}
            account={account}
            calendars={calendars.filter((calendar) => calendar.accountId === account.id)}
            syncing={syncing}
            result={results[account.id]}
            onReconnect={() =>
              account.provider === 'google' ? void connectGoogle() : openICloudForm(account.email)
            }
            onDisconnect={confirmDisconnect}
          />
        ))}

        <DefaultCalendarPicker calendars={calendars} accounts={accounts} />

        {canUse('calendar.connect') && (
          <Pressable
            accessibilityRole="button"
            disabled={connecting}
            onPress={connectGoogle}
            style={[styles.button, { backgroundColor: theme.tint, opacity: connecting ? 0.5 : 1 }]}>
            <ThemedText type="smallBold" style={{ color: theme.onTint }}>
              {t('settings.addGoogle')}
            </ThemedText>
          </Pressable>
        )}

        {canUse('calendar.connect') && (
          <Pressable
            accessibilityRole="button"
            onPress={() => openICloudForm()}
            style={[styles.button, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold" themeColor="tint">
              {t('settings.addICloud')}
            </ThemedText>
          </Pressable>
        )}
      </ScrollView>
    </ThemedView>
  );
}

/** AI 비서의 현재 상태(동의 여부, 제공사와 모델)와 설정 화면으로 가는 버튼. */
function AiSection() {
  const { t } = useTranslation();
  const consent = useLlmConsent();
  const { settings } = useLlmSettings();

  return (
    <View style={styles.section}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {t('settings.ai')}
      </ThemedText>
      <ThemedView type="backgroundElement" style={styles.card}>
        <View>
          <ThemedText type="smallBold">
            {t(consent.status === 'granted' ? 'settings.aiEnabled' : 'settings.aiDisabled')}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t(`llm.providers.${settings.provider}`)} · {settings.model}
          </ThemedText>
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push('/llm-settings')}>
          <ThemedText type="smallBold" themeColor="tint">
            {t('settings.aiOpen')}
          </ThemedText>
        </Pressable>
      </ThemedView>
    </View>
  );
}

/** 새 일정을 만들 때 기본으로 고를 캘린더. 쓸 수 있고 화면에 보이는 캘린더 중에서 고른다. */
function DefaultCalendarPicker({
  calendars,
  accounts,
}: {
  calendars: Calendar[];
  accounts: Account[];
}) {
  const { t } = useTranslation();
  const theme = useTheme();

  const writable = calendars.filter((calendar) => !calendar.readOnly && calendar.visible);
  if (writable.length === 0) return null;
  // 따로 정하지 않았으면 목록의 첫 캘린더가 기본이다(새 일정 화면과 같은 규칙).
  const current = writable.find((calendar) => calendar.isDefault) ?? writable[0];

  return (
    <View style={styles.section}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {t('settings.defaultCalendar')}
      </ThemedText>
      <ThemedView type="backgroundElement" style={styles.card}>
        {writable.map((calendar) => {
          const selected = calendar.id === current.id;
          return (
            <Pressable
              key={calendar.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => void setDefaultCalendar(calendar)}
              style={styles.calendarRow}>
              <View style={[styles.calendarDot, { backgroundColor: calendar.color ?? theme.tint }]} />
              <View style={styles.calendarName}>
                <ThemedText type="small" numberOfLines={1}>
                  {calendar.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {accounts.find((account) => account.id === calendar.accountId)?.email}
                </ThemedText>
              </View>
              {selected && (
                <ThemedText type="smallBold" themeColor="tint">
                  ✓
                </ThemedText>
              )}
            </Pressable>
          );
        })}
      </ThemedView>
    </View>
  );
}

interface AccountCardProps {
  account: Account;
  calendars: Calendar[];
  syncing: boolean;
  result: AccountSyncResult | undefined;
  onReconnect: () => void;
  onDisconnect: (account: Account) => void;
}

function AccountCard({ account, calendars, syncing, result, onReconnect, onDisconnect }: AccountCardProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const now = useNow();

  const failed = result !== undefined && !result.ok;
  const needsReauth = failed && result.reason === 'auth';

  let status: string;
  if (syncing) status = t('settings.syncing');
  else if (needsReauth) status = t('settings.reauthNeeded');
  else if (failed) status = t('settings.syncFailed');
  else if (account.lastSyncedAt) {
    status = t('settings.lastSynced', {
      date: formatDateTime(account.lastSyncedAt, i18n.language, now),
    });
  } else status = t('settings.neverSynced');

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <View>
        <ThemedText type="smallBold">{account.email}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t(`settings.provider.${account.provider}`)}
        </ThemedText>
        <ThemedText type="small" themeColor={failed && !syncing ? 'danger' : 'textSecondary'}>
          {status}
        </ThemedText>
      </View>

      {needsReauth && (
        <Pressable accessibilityRole="button" onPress={onReconnect}>
          <ThemedText type="smallBold" themeColor="tint">
            {t('settings.reconnect')}
          </ThemedText>
        </Pressable>
      )}

      <View style={[styles.calendars, { borderTopColor: theme.border }]}>
        <ThemedText type="small" themeColor="textSecondary">
          {t(calendars.length > 0 ? 'settings.calendars' : 'settings.noCalendars')}
        </ThemedText>
        {calendars.map((calendar) => (
          <View key={calendar.id} style={styles.calendarRow}>
            <View style={[styles.calendarDot, { backgroundColor: calendar.color ?? theme.tint }]} />
            <ThemedText type="small" numberOfLines={1} style={styles.calendarName}>
              {calendar.name}
              {calendar.readOnly && (
                <ThemedText type="small" themeColor="textSecondary">
                  {`  ${t('settings.readOnly')}`}
                </ThemedText>
              )}
            </ThemedText>
            <Switch
              accessibilityLabel={calendar.name}
              value={calendar.visible}
              onValueChange={(visible) => void setCalendarVisible(calendar, visible)}
              trackColor={{ true: theme.tint }}
            />
          </View>
        ))}
      </View>

      <Pressable accessibilityRole="button" onPress={() => onDisconnect(account)}>
        <ThemedText type="smallBold" themeColor="danger">
          {t('settings.disconnect')}
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.three,
    gap: Spacing.three,
  },
  section: {
    gap: Spacing.two,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.three,
  },
  calendars: {
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  calendarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 36,
  },
  calendarDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  calendarName: {
    flex: 1,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: Spacing.two,
  },
});
