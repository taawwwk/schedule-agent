import { describe, expect, it } from 'vitest';

import { AuthExpiredError, SyncTokenExpiredError } from '@/core/calendar-provider';
import { createMemorySecureStorage } from '@/platform/secure-storage';
import { base64EncodeUtf8, basicAuthHeader } from '@/providers/calendar/caldav/basic-auth';
import { createCalDavCalendarProvider } from '@/providers/calendar/caldav/caldav-calendar-provider';
import {
  CalDavError,
  createCalDavClient,
  decodeXmlEntities,
  parseMultiStatus,
} from '@/providers/calendar/caldav/caldav-client';
import {
  connectICloudAccount,
  createICloudCalendarProvider,
  icloudCredentialsKey,
} from '@/providers/calendar/icloud/icloud-account';

import { createTestDatabase } from './helpers';

/** 미리 정해 둔 XML 응답을 차례로 돌려주는 가짜 fetch. */
function fakeDav(responses: { status?: number; body?: string }[]) {
  const calls: { url: string; method?: string; headers: Record<string, string>; body: string }[] = [];
  const queue = [...responses];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: String(init?.body ?? ''),
    });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request: ${init?.method} ${url}`);
    return new Response(next.body ?? '', { status: next.status ?? 207 });
  };
  return { fetchFn, calls };
}

const multistatus = (...responses: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><multistatus xmlns="DAV:">${responses.join('')}</multistatus>`;

const PRINCIPAL = multistatus(
  '<response><href>/</href><propstat><prop><current-user-principal><href>/1234567/principal/</href></current-user-principal></prop><status>HTTP/1.1 200 OK</status></propstat></response>',
);

const HOME_SET = multistatus(
  '<response><href>/1234567/principal/</href><propstat><prop><calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">https://p42-caldav.icloud.com:443/1234567/calendars/</href></calendar-home-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>',
);

// iCloud 응답을 본뜬 것: 홈 자체, 일정 캘린더 둘, 미리 알림 목록, 받은 편지함.
const CALENDAR_LIST = multistatus(
  '<response><href>/1234567/calendars/</href><propstat><prop><resourcetype><collection/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>',
  '<response><href>/1234567/calendars/home/</href><propstat><prop>' +
    '<resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>' +
    '<displayname>집 &amp; 가족</displayname>' +
    '<calendar-color xmlns="http://apple.com/ns/ical/" symbolic-color="blue">#1BADF8FF</calendar-color>' +
    '<supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name="VEVENT"/></supported-calendar-component-set>' +
    '<current-user-privilege-set><privilege><read/></privilege><privilege><write/></privilege><privilege><write-content/></privilege></current-user-privilege-set>' +
    '</prop><status>HTTP/1.1 200 OK</status></propstat></response>',
  '<response><href>/1234567/calendars/work/</href><propstat><prop>' +
    '<resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>' +
    '<displayname>업무</displayname>' +
    '<supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name="VEVENT"/><comp name="VTODO"/></supported-calendar-component-set>' +
    '<current-user-privilege-set><privilege><read/></privilege><privilege><read-current-user-privilege-set/></privilege></current-user-privilege-set>' +
    '</prop><status>HTTP/1.1 200 OK</status></propstat>' +
    '<propstat><prop><calendar-color xmlns="http://apple.com/ns/ical/"/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>',
  '<response><href>/1234567/calendars/tasks/</href><propstat><prop>' +
    '<resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>' +
    '<displayname>미리 알림</displayname>' +
    '<supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name="VTODO"/></supported-calendar-component-set>' +
    '</prop><status>HTTP/1.1 200 OK</status></propstat></response>',
  '<response><href>/1234567/calendars/inbox/</href><propstat><prop><resourcetype><collection/><schedule-inbox xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>',
);

const ctagResponse = (ctag: string) =>
  multistatus(
    `<response><href>/1234567/calendars/home/</href><propstat><prop><getctag xmlns="http://calendarserver.org/ns/">${ctag}</getctag></prop><status>HTTP/1.1 200 OK</status></propstat></response>`,
  );

