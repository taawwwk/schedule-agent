import { XMLParser } from 'fast-xml-parser';

import {
  AuthExpiredError,
  EventConflictError,
  EventGoneError,
  RemoteWriteRejectedError,
  type SyncWindow,
} from '../../../core/calendar-provider';
import { basicAuthHeader } from './basic-auth';

/**
 * CalDAV(RFC 4791) 서버와 직접 통신하는 최소한의 클라이언트.
 * 캘린더 찾기, 변경 여부 확인(ctag), 기간별 일정 조회, 일정 자원 읽기·쓰기·삭제를 한다.
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface CalDavCredentials {
  username: string;
  password: string;
}

export interface CalDavCalendar {
  /** 캘린더 컬렉션의 절대 주소. */
  url: string;
  name: string;
  color: string | null;
  /** 로그인한 사용자에게 쓰기 권한이 없다. */
  readOnly: boolean;
}

export interface CalDavResource {
  /** 일정 자원의 주소(서버가 준 경로 그대로). */
  href: string;
  /** 자원의 버전 표시. */
  etag: string | null;
  /** iCalendar 텍스트. */
  calendarData: string;
}

export class CalDavError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`CalDAV ${status}: ${body.slice(0, 200)}`);
    this.name = 'CalDavError';
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/**
 * XML 엔티티를 푼다. 파서의 엔티티 처리는 꺼 둔다: 일정 본문에는 `&#13;` 같은 엔티티가
 * 수천 개씩 들어 있을 수 있는데, 파서에는 확장 횟수 제한이 있어 큰 응답에서 실패한다.
 */
export function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (match, entity: string) => {
    if (entity[0] !== '#') return NAMED_ENTITIES[entity] ?? match;
    const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : match;
  });
}

const parser = new XMLParser({
  // 서버마다 네임스페이스 접두사(d:, D:, cal: ...)가 달라서 떼고 본다.
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  isArray: (name) =>
    name === 'response' || name === 'propstat' || name === 'comp' || name === 'privilege',
});

interface MultiStatusEntry {
  href: string;
  /** 상태가 2xx인 propstat의 속성만 모은 것. */
  props: Record<string, unknown>;
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') return decodeXmlEntities(value);
  if (value && typeof value === 'object' && '#text' in value) {
    return decodeXmlEntities(String((value as { '#text': unknown })['#text']));
  }
  return null;
}

/** 207 Multi-Status 응답을 자원별 속성 목록으로 바꾼다. */
export function parseMultiStatus(xml: string): MultiStatusEntry[] {
  const document = parser.parse(xml) as {
    multistatus?: { response?: { href?: unknown; propstat?: { status?: unknown; prop?: unknown }[] }[] };
  };
  const entries: MultiStatusEntry[] = [];

  for (const response of document.multistatus?.response ?? []) {
    const href = textOf(response.href);
    if (href === null) continue;

    const props: Record<string, unknown> = {};
    for (const propstat of response.propstat ?? []) {
      const ok = / 2\d\d/.test(String(propstat.status ?? ''));
      if (ok && propstat.prop && typeof propstat.prop === 'object') {
        Object.assign(props, propstat.prop);
      }
    }
    entries.push({ href, props });
  }
  return entries;
}

/** iCloud는 색을 `#RRGGBBAA`로 준다. 투명도는 떼고 `#RRGGBB`로 맞춘다. */
function normalizeColor(value: string | null): string | null {
  if (!value) return null;
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(value.trim());
  return match ? `#${match[1]}` : null;
}

/** 쓰기를 허용하는 WebDAV 권한 이름들. */
const WRITE_PRIVILEGES = ['all', 'write', 'write-content', 'bind'];

/** 권한 목록을 밝히지 않는 서버는 쓸 수 있다고 본다. */
function isReadOnly(privilegeSet: unknown): boolean {
  if (!privilegeSet || typeof privilegeSet !== 'object') return false;
  const privileges = (privilegeSet as { privilege?: unknown[] }).privilege;
  if (!Array.isArray(privileges)) return false;
  return !privileges.some(
    (privilege) =>
      privilege !== null &&
      typeof privilege === 'object' &&
      WRITE_PRIVILEGES.some((name) => name in privilege),
  );
}

