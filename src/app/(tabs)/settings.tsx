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
import { useNow } from '@/hooks/use-now';
import { useSyncState } from '@/hooks/use-sync-state';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/format';
import { addGoogleAccount, disconnectAccount, setCalendarVisible } from '@/services';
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

  const confirmDisconnect = (account: Account) => {
    Alert.alert(
      t('settings.disconnectConfirmTitle', { email: account.email }),
      t('settings.disconnectConfirmMessage'),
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
            onReconnect={connectGoogle}
            onDisconnect={confirmDisconnect}
          />
        ))}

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
      </ScrollView>
    </ThemedView>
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
