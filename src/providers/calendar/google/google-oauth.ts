import { AuthExpiredError } from '../../../core/calendar-provider';

/**
 * 구글 OAuth 토큰 요청. 기기에서 구글 서버로 직접 보낸다(자체 서버 없음).
 * 이 파일은 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 * 사용자에게 로그인 화면을 띄우는 부분은 connect-google-account.ts에 있다.
 */

export const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOCATION_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

const CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

/** 캘린더 기능에 꼭 필요한 권한. 사용자가 동의 화면에서 빼면 연결을 거부한다. */
export const GOOGLE_REQUIRED_SCOPES = [CALENDAR_LIST_SCOPE, CALENDAR_EVENTS_SCOPE] as const;

/** 로그인 때 요청하는 권한 전체. email은 어느 계정인지 표시하는 데만 쓴다. */
export const GOOGLE_SCOPES = ['openid', 'email', ...GOOGLE_REQUIRED_SCOPES] as const;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface GoogleTokens {
  accessToken: string;
  /** 액세스 토큰이 만료되는 시각. */
  expiresAt: Date;
  /** 갱신 요청의 응답에는 없을 수 있다. */
  refreshToken: string | null;
  /** 실제로 허용된 권한. */
  scopes: string[];
}

/** iOS 클라이언트 ID(`xxx.apps.googleusercontent.com`)에서 구글이 요구하는 리디렉션 주소를 만든다. */
export function googleRedirectUri(clientId: string): string {
  return `${googleRedirectScheme(clientId)}:/oauthredirect`;
}

/** 앱이 등록해야 하는 URL 스킴. 클라이언트 ID를 점 단위로 뒤집은 값이다. */
export function googleRedirectScheme(clientId: string): string {
  return clientId.split('.').reverse().join('.');
}

export function missingScopes(granted: readonly string[]): string[] {
  return GOOGLE_REQUIRED_SCOPES.filter((scope) => !granted.includes(scope));
}

async function postForm(
  fetchFn: FetchLike,
  url: string,
  params: Record<string, string>,
): Promise<Response> {
  return fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
}

async function parseTokenResponse(response: Response, now: Date): Promise<GoogleTokens> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    // invalid_grant: 리프레시 토큰이 만료되었거나 사용자가 접근을 취소했다.
    if (body.error === 'invalid_grant') throw new AuthExpiredError();
    throw new Error(`Google token request failed: ${response.status} ${String(body.error ?? '')}`);
  }
  if (typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
    throw new Error('Google token response is missing access_token or expires_in');
  }
  return {
    accessToken: body.access_token,
    expiresAt: new Date(now.getTime() + body.expires_in * 1000),
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
    scopes: typeof body.scope === 'string' ? body.scope.split(' ') : [],
  };
}

/** 로그인 화면에서 받은 인가 코드를 토큰으로 바꾼다(PKCE). */
export async function exchangeGoogleCode(
  params: { clientId: string; code: string; codeVerifier: string; redirectUri: string },
  fetchFn: FetchLike,
  now: Date,
): Promise<GoogleTokens> {
  const response = await postForm(fetchFn, GOOGLE_TOKEN_ENDPOINT, {
    grant_type: 'authorization_code',
    client_id: params.clientId,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
  });
  return parseTokenResponse(response, now);
}

/** 리프레시 토큰으로 새 액세스 토큰을 받는다. 리프레시 토큰이 무효면 AuthExpiredError. */
export async function refreshGoogleAccessToken(
  params: { clientId: string; refreshToken: string },
  fetchFn: FetchLike,
  now: Date,
): Promise<GoogleTokens> {
  const response = await postForm(fetchFn, GOOGLE_TOKEN_ENDPOINT, {
    grant_type: 'refresh_token',
    client_id: params.clientId,
    refresh_token: params.refreshToken,
  });
  return parseTokenResponse(response, now);
}

/** 구글 쪽에서 앱의 접근 권한을 취소한다. 계정 연결을 해제할 때 부른다. */
export async function revokeGoogleToken(token: string, fetchFn: FetchLike): Promise<void> {
  const response = await postForm(fetchFn, GOOGLE_REVOCATION_ENDPOINT, { token });
  if (!response.ok) throw new Error(`Google token revocation failed: ${response.status}`);
}

/** 로그인한 계정의 이메일 주소. */
export async function fetchGoogleEmail(accessToken: string, fetchFn: FetchLike): Promise<string> {
  const response = await fetchFn(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || typeof body.email !== 'string') {
    throw new Error(`Google userinfo request failed: ${response.status}`);
  }
  return body.email;
}