// 일정 본문은 줄바꿈이 &#13; 엔티티로 오기도 하고 CDATA로 오기도 한다.
const EVENTS = multistatus(
  '<response><href>/1234567/calendars/home/a.ics</href><propstat><prop><getetag>"e1"</getetag>' +
    '<calendar-data xmlns="urn:ietf:params:xml:ns:caldav">BEGIN:VCALENDAR&#13;\nVERSION:2.0&#13;\nBEGIN:VEVENT&#13;\nUID:a&#13;\nSUMMARY:장보기 &amp; 요리&#13;\nDTSTART:20261117T010000Z&#13;\nDTEND:20261117T020000Z&#13;\nEND:VEVENT&#13;\nEND:VCALENDAR&#13;\n</calendar-data>' +
    '</prop><status>HTTP/1.1 200 OK</status></propstat></response>',
  '<response><href>/1234567/calendars/home/b.ics</href><propstat><prop><getetag>"e2"</getetag>' +
    '<calendar-data xmlns="urn:ietf:params:xml:ns:caldav"><![CDATA[BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:b\r\nSUMMARY:매일 운동\r\nDTSTART:20261116T220000Z\r\nDTEND:20261116T230000Z\r\nRRULE:FREQ=DAILY;COUNT=2\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n]]></calendar-data>' +
    '</prop><status>HTTP/1.1 200 OK</status></propstat></response>',
  '<response><href>/1234567/calendars/home/broken.ics</href><propstat><prop><calendar-data xmlns="urn:ietf:params:xml:ns:caldav">이건 iCalendar가 아니다</calendar-data></prop><status>HTTP/1.1 200 OK</status></propstat></response>',
);

const HOME_URL = 'https://p42-caldav.icloud.com/1234567/calendars/home/';
const NOW = new Date('2026-11-16T09:00:00Z');
const window = { from: new Date('2026-08-01T00:00:00Z'), to: new Date('2027-11-01T00:00:00Z') };
const credentials = async () => ({ username: 'me@icloud.com', password: 'abcd-efgh-ijkl-mnop' });

const client = (fetchFn: ReturnType<typeof fakeDav>['fetchFn']) =>
  createCalDavClient({ serverUrl: 'https://caldav.icloud.com/', getCredentials: credentials, fetch: fetchFn });

describe('Basic 인증', () => {
  it('base64 인코딩: 채움 문자와 한글', () => {
    expect(base64EncodeUtf8('')).toBe('');
    expect(base64EncodeUtf8('a')).toBe('YQ==');
    expect(base64EncodeUtf8('ab')).toBe('YWI=');
    expect(base64EncodeUtf8('abc')).toBe('YWJj');
    expect(base64EncodeUtf8('한글 😀')).toBe(Buffer.from('한글 😀', 'utf8').toString('base64'));
  });

  it('헤더 형식', () => {
    expect(basicAuthHeader('user', 'pass')).toBe('Basic dXNlcjpwYXNz');
  });
});

describe('XML 해석', () => {
  it('엔티티를 한 번만 푼다', () => {
    expect(decodeXmlEntities('a &amp; b &lt;c&gt; &#13;&#x41; &quot;q&quot; &unknown;')).toBe(
      'a & b <c> \rA "q" &unknown;',
    );
    expect(decodeXmlEntities('&amp;lt;')).toBe('&lt;');
  });

  it('네임스페이스 접두사가 달라도 읽고, 실패한 propstat의 속성은 버린다', () => {
    const xml =
      '<D:multistatus xmlns:D="DAV:" xmlns:CS="http://calendarserver.org/ns/"><D:response><D:href>/cal/</D:href>' +
      '<D:propstat><D:prop><D:displayname>이름</D:displayname></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>' +
      '<D:propstat><D:prop><CS:getctag/></D:prop><D:status>HTTP/1.1 404 Not Found</D:status></D:propstat>' +
      '</D:response></D:multistatus>';
    expect(parseMultiStatus(xml)).toEqual([{ href: '/cal/', props: { displayname: '이름' } }]);
  });

  it('엔티티가 아주 많은 큰 응답도 읽는다', () => {
    const data = 'LINE&#13;\n'.repeat(20_000);
    const xml = multistatus(
      `<response><href>/x.ics</href><propstat><prop><calendar-data>${data}</calendar-data></prop><status>HTTP/1.1 200 OK</status></propstat></response>`,
    );
    const [entry] = parseMultiStatus(xml);
    expect(decodeXmlEntities(String(entry.props['calendar-data'])).split('\r\n')).toHaveLength(20_000);
  });
});