/** CalDAV 시각 형식(UTC): 20261116T090000Z */
function formatCalDavTime(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** 약한 검증 표시(W/)만 다른 두 버전은 같은 것으로 본다. */
export function sameEtag(a: string, b: string): boolean {
  const strip = (etag: string) => etag.replace(/^W\//, '');
  return strip(a) === strip(b);
}

const DAV = 'xmlns:d="DAV:"';
const CALDAV = 'xmlns:c="urn:ietf:params:xml:ns:caldav"';
const CALENDARSERVER = 'xmlns:cs="http://calendarserver.org/ns/"';
const APPLE = 'xmlns:a="http://apple.com/ns/ical/"';

export function createCalDavClient(deps: {
  /** 서버 주소. 예: https://caldav.icloud.com/ */
  serverUrl: string;
  getCredentials: () => Promise<CalDavCredentials>;
  fetch: FetchLike;
}) {
  const send = async (
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<Response> => {
    const { username, password } = await deps.getCredentials();
    const response = await deps.fetch(url, {
      method,
      headers: { Authorization: basicAuthHeader(username, password), ...headers },
      ...(body !== undefined ? { body } : {}),
    });
    // 401: 암호가 틀렸거나 앱 암호가 취소되었다.
    if (response.status === 401) throw new AuthExpiredError();
    return response;
  };

  const report = async (
    method: 'PROPFIND' | 'REPORT',
    url: string,
    depth: '0' | '1',
    body: string,
  ): Promise<MultiStatusEntry[]> => {
    const response = await send(
      method,
      url,
      { 'Content-Type': 'application/xml; charset=utf-8', Depth: depth },
      `<?xml version="1.0" encoding="utf-8"?>${body}`,
    );
    const text = await response.text();
    if (!response.ok) throw new CalDavError(response.status, text);
    return parseMultiStatus(text);
  };

  /** 자원 요청의 실패를 공통 오류로 바꾼다. 5xx와 429는 나중에 다시 시도할 수 있는 오류로 둔다. */
  const checkResource = async (response: Response): Promise<Response> => {
    if (response.ok) return response;
    if (response.status === 412) throw new EventConflictError();
    if (response.status === 404 || response.status === 410) throw new EventGoneError();
    const body = await response.text();
    if (response.status >= 500 || response.status === 429) {
      throw new CalDavError(response.status, body);
    }
    throw new RemoteWriteRejectedError(`CalDAV ${response.status}: ${body.slice(0, 200)}`);
  };

  const hrefProp = (entry: MultiStatusEntry | undefined, name: string): string | null => {
    const value = entry?.props[name];
    return value && typeof value === 'object' ? textOf((value as { href?: unknown }).href) : null;
  };

  return {
    /** 로그인한 사용자의 캘린더들이 모여 있는 주소를 찾는다. */
    async discoverCalendarHome(): Promise<string> {
      const [root] = await report(
        'PROPFIND',
        deps.serverUrl,
        '0',
        `<d:propfind ${DAV}><d:prop><d:current-user-principal/></d:prop></d:propfind>`,
      );
      const principalHref = hrefProp(root, 'current-user-principal');
      if (!principalHref) throw new Error('CalDAV server did not return a principal URL');
      const principalUrl = new URL(principalHref, deps.serverUrl).toString();

      const [principal] = await report(
        'PROPFIND',
        principalUrl,
        '0',
        `<d:propfind ${DAV} ${CALDAV}><d:prop><c:calendar-home-set/></d:prop></d:propfind>`,
      );
      const homeHref = hrefProp(principal, 'calendar-home-set');
      if (!homeHref) throw new Error('CalDAV server did not return a calendar home');
      return new URL(homeHref, principalUrl).toString();
    },

    /** 일정(VEVENT)을 담을 수 있는 캘린더 목록. 미리 알림 목록 등은 뺀다. */
    async listCalendars(homeUrl: string): Promise<CalDavCalendar[]> {
      const entries = await report(
        'PROPFIND',
        homeUrl,
        '1',
        `<d:propfind ${DAV} ${CALDAV} ${APPLE}><d:prop>` +
          '<d:resourcetype/><d:displayname/><a:calendar-color/>' +
          '<c:supported-calendar-component-set/><d:current-user-privilege-set/>' +
          '</d:prop></d:propfind>',
      );

      const calendars: CalDavCalendar[] = [];
      for (const entry of entries) {
        const resourceType = entry.props.resourcetype;
        const isCalendar =
          resourceType !== null && typeof resourceType === 'object' && 'calendar' in resourceType;
        if (!isCalendar) continue;

        const components = (
          entry.props['supported-calendar-component-set'] as
            | { comp?: { '@_name'?: string }[] }
            | undefined
        )?.comp;
        // 지원 구성요소를 밝히지 않는 서버는 일정을 지원한다고 본다.
        if (components && !components.some((comp) => comp['@_name'] === 'VEVENT')) continue;

        const url = new URL(entry.href, homeUrl).toString();
        calendars.push({
          url,
          name: textOf(entry.props.displayname) || url,
          color: normalizeColor(textOf(entry.props['calendar-color'])),
          readOnly: isReadOnly(entry.props['current-user-privilege-set']),
        });
      }
      return calendars;
    },

    /** 캘린더 내용이 바뀔 때마다 달라지는 값. 서버가 주지 않으면 null. */
    async getCtag(calendarUrl: string): Promise<string | null> {
      const [entry] = await report(
        'PROPFIND',
        calendarUrl,
        '0',
        `<d:propfind ${DAV} ${CALENDARSERVER}><d:prop><cs:getctag/></d:prop></d:propfind>`,
      );
      return textOf(entry?.props.getctag);
    },

    /** 기간과 겹치는 일정 자원을 모두 가져온다. 반복 일정은 규칙째로 온다. */
    async queryEvents(calendarUrl: string, window: SyncWindow): Promise<CalDavResource[]> {
      const entries = await report(
        'REPORT',
        calendarUrl,
        '1',
        `<c:calendar-query ${DAV} ${CALDAV}>` +
          '<d:prop><d:getetag/><c:calendar-data/></d:prop>' +
          '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">' +
          `<c:time-range start="${formatCalDavTime(window.from)}" end="${formatCalDavTime(window.to)}"/>` +
          '</c:comp-filter></c:comp-filter></c:filter>' +
          '</c:calendar-query>',
      );

      const resources: CalDavResource[] = [];
      for (const entry of entries) {
        const calendarData = textOf(entry.props['calendar-data']);
        if (calendarData) {
          resources.push({ href: entry.href, etag: textOf(entry.props.getetag), calendarData });
        }
      }
      return resources;
    },

    /** 일정 자원 하나의 원문과 현재 버전. 없으면 EventGoneError. */
    async getResource(url: string): Promise<{ calendarData: string; etag: string | null }> {
      const response = await checkResource(await send('GET', url, { Accept: 'text/calendar' }));
      return { calendarData: await response.text(), etag: response.headers.get('ETag') };
    },

    /**
     * 일정 자원을 쓴다. 새 버전을 돌려준다(서버가 알려 주지 않으면 null).
     * @param condition ifMatch: 이 버전일 때만 덮어쓴다. ifNoneMatch '*': 없을 때만 만든다.
     *   조건이 맞지 않으면 EventConflictError.
     */
    async putResource(
      url: string,
      calendarData: string,
      condition: { ifMatch?: string | null; ifNoneMatch?: '*' },
    ): Promise<string | null> {
      const response = await checkResource(
        await send(
          'PUT',
          url,
          {
            'Content-Type': 'text/calendar; charset=utf-8',
            ...(condition.ifMatch ? { 'If-Match': condition.ifMatch } : {}),
            ...(condition.ifNoneMatch ? { 'If-None-Match': condition.ifNoneMatch } : {}),
          },
          calendarData,
        ),
      );
      return response.headers.get('ETag');
    },

    /** 일정 자원을 지운다. ifMatch가 있으면 그 버전일 때만 지운다. */
    async deleteResource(url: string, ifMatch: string | null): Promise<void> {
      await checkResource(await send('DELETE', url, ifMatch ? { 'If-Match': ifMatch } : {}));
    },
  };
}

export type CalDavClient = ReturnType<typeof createCalDavClient>;
