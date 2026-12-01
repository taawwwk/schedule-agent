import { AuthExpiredError, type CalendarProvider } from '../../../core/calendar-provider';
import type { Account } from '../../../core/models';
import type { AccountRepository } from '../../../core/repositories';
import type { SecureStorage } from '../../../platform/secure-storage';
import { createCalDavCalendarProvider } from '../caldav/caldav-calendar-provider';
import { createCalDavClient, type CalDavCredentials, type FetchLike } from '../caldav/caldav-client';

/**
 * iCloud 캘린더 연결. iCloud는 CalDAV 서버이고, Apple ID와 "앱 암호"로 로그인한다.
 * (Apple 계정의 실제 암호는 쓰지 않는다. 앱 암호는 account.apple.com에서 만들고 언제든 취소할 수 있다.)
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

export const ICLOUD_CALDAV_URL = 'https://caldav.icloud.com/';

/** 보안 저장소에 계정별로 저장하는 iCloud 자격 증명. */
interface StoredICloudCredentials {
  appleId: string;
  appPassword: string;
}

export function icloudCredentialsKey(accountId: string): string {
  return `icloud.credentials.${accountId}`;
}

function clientWith(getCredentials: () => Promise<CalDavCredentials>, fetchFn: FetchLike) {
  return createCalDavClient({ serverUrl: ICLOUD_CALDAV_URL, getCredentials, fetch: fetchFn });
}

/** 저장된 자격 증명으로 동작하는 iCloud 캘린더 제공자. */
export function createICloudCalendarProvider(deps: {
  accountId: string;
  storage: SecureStorage;
  fetch: FetchLike;
  now: () => Date;
}): CalendarProvider {
  const client = clientWith(async () => {
    const raw = await deps.storage.get(icloudCredentialsKey(deps.accountId));
    if (!raw) throw new AuthExpiredError('no stored credentials');
    const stored = JSON.parse(raw) as StoredICloudCredentials;
    return { username: stored.appleId, password: stored.appPassword };
  }, deps.fetch);
  return createCalDavCalendarProvider(client, { now: deps.now });
}

/**
 * Apple ID와 앱 암호가 맞는지 서버에 확인한 뒤 계정을 연결한다.
 * 암호가 틀리면 AuthExpiredError를 던지고 아무것도 저장하지 않는다.
 * 같은 Apple ID를 다시 연결하면 기존 계정의 자격 증명만 새로 저장한다.
 */
export async function connectICloudAccount(deps: {
  appleId: string;
  appPassword: string;
  accounts: AccountRepository;
  storage: SecureStorage;
  fetch: FetchLike;
}): Promise<Account> {
  const appleId = deps.appleId.trim();
  // 앱 암호는 "abcd-efgh-ijkl-mnop" 형태다. 붙여 넣을 때 섞여 든 공백을 없앤다.
  const appPassword = deps.appPassword.replace(/\s+/g, '');

  // 캘린더 목록까지 읽어 보아 로그인이 실제로 되는지 확인한다.
  const client = clientWith(async () => ({ username: appleId, password: appPassword }), deps.fetch);
  await client.listCalendars(await client.discoverCalendarHome());

  const account =
    (await deps.accounts.findByEmail('icloud', appleId)) ??
    (await deps.accounts.create('icloud', appleId));

  const stored: StoredICloudCredentials = { appleId, appPassword };
  await deps.storage.set(icloudCredentialsKey(account.id), JSON.stringify(stored));
  return account;
}
