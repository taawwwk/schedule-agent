import { googleClientId } from '@/config';
import type { CalendarProvider } from '@/core/calendar-provider';
import type { Account, Calendar } from '@/core/models';
import { accountRepository, calendarRepository, itemRepository } from '@/db/client';
import { deviceSecureStorage } from '@/platform/secure-storage.device';
import { connectGoogleAccount } from '@/providers/calendar/google/connect-google-account';
import { createGoogleCalendarProvider } from '@/providers/calendar/google/google-calendar-provider';
import { revokeGoogleToken, type FetchLike } from '@/providers/calendar/google/google-oauth';
import {
  createGoogleTokenSource,
  googleCredentialsKey,
  readGoogleRefreshToken,
} from '@/providers/calendar/google/google-token-source';
import { createSyncController } from '@/sync/sync-controller';

/**
 * 앱의 조립 지점. 저장소, 보안 저장소, 캘린더 제공자, 동기화를 여기서 엮는다.
 * 화면은 이 파일이 내보내는 함수와 db/hooks만 쓴다.
 */

const fetchFn: FetchLike = (input, init) => fetch(input, init);
const now = () => new Date();

// 계정마다 제공자를 하나만 만들어, 토큰 갱신이 동시에 여러 번 일어나지 않게 한다.
const providers = new Map<string, CalendarProvider>();

function providerFor(account: Account): CalendarProvider {
  const cached = providers.get(account.id);
  if (cached) return cached;

  let provider: CalendarProvider;
  if (account.provider === 'google') {
    const clientId = googleClientId();
    if (!clientId) throw new Error('Google OAuth client ID is not configured');
    provider = createGoogleCalendarProvider({
      tokens: createGoogleTokenSource({
        accountId: account.id,
        clientId,
        storage: deviceSecureStorage,
        fetch: fetchFn,
        now,
      }),
      fetch: fetchFn,
    });
  } else {
    throw new Error(`Calendar provider not implemented: ${account.provider}`);
  }

  providers.set(account.id, provider);
  return provider;
}

export const syncController = createSyncController({
  accounts: accountRepository,
  calendars: calendarRepository,
  items: itemRepository,
  providerFor,
  now,
});

export type AddGoogleAccountResult =
  | 'connected'
  | 'cancelled'
  | 'missing-permissions'
  /** 빌드에 구글 OAuth 클라이언트 ID가 설정되지 않았다. */
  | 'not-configured';

/** 구글 계정을 연결(또는 다시 연결)하고, 성공하면 바로 동기화를 시작한다. */
export async function addGoogleAccount(): Promise<AddGoogleAccountResult> {
  const clientId = googleClientId();
  if (!clientId) return 'not-configured';

  const result = await connectGoogleAccount({
    clientId,
    accounts: accountRepository,
    storage: deviceSecureStorage,
    fetch: fetchFn,
    now,
  });
  if (result.status === 'connected') void syncController.syncNow();
  return result.status;
}

/** 계정 연결을 해제한다. 이 기기의 일정 캐시와 자격 증명을 지우고, 구글 쪽 접근 권한도 취소한다. */
export async function disconnectAccount(account: Account): Promise<void> {
  if (account.provider === 'google') {
    const refreshToken = await readGoogleRefreshToken(deviceSecureStorage, account.id);
    // 권한 취소는 실패해도(오프라인 등) 로컬 삭제는 계속한다.
    if (refreshToken) await revokeGoogleToken(refreshToken, fetchFn).catch(() => undefined);
    await deviceSecureStorage.delete(googleCredentialsKey(account.id));
  }
  await accountRepository.delete(account.id);
  providers.delete(account.id);
  syncController.forget(account.id);
}

/** 캘린더 표시 여부를 바꾼다. 켜면 그 캘린더의 일정을 가져온다. */
export async function setCalendarVisible(calendar: Calendar, visible: boolean): Promise<void> {
  await calendarRepository.setVisible(calendar.id, visible);
  if (visible) void syncController.syncNow();
}
