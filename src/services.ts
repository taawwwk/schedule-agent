import { getCalendars } from 'expo-localization';

import { googleClientId } from '@/config';
import { AuthExpiredError, type CalendarProvider } from '@/core/calendar-provider';
import type { Account, Calendar, EventDraft } from '@/core/models';
import {
  accountRepository,
  calendarRepository,
  itemRepository,
  pendingChangeRepository,
  settingsRepository,
} from '@/db/client';
import { createLlmService } from '@/llm/llm-service';
import { deviceSecureStorage } from '@/platform/secure-storage.device';
import { connectGoogleAccount } from '@/providers/calendar/google/connect-google-account';
import { createGoogleCalendarProvider } from '@/providers/calendar/google/google-calendar-provider';
import { revokeGoogleToken, type FetchLike } from '@/providers/calendar/google/google-oauth';
import {
  createGoogleTokenSource,
  googleCredentialsKey,
  readGoogleRefreshToken,
} from '@/providers/calendar/google/google-token-source';
import {
  connectICloudAccount,
  createICloudCalendarProvider,
  icloudCredentialsKey,
} from '@/providers/calendar/icloud/icloud-account';
import { createEventEditor } from '@/sync/event-editor';
import { createSyncController } from '@/sync/sync-controller';

/**
 * 앱의 조립 지점. 저장소, 보안 저장소, 캘린더 제공자, 동기화를 여기서 엮는다.
 * 화면은 이 파일이 내보내는 함수와 db/hooks만 쓴다.
 */

const fetchFn: FetchLike = (input, init) => fetch(input, init);
const now = () => new Date();
/** 기기의 현재 시간대(IANA 이름). */
const deviceTimeZone = () => getCalendars()[0]?.timeZone ?? 'UTC';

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
      timeZone: deviceTimeZone,
    });
  } else {
    provider = createICloudCalendarProvider({
      accountId: account.id,
      storage: deviceSecureStorage,
      fetch: fetchFn,
      now,
    });
  }

  providers.set(account.id, provider);
  return provider;
}

export const syncController = createSyncController({
  accounts: accountRepository,
  calendars: calendarRepository,
  items: itemRepository,
  pending: pendingChangeRepository,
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

/**
 * Apple ID와 앱 암호로 iCloud 계정을 연결(또는 다시 연결)하고, 성공하면 바로 동기화를 시작한다.
 * 암호가 틀리면 'invalid-credentials'. 네트워크 오류 등은 그대로 던진다.
 */
export async function addICloudAccount(
  appleId: string,
  appPassword: string,
): Promise<'connected' | 'invalid-credentials'> {
  try {
    await connectICloudAccount({
      appleId,
      appPassword,
      accounts: accountRepository,
      storage: deviceSecureStorage,
      fetch: fetchFn,
    });
  } catch (error) {
    if (error instanceof AuthExpiredError) return 'invalid-credentials';
    throw error;
  }
  void syncController.syncNow();
  return 'connected';
}

/**
 * 계정 연결을 해제한다. 이 기기의 일정 캐시와 자격 증명을 지운다.
 * 구글은 접근 권한도 취소한다. iCloud 앱 암호는 사용자가 Apple 계정 페이지에서 직접 취소해야 한다.
 */
export async function disconnectAccount(account: Account): Promise<void> {
  if (account.provider === 'google') {
    const refreshToken = await readGoogleRefreshToken(deviceSecureStorage, account.id);
    // 권한 취소는 실패해도(오프라인 등) 로컬 삭제는 계속한다.
    if (refreshToken) await revokeGoogleToken(refreshToken, fetchFn).catch(() => undefined);
    await deviceSecureStorage.delete(googleCredentialsKey(account.id));
  } else {
    await deviceSecureStorage.delete(icloudCredentialsKey(account.id));
  }
  await accountRepository.delete(account.id);
  providers.delete(account.id);
  syncController.forget(account.id);
}

/** 새 일정을 만들 때 기본으로 고를 캘린더를 정한다. */
export async function setDefaultCalendar(calendar: Calendar): Promise<void> {
  await calendarRepository.setDefault(calendar.id);
}

/** 캘린더 표시 여부를 바꾼다. 켜면 그 캘린더의 일정을 가져온다. */
export async function setCalendarVisible(calendar: Calendar, visible: boolean): Promise<void> {
  await calendarRepository.setVisible(calendar.id, visible);
  if (visible) void syncController.syncNow();
}

const eventEditor = createEventEditor({ items: itemRepository, pending: pendingChangeRepository });

// 일정 변경은 화면(로컬 캐시)에 바로 반영되고, 원본 캘린더에는 이어지는 동기화가 보낸다.
// 오프라인이면 변경이 큐에 남아 있다가 다음 동기화 때 반영된다.

export async function createEvent(calendarId: string, draft: EventDraft): Promise<void> {
  await eventEditor.createEvent(calendarId, draft);
  void syncController.syncNow();
}

export async function updateEvent(itemId: string, draft: EventDraft): Promise<void> {
  await eventEditor.updateEvent(itemId, draft);
  void syncController.syncNow();
}

export async function deleteEvent(itemId: string): Promise<void> {
  await eventEditor.deleteEvent(itemId);
  void syncController.syncNow();
}

/**
 * LLM 사용의 관문. LLM을 부르는 코드는 llmService.getClient()로만 클라이언트를 얻는다.
 * 사용자가 AI 처리에 동의하지 않았거나 설정이 끝나지 않았으면 클라이언트를 내주지 않는다.
 */
export const llmService = createLlmService({
  settings: settingsRepository,
  storage: deviceSecureStorage,
  fetch: fetchFn,
  now,
});