describe('CalDAV 클라이언트', () => {
  it('주 사용자와 캘린더 홈을 차례로 찾는다', async () => {
    const { fetchFn, calls } = fakeDav([{ body: PRINCIPAL }, { body: HOME_SET }]);

    expect(await client(fetchFn).discoverCalendarHome()).toBe(
      'https://p42-caldav.icloud.com/1234567/calendars/',
    );

    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['PROPFIND', 'https://caldav.icloud.com/'],
      ['PROPFIND', 'https://caldav.icloud.com/1234567/principal/'],
    ]);
    expect(calls[0].headers).toMatchObject({
      Authorization: basicAuthHeader('me@icloud.com', 'abcd-efgh-ijkl-mnop'),
      Depth: '0',
    });
  });

  it('일정을 담는 캘린더만 고르고, 색에서 투명도를 뗀다', async () => {
    const { fetchFn, calls } = fakeDav([{ body: CALENDAR_LIST }]);

    const calendars = await client(fetchFn).listCalendars(
      'https://p42-caldav.icloud.com/1234567/calendars/',
    );

    expect(calendars).toEqual([
      { url: HOME_URL, name: '집 & 가족', color: '#1BADF8', readOnly: false },
      {
        url: 'https://p42-caldav.icloud.com/1234567/calendars/work/',
        name: '업무',
        color: null,
        readOnly: true,
      },
    ]);
    expect(calls[0].headers.Depth).toBe('1');
  });

  it('기간을 UTC 형식으로 넣어 일정을 조회한다', async () => {
    const { fetchFn, calls } = fakeDav([{ body: EVENTS }]);

    const resources = await client(fetchFn).queryEvents(HOME_URL, window);

    expect(resources.map((r) => r.href)).toEqual([
      '/1234567/calendars/home/a.ics',
      '/1234567/calendars/home/b.ics',
      '/1234567/calendars/home/broken.ics',
    ]);
    expect(resources[0].calendarData).toContain('SUMMARY:장보기 & 요리\r\n');
    expect(calls[0].method).toBe('REPORT');
    expect(calls[0].body).toContain('<c:time-range start="20260801T000000Z" end="20271101T000000Z"/>');
  });

  it('401이면 AuthExpiredError, 그 밖의 오류는 상태 코드를 담아 던진다', async () => {
    await expect(
      client(fakeDav([{ status: 401 }]).fetchFn).discoverCalendarHome(),
    ).rejects.toBeInstanceOf(AuthExpiredError);
    await expect(
      client(fakeDav([{ status: 503, body: 'busy' }]).fetchFn).getCtag(HOME_URL),
    ).rejects.toMatchObject({ name: CalDavError.name, status: 503 });
  });
});

describe('CalDAV 캘린더 제공자', () => {
  it('캘린더 목록: 홈은 한 번만 찾는다', async () => {
    const { fetchFn, calls } = fakeDav([
      { body: PRINCIPAL },
      { body: HOME_SET },
      { body: CALENDAR_LIST },
      { body: CALENDAR_LIST },
    ]);
    const provider = createCalDavCalendarProvider(client(fetchFn), { now: () => NOW });

    const calendars = await provider.listCalendars();
    await provider.listCalendars();

    expect(calendars[0]).toEqual({
      externalId: HOME_URL,
      name: '집 & 가족',
      color: '#1BADF8',
      readOnly: false,
    });
    expect(calls).toHaveLength(4);
  });

  it('전체 가져오기: 반복 일정을 펼치고, 해석할 수 없는 자원은 건너뛰며, ctag를 토큰으로 돌려준다', async () => {
    const { fetchFn } = fakeDav([{ body: ctagResponse('ctag-1') }, { body: EVENTS }]);
    const provider = createCalDavCalendarProvider(client(fetchFn), { now: () => NOW });

    const changes = await provider.fetchAllEvents(HOME_URL, window);

    expect(changes.nextSyncToken).toBe('ctag-1');
    expect(changes.deletedExternalIds).toEqual([]);
    expect(
      changes.upserted.map((e) => [e.title, e.startAt.toISOString(), e.recurringEventId, e.etag]),
    ).toEqual([
      ['장보기 & 요리', '2026-11-17T01:00:00.000Z', null, '"e1"'],
      ['매일 운동', '2026-11-16T22:00:00.000Z', '/1234567/calendars/home/b.ics', '"e2"'],
      ['매일 운동', '2026-11-17T22:00:00.000Z', '/1234567/calendars/home/b.ics', '"e2"'],
    ]);
  });

  it('ctag가 같으면 변경 없음, 다르면 전체를 다시 가져오라고 알린다', async () => {
    const unchanged = createCalDavCalendarProvider(
      client(fakeDav([{ body: ctagResponse('ctag-1') }]).fetchFn),
      { now: () => NOW },
    );
    expect(await unchanged.fetchEventChanges(HOME_URL, 'ctag-1')).toEqual({
      upserted: [],
      deletedExternalIds: [],
      nextSyncToken: 'ctag-1',
    });

    const changed = createCalDavCalendarProvider(
      client(fakeDav([{ body: ctagResponse('ctag-2') }]).fetchFn),
      { now: () => NOW },
    );
    await expect(changed.fetchEventChanges(HOME_URL, 'ctag-1')).rejects.toBeInstanceOf(
      SyncTokenExpiredError,
    );
  });
});

