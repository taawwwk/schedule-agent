import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useSyncState } from '@/hooks/use-sync-state';
import { syncController } from '@/services';
import type { SyncNotice as Notice } from '@/sync/sync-engine';

function noticeKey(notice: Notice) {
  if (notice.kind === 'conflict') {
    return notice.changeKind === 'delete'
      ? 'sync.notice.conflictDelete'
      : 'sync.notice.conflictUpdate';
  }
  return notice.kind === 'gone' ? 'sync.notice.gone' : 'sync.notice.rejected';
}

/**
 * 동기화에서 사용자가 알아야 할 일을 화면 위쪽에 알린다. 알릴 것이 없으면 아무것도 그리지 않는다.
 * - 앱에서 한 변경을 원본 캘린더에 반영하지 못하고 버린 경우(충돌 등). 확인을 누르면 사라진다.
 * - 마지막 동기화가 실패한 계정이 있는 경우.
 */
export function SyncNotice() {
  const { t } = useTranslation();
  const { results, notices } = useSyncState();

  const failures = Object.values(results).filter((result) => !result.ok);
  const needsReauth = failures.some((result) => !result.ok && result.reason === 'auth');

  if (failures.length === 0 && notices.length === 0) return null;

  return (
    <>
      {notices.length > 0 && (
        <ThemedView type="backgroundElement" style={styles.notice}>
          {notices.map((notice, index) => (
            <ThemedText key={index} type="small">
              {t(noticeKey(notice), { title: notice.title })}
            </ThemedText>
          ))}
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => syncController.dismissNotices()}
            style={styles.dismiss}>
            <ThemedText type="smallBold" themeColor="tint">
              {t('sync.dismiss')}
            </ThemedText>
          </Pressable>
        </ThemedView>
      )}

      {failures.length > 0 && (
        <ThemedView type="backgroundElement" style={styles.notice}>
          <ThemedText type="small" themeColor="danger">
            {t(needsReauth ? 'sync.reauthNeeded' : 'sync.failed')}
          </ThemedText>
        </ThemedView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  notice: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
    gap: Spacing.two,
  },
  dismiss: {
    alignSelf: 'flex-end',
  },
});
