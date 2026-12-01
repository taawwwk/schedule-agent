import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useSyncState } from '@/hooks/use-sync-state';

/** 마지막 동기화가 실패한 계정이 있으면 한 줄로 알린다. 없으면 아무것도 그리지 않는다. */
export function SyncNotice() {
  const { t } = useTranslation();
  const { results } = useSyncState();

  const failures = Object.values(results).filter((result) => !result.ok);
  if (failures.length === 0) return null;

  const needsReauth = failures.some((result) => !result.ok && result.reason === 'auth');
  return (
    <ThemedView type="backgroundElement" style={styles.notice}>
      <ThemedText type="small" themeColor="danger">
        {t(needsReauth ? 'sync.reauthNeeded' : 'sync.failed')}
      </ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  notice: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
});