describe('iCloud 계정 연결', () => {
  it('자격 증명을 확인한 뒤 계정을 만들고 보안 저장소에 저장한다', async () => {
    const ctx = createTestDatabase();
    const storage = createMemorySecureStorage();
    const { fetchFn, calls } = fakeDav([
      { body: PRINCIPAL },
      { body: HOME_SET },
      { body: CALENDAR_LIST },
    ]);

    const account = await connectICloudAccount({
      appleId: ' me@icloud.com ',
      appPassword: 'abcd-efgh ijkl-mnop\n',
      accounts: ctx.accounts,
      storage,
      fetch: fetchFn,
    });

    expect(account).toMatchObject({ provider: 'icloud', email: 'me@icloud.com' });
    expect(calls[0].headers.Authorization).toBe(
      basicAuthHeader('me@icloud.com', 'abcd-efghijkl-mnop'),
    );
    expect(JSON.parse((await storage.get(icloudCredentialsKey(account.id)))!)).toEqual({
      appleId: 'me@icloud.com',
      appPassword: 'abcd-efghijkl-mnop',
    });
  });

  it('암호가 틀리면 아무것도 저장하지 않는다', async () => {
    const ctx = createTestDatabase();
    const storage = createMemorySecureStorage();

    await expect(
      connectICloudAccount({
        appleId: 'me@icloud.com',
        appPassword: 'wrong',
        accounts: ctx.accounts,
        storage,
        fetch: fakeDav([{ status: 401 }]).fetchFn,
      }),
    ).rejects.toBeInstanceOf(AuthExpiredError);

    expect(await ctx.accounts.list()).toEqual([]);
  });

  it('같은 Apple ID를 다시 연결하면 계정을 새로 만들지 않고 암호만 바꾼다', async () => {
    const ctx = createTestDatabase();
    const storage = createMemorySecureStorage();
    const connect = (appPassword: string) =>
      connectICloudAccount({
        appleId: 'me@icloud.com',
        appPassword,
        accounts: ctx.accounts,
        storage,
        fetch: fakeDav([{ body: PRINCIPAL }, { body: HOME_SET }, { body: CALENDAR_LIST }]).fetchFn,
      });

    const first = await connect('old-password');
    const second = await connect('new-password');

    expect(second.id).toBe(first.id);
    expect(await ctx.accounts.list()).toHaveLength(1);
    expect(JSON.parse((await storage.get(icloudCredentialsKey(first.id)))!).appPassword).toBe(
      'new-password',
    );
  });

  it('저장된 자격 증명이 없으면 AuthExpiredError', async () => {
    const provider = createICloudCalendarProvider({
      accountId: 'missing',
      storage: createMemorySecureStorage(),
      fetch: fakeDav([]).fetchFn,
      now: () => NOW,
    });
    await expect(provider.listCalendars()).rejects.toBeInstanceOf(AuthExpiredError);
  });
});
