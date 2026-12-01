import { AuthExpiredError } from '../../../core/calendar-provider';
import type { SecureStorage } from '../../../platform/secure-storage';
import { refreshGoogleAccessToken, type FetchLike, type GoogleTokens } from './google-oauth';

/** 보안 저장소에 계정별로 저장하는 구글 자격 증명. */
interface StoredGoogleCredentials {
  refreshToken: string;
  accessToken: string;
  /** epoch 밀리초 */
  accessTokenExpiresAt: number;
}

/** 만료 직전의 토큰을 쓰다가 요청 도중 만료되는 일을 피하려고 두는 여유. */
const EXPIRY_MARGIN_MS = 60_000;

export function googleCredentialsKey(accountId: string): string {
  return `google.credentials.${accountId}`;
}

export async function saveGoogleCredentials(
  storage: SecureStorage,
  accountId: string,
  tokens: GoogleTokens & { refreshToken: string },
): Promise<void> {
  const stored: StoredGoogleCredentials = {
    refreshToken: tokens.refreshToken,
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: tokens.expiresAt.getTime(),
  };
  await storage.set(googleCredentialsKey(accountId), JSON.stringify(stored));
}

export async function readGoogleRefreshToken(
  storage: SecureStorage,
  accountId: string,
): Promise<string | null> {
  const raw = await storage.get(googleCredentialsKey(accountId));
  return raw ? (JSON.parse(raw) as StoredGoogleCredentials).refreshToken : null;
}

export interface GoogleTokenSource {
  /** 유효한 액세스 토큰. 만료되었으면 갱신한다. 갱신할 수 없으면 AuthExpiredError. */
  getAccessToken(options?: { forceRefresh?: boolean }): Promise<string>;
}

export function createGoogleTokenSource(deps: {
  accountId: string;
  clientId: string;
  storage: SecureStorage;
  fetch: FetchLike;
  now: () => Date;
}): GoogleTokenSource {
  const key = googleCredentialsKey(deps.accountId);
  // 여러 요청이 동시에 만료를 발견해도 갱신은 한 번만 한다.
  let refreshing: Promise<string> | null = null;

  const refresh = async (stored: StoredGoogleCredentials): Promise<string> => {
    const tokens = await refreshGoogleAccessToken(
      { clientId: deps.clientId, refreshToken: stored.refreshToken },
      deps.fetch,
      deps.now(),
    );
    const updated: StoredGoogleCredentials = {
      refreshToken: tokens.refreshToken ?? stored.refreshToken,
      accessToken: tokens.accessToken,
      accessTokenExpiresAt: tokens.expiresAt.getTime(),
    };
    await deps.storage.set(key, JSON.stringify(updated));
    return updated.accessToken;
  };

  return {
    async getAccessToken({ forceRefresh = false } = {}) {
      if (refreshing) return refreshing;

      const raw = await deps.storage.get(key);
      if (!raw) throw new AuthExpiredError('no stored credentials');
      const stored = JSON.parse(raw) as StoredGoogleCredentials;

      const stillValid = stored.accessTokenExpiresAt - EXPIRY_MARGIN_MS > deps.now().getTime();
      if (stillValid && !forceRefresh) return stored.accessToken;

      // 저장소를 읽는 사이에 다른 호출이 먼저 갱신을 시작했을 수 있다.
      refreshing ??= refresh(stored).finally(() => {
        refreshing = null;
      });
      return refreshing;
    },
  };
}
