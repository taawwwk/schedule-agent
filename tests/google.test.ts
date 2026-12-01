import { describe, expect, it } from 'vitest';

import { AuthExpiredError, SyncTokenExpiredError } from '@/core/calendar-provider';
import { createMemorySecureStorage } from '@/platform/secure-storage';
import {
  createGoogleCalendarProvider,
  GoogleCalendarApiError,
} from '@/providers/calendar/google/google-calendar-provider';
import {
  exchangeGoogleCode,
  GOOGLE_REQUIRED_SCOPES,
  googleRedirectUri,
  missingScopes,
  refreshGoogleAccessToken,
} from '@/providers/calendar/google/google-oauth';
import {
  createGoogleTokenSource,
  googleCredentialsKey,
  saveGoogleCredentials,
} from '@/providers/calendar/google/google-token-source';

import { fakeFetch } from './helpers';

const NOW = new Date('2026-11-16T09:00:00Z');
const staticTokens = { getAccessToken: async () => 'access-1' };
const timeZone = () => 'Asia/Seoul';

describe('구글 OAuth', () => {
  it('리디렉션 주소는 클라이언트 ID를 뒤집은 스킴을 쓴다', () => {
    expect(googleRedirectUri('123-abc.apps.googleusercontent.com')).toBe(
      'com.googleusercontent.apps.123-abc:/oauthredirect',
    );
  });

  it('인가 코드를 PKCE 검증값과 함께 토큰으로 바꾼다', async () => {
    const { fetchFn, calls } = fakeFetch([
      {
        body: {
          access_token: 'at',
          expires_in: 3600,
          refresh_token: 'rt',
          scope: `openid ${GOOGLE_REQUIRED_SCOPES.join(' ')}`,
        },
      },
    ]);

    const tokens = await exchangeGoogleCode(
      { clientId: 'cid', code: 'code-1', codeVerifier: 'verifier-1', redirectUri: 'app:/cb' },
      fetchFn,
      NOW,
    );

    expect(tokens).toMatchObject({ accessToken: 'at', refreshToken: 'rt' });
    expect(tokens.expiresAt).toEqual(new Date('2026-11-16T10:00:00Z'));
    expect(missingScopes(tokens.scopes)).toEqual([]);

    const body = new URLSearchParams(String(calls[0].init?.body));
    expect(Object.fromEntries(body)).toEqual({
      grant_type: 'authorization_code',
      client_id: 'cid',
      code: 'code-1',
      code_verifier: 'verifier-1',
      redirect_uri: 'app:/cb',
    });
  });

  it('사용자가 캘린더 권한을 빼면 빠진 권한을 알려준다', () => {
    expect(missingScopes(['openid', 'email', GOOGLE_REQUIRED_SCOPES[0]])).toEqual([
      GOOGLE_REQUIRED_SCOPES[1],
    ]);
  });

  it('리프레시 토큰이 무효면 AuthExpiredError', async () => {
    const { fetchFn } = fakeFetch([{ status: 400, body: { error: 'invalid_grant' } }]);
    await expect(
      refreshGoogleAccessToken({ clientId: 'cid', refreshToken: 'rt' }, fetchFn, NOW),
    ).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('그 밖의 토큰 오류는 일반 오류', async () => {
    const { fetchFn } = fakeFetch([{ status: 500, body: { error: 'server_error' } }]);
    const promise = refreshGoogleAccessToken({ clientId: 'cid', refreshToken: 'rt' }, fetchFn, NOW);
    await expect(promise).rejects.not.toBeInstanceOf(AuthExpiredError);
  });
});

describe('구글 토큰 소스', () => {
  async function setup(expiresAt: Date, responses: Parameters<typeof fakeFetch>[0] = []) {
    const storage = createMemorySecureStorage();
    await saveGoogleCredentials(storage, 'acc', {
      accessToken: 'old-access',
      refreshToken: 'refresh-1',
      expiresAt,
      scopes: [],
    });
    const { fetchFn, calls } = fakeFetch(responses);
    const source = createGoogleTokenSource({
      accountId: 'acc',
      clientId: 'cid',
      storage,
      fetch: fetchFn,
      now: () => NOW,
    });
    return { storage, source, calls };
  }

  it('만료 전이면 저장된 액세스 토큰을 그대로 쓴다', async () => {
    const { source, calls } = await setup(new Date('2026-11-16T09:30:00Z'));
    expect(await source.getAccessToken()).toBe('old-access');
    expect(calls).toHaveLength(0);
  });

  it('만료되었으면 갱신하고 저장한다. 리프레시 토큰은 유지한다', async () => {
    const { source, storage, calls } = await setup(new Date('2026-11-16T09:00:30Z'), [
      { body: { access_token: 'new-access', expires_in: 3600 } },
    ]);

    expect(await source.getAccessToken()).toBe('new-access');
    expect(calls).toHaveLength(1);

    const stored = JSON.parse((await storage.get(googleCredentialsKey('acc')))!);
    expect(stored).toMatchObject({ accessToken: 'new-access', refreshToken: 'refresh-1' });
    // 다음 호출은 새로 저장된 토큰을 쓴다.
    expect(await source.getAccessToken()).toBe('new-access');
    expect(calls).toHaveLength(1);
  });

  it('동시에 여러 번 요청해도 갱신은 한 번만 한다', async () => {
    const { source, calls } = await setup(new Date('2026-11-16T08:00:00Z'), [
      { body: { access_token: 'new-access', expires_in: 3600 } },
    ]);
    const tokens = await Promise.all([source.getAccessToken(), source.getAccessToken()]);
    expect(tokens).toEqual(['new-access', 'new-access']);
    expect(calls).toHaveLength(1);
  });

  it('저장된 자격 증명이 없으면 AuthExpiredError', async () => {
    const source = createGoogleTokenSource({
      accountId: 'missing',
      clientId: 'cid',
      storage: createMemorySecureStorage(),
      fetch: fakeFetch([]).fetchFn,
      now: () => NOW,
    });
    await expect(source.getAccessToken()).rejects.toBeInstanceOf(AuthExpiredError);
  });
});

describe('구글 캘린더 제공자', () => {
  it('캘린더 목록을 페이지를 넘겨 가며 읽고, 삭제된 캘린더는 뺀다', async () => {
    const { fetchFn, calls } = fakeFetch([
      {
        body: {
          items: [
            {
              id: 'a@example.com',
              summary: '원래 이름',
              summaryOverride: '내 이름',
              backgroundColor: '#ff0000',
              accessRole: 'owner',
            },
            { id: 'gone', summary: '삭제됨', deleted: true },
          ],
          nextPageToken: 'p2',
        },
      },
      { body: { items: [{ id: 'b', summary: '업무', accessRole: 'reader' }] } },
    ]);
    const provider = createGoogleCalendarProvider({ tokens: staticTokens, fetch: fetchFn, timeZone });

    expect(await provider.listCalendars()).toEqual([
      { externalId: 'a@example.com', name: '내 이름', color: '#ff0000', readOnly: false },
      { externalId: 'b', name: '업무', color: null, readOnly: true },
    ]);
    expect(new URL(calls[1].url).searchParams.get('pageToken')).toBe('p2');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer access-1');
  });

  it('전체 가져오기: 시각 있는 일정, 종일 일정, 취소된 일정을 구분한다', async () => {
    const { fetchFn, calls } = fakeFetch([
      {
        body: {
          items: [
            {
              id: 'timed',
              etag: '"v1"',
              summary: '회의',
              start: { dateTime: '2026-11-17T10:00:00+09:00' },
              end: { dateTime: '2026-11-17T11:00:00+09:00' },
              recurringEventId: 'series-1',
            },
            { id: 'allday', start: { date: '2026-11-18' }, end: { date: '2026-11-20' } },
            { id: 'cancelled', status: 'cancelled' },
          ],
          nextSyncToken: 'sync-1',
        },
      },
    ]);
    const provider = createGoogleCalendarProvider({ tokens: staticTokens, fetch: fetchFn, timeZone });

    const changes = await provider.fetchAllEvents('cal/1', {
      from: new Date('2026-08-01T00:00:00Z'),
      to: new Date('2027-11-01T00:00:00Z'),
    });

    expect(changes).toEqual({
      upserted: [
        {
          externalId: 'timed',
          title: '회의',
          startAt: new Date('2026-11-17T01:00:00Z'),
          endAt: new Date('2026-11-17T02:00:00Z'),
          allDay: false,
          recurringEventId: 'series-1',
          etag: '"v1"',
        },
        {
          externalId: 'allday',
          title: '',
          startAt: new Date('2026-11-18T00:00:00Z'),
          endAt: new Date('2026-11-20T00:00:00Z'),
          allDay: true,
          recurringEventId: null,
          etag: null,
        },
      ],
      deletedExternalIds: ['cancelled'],
      nextSyncToken: 'sync-1',
    });

    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/calendar/v3/calendars/cal%2F1/events');
    expect(url.searchParams.get('singleEvents')).toBe('true');
    expect(url.searchParams.get('timeMin')).toBe('2026-08-01T00:00:00.000Z');
    expect(url.searchParams.get('timeMax')).toBe('2027-11-01T00:00:00.000Z');
  });

  it('증분 가져오기는 동기화 토큰만 보내고, 여러 페이지를 합친다', async () => {
    const event = (id: string) => ({
      id,
      start: { dateTime: '2026-11-17T10:00:00Z' },
      end: { dateTime: '2026-11-17T11:00:00Z' },
    });
    const { fetchFn, calls } = fakeFetch([
      { body: { items: [event('e1')], nextPageToken: 'p2' } },
      { body: { items: [event('e2')], nextSyncToken: 'sync-2' } },
    ]);
    const provider = createGoogleCalendarProvider({ tokens: staticTokens, fetch: fetchFn, timeZone });

    const changes = await provider.fetchEventChanges('cal', 'sync-1');

    expect(changes.upserted.map((e) => e.externalId)).toEqual(['e1', 'e2']);
    expect(changes.nextSyncToken).toBe('sync-2');
    const first = new URL(calls[0].url).searchParams;
    expect(first.get('syncToken')).toBe('sync-1');
    expect(first.has('timeMin')).toBe(false);
  });

  it('410이면 SyncTokenExpiredError', async () => {
    const { fetchFn } = fakeFetch([{ status: 410, body: {} }]);
    const provider = createGoogleCalendarProvider({ tokens: staticTokens, fetch: fetchFn, timeZone });
    await expect(provider.fetchEventChanges('cal', 'old')).rejects.toBeInstanceOf(
      SyncTokenExpiredError,
    );
  });

  it('401이면 토큰을 강제로 갱신해 한 번 다시 시도한다', async () => {
    const { fetchFn, calls } = fakeFetch([{ status: 401, body: {} }, { body: { items: [] } }]);
    const requested: boolean[] = [];
    const provider = createGoogleCalendarProvider({
      tokens: {
        getAccessToken: async (options) => {
          requested.push(options?.forceRefresh ?? false);
          return options?.forceRefresh ? 'fresh' : 'stale';
        },
      },
      fetch: fetchFn,
      timeZone,
    });

    expect(await provider.listCalendars()).toEqual([]);
    expect(requested).toEqual([false, true]);
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBe('Bearer fresh');
  });

  it('다시 시도해도 401이면 AuthExpiredError', async () => {
    const { fetchFn } = fakeFetch([{ status: 401, body: {} }, { status: 401, body: {} }]);
    const provider = createGoogleCalendarProvider({ tokens: staticTokens, fetch: fetchFn, timeZone });
    await expect(provider.listCalendars()).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('그 밖의 오류는 상태 코드를 담아 던진다', async () => {
    const { fetchFn } = fakeFetch([{ status: 403, body: { error: 'forbidden' } }]);
    const provider = createGoogleCalendarProvider({ tokens: staticTokens, fetch: fetchFn, timeZone });
    await expect(provider.listCalendars()).rejects.toMatchObject({
      name: GoogleCalendarApiError.name,
      status: 403,
    });
  });
});
