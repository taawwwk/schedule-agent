import { AuthRequest, Prompt } from 'expo-auth-session';

import type { Account } from '@/core/models';
import type { AccountRepository } from '@/core/repositories';
import type { SecureStorage } from '@/platform/secure-storage';

import {
  GOOGLE_AUTHORIZATION_ENDPOINT,
  GOOGLE_SCOPES,
  exchangeGoogleCode,
  fetchGoogleEmail,
  googleRedirectUri,
  missingScopes,
  type FetchLike,
} from './google-oauth';
import { saveGoogleCredentials } from './google-token-source';

export type ConnectGoogleResult =
  | { status: 'connected'; account: Account }
  | { status: 'cancelled' }
  /** 사용자가 동의 화면에서 캘린더 권한을 빼고 진행했다. */
  | { status: 'missing-permissions' };

/**
 * 구글 로그인 화면을 띄워 계정을 연결한다(OAuth 인가 코드 + PKCE).
 * 같은 계정을 다시 연결하면 기존 계정의 자격 증명만 새로 저장한다.
 */
export async function connectGoogleAccount(deps: {
  clientId: string;
  accounts: AccountRepository;
  storage: SecureStorage;
  fetch: FetchLike;
  now: () => Date;
}): Promise<ConnectGoogleResult> {
  const redirectUri = googleRedirectUri(deps.clientId);
  const request = new AuthRequest({
    clientId: deps.clientId,
    scopes: [...GOOGLE_SCOPES],
    redirectUri,
    usePKCE: true,
    // 이미 로그인된 계정으로 바로 넘어가지 않고, 연결할 계정을 고르게 한다.
    prompt: Prompt.SelectAccount,
  });

  const result = await request.promptAsync({
    authorizationEndpoint: GOOGLE_AUTHORIZATION_ENDPOINT,
  });

  if (result.type === 'cancel' || result.type === 'dismiss') return { status: 'cancelled' };
  if (result.type !== 'success') {
    const detail = result.type === 'error' ? (result.error?.message ?? result.errorCode) : null;
    throw new Error(`Google sign-in failed: ${result.type}${detail ? ` (${detail})` : ''}`);
  }
  if (!result.params.code || !request.codeVerifier) {
    throw new Error('Google sign-in returned no authorization code');
  }

  const tokens = await exchangeGoogleCode(
    {
      clientId: deps.clientId,
      code: result.params.code,
      codeVerifier: request.codeVerifier,
      redirectUri,
    },
    deps.fetch,
    deps.now(),
  );

  if (missingScopes(tokens.scopes).length > 0) return { status: 'missing-permissions' };
  if (!tokens.refreshToken) throw new Error('Google sign-in returned no refresh token');

  const email = await fetchGoogleEmail(tokens.accessToken, deps.fetch);
  const account =
    (await deps.accounts.findByEmail('google', email)) ??
    (await deps.accounts.create('google', email));

  await saveGoogleCredentials(deps.storage, account.id, {
    ...tokens,
    refreshToken: tokens.refreshToken,
  });
  return { status: 'connected', account };
}
