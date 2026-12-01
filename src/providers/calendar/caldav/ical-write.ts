import ICAL from 'ical.js';

import type { EventDraft } from '../../../core/models';

/**
 * 일정을 만들거나 고칠 때 서버에 올릴 iCalendar 텍스트를 만든다.
 * 고칠 때는 서버에서 받은 원문을 바탕으로 필요한 속성만 바꿔서, 앱이 다루지 않는 정보
 * (참석자, 알림, 위치 등)가 사라지지 않게 한다.
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

const PRODID = '-//Schedule Agent//KO';

/** 반복 일정에서 회차를 찾을 때의 상한. ical-events.ts와 같은 이유다. */
const MAX_OCCURRENCES_SCANNED = 20_000;

function utcTime(date: Date): ICAL.Time {
  return ICAL.Time.fromJSDate(date, true);
}

/** UTC 자정으로 저장된 종일 날짜를 DATE 값으로. */
function dateValue(date: Date): ICAL.Time {
  return ICAL.Time.fromData({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    isDate: true,
  });
}

/** 속성 값을 넣고, 값의 시간대에 맞춰 TZID 매개변수를 맞춘다. */
function setTimeProperty(component: ICAL.Component, name: string, time: ICAL.Time) {
  const property = component.getFirstProperty(name) ?? component.addProperty(new ICAL.Property(name));
  property.setValue(time);
  const tzid = time.zone?.tzid;
  if (!time.isDate && tzid && tzid !== 'UTC' && tzid !== 'floating') {
    property.setParameter('tzid', tzid);
  } else {
    property.removeParameter('tzid');
  }
}

/**
 * 일정의 제목과 시각을 바꾼다.
 * 원래 일정에 시간대(TZID)가 있으면 새 시각도 그 시간대로 적고, 없으면 UTC로 적는다.
 */
function applyDraft(vevent: ICAL.Component, draft: EventDraft, now: Date) {
  vevent.updatePropertyWithValue('summary', draft.title);

  const previousStart = vevent.getFirstPropertyValue('dtstart') as ICAL.Time | null;
  const zone = previousStart && !previousStart.isDate ? previousStart.zone : null;
  const keepZone = zone && zone.tzid !== 'UTC' && zone.tzid !== 'floating';

  const toTime = (date: Date): ICAL.Time => {
    if (draft.allDay) return dateValue(date);
    return keepZone ? utcTime(date).convertToZone(zone) : utcTime(date);
  };

  setTimeProperty(vevent, 'dtstart', toTime(draft.startAt));
  setTimeProperty(vevent, 'dtend', toTime(draft.endAt));
  // 끝 시각을 DTEND로 적었으므로 길이(DURATION)가 남아 있으면 안 된다.
  vevent.removeAllProperties('duration');
  touch(vevent, now);
}

/** 수정 표시: 수정 시각과 개정 번호. */
function touch(vevent: ICAL.Component, now: Date) {
  vevent.updatePropertyWithValue('last-modified', utcTime(now));
  vevent.updatePropertyWithValue('dtstamp', utcTime(now));
  const sequence = Number(vevent.getFirstPropertyValue('sequence') ?? 0);
  vevent.updatePropertyWithValue('sequence', Number.isFinite(sequence) ? sequence + 1 : 1);
}

/** 새 일정 하나를 담은 iCalendar 텍스트. 시각은 UTC로 적는다. */
export function buildNewEvent(uid: string, draft: EventDraft, now: Date): string {
  const vcalendar = new ICAL.Component('vcalendar');
  vcalendar.addPropertyWithValue('version', '2.0');
  vcalendar.addPropertyWithValue('prodid', PRODID);

  const vevent = new ICAL.Component('vevent');
  vevent.addPropertyWithValue('uid', uid);
  vevent.addPropertyWithValue('created', utcTime(now));
  vcalendar.addSubcomponent(vevent);
  applyDraft(vevent, draft, now);
  vevent.updatePropertyWithValue('sequence', 0);

  return vcalendar.toString();
}

interface ParsedResource {
  vcalendar: ICAL.Component;
  /** 반복 규칙을 가진 원본. 변경된 회차만 들어 있는 자원이면 없다. */
  master: ICAL.Component | undefined;
  exceptions: ICAL.Component[];
}

function parseResource(text: string): ParsedResource {
  const vcalendar = new ICAL.Component(ICAL.parse(text));
  const vevents = vcalendar.getAllSubcomponents('vevent');
  return {
    vcalendar,
    master: vevents.find((vevent) => !vevent.hasProperty('recurrence-id')),
    exceptions: vevents.filter((vevent) => vevent.hasProperty('recurrence-id')),
  };
}

function findException(exceptions: ICAL.Component[], recurrenceId: string) {
  return exceptions.find(
    (vevent) => String(vevent.getFirstPropertyValue('recurrence-id')) === recurrenceId,
  );
}

/** 원본의 반복 규칙에서 해당 회차의 원래 시각을 찾는다. 없으면 null. */
function findOccurrence(master: ICAL.Component, recurrenceId: string): ICAL.Time | null {
  const iterator = new ICAL.Event(master).iterator();
  for (let scanned = 0; scanned < MAX_OCCURRENCES_SCANNED; scanned++) {
    const next = iterator.next();
    if (!next) return null;
    if (next.toString() === recurrenceId) return next;
  }
  return null;
}

export class OccurrenceNotFoundError extends Error {
  constructor(recurrenceId: string) {
    super(`occurrence not found: ${recurrenceId}`);
    this.name = 'OccurrenceNotFoundError';
  }
}

/**
 * 기존 일정을 고친 iCalendar 텍스트.
 * @param recurrenceId 반복 일정의 한 회차만 고칠 때 그 회차의 원래 시각(외부 ID의 `#` 뒷부분).
 *   null이면 일정 자체를 고친다.
 */
export function applyEventUpdate(
  text: string,
  recurrenceId: string | null,
  draft: EventDraft,
  now: Date,
): string {
  const { vcalendar, master, exceptions } = parseResource(text);

  if (recurrenceId === null) {
    if (!master) throw new OccurrenceNotFoundError('(master)');
    applyDraft(master, draft, now);
    return vcalendar.toString();
  }

  let exception = findException(exceptions, recurrenceId);
  if (!exception) {
    // 이 회차는 아직 따로 떼어 낸 적이 없다. 원본을 복사해 이 회차 전용 항목을 만든다.
    const occurrence = master ? findOccurrence(master, recurrenceId) : null;
    if (!master || !occurrence) throw new OccurrenceNotFoundError(recurrenceId);

    exception = ICAL.Component.fromString(master.toString());
    for (const name of ['rrule', 'exrule', 'rdate', 'exdate']) exception.removeAllProperties(name);
    vcalendar.addSubcomponent(exception);
    // 원본의 DTSTART와 같은 시간대로 적어야 서버가 어느 회차인지 알아본다.
    setTimeProperty(exception, 'recurrence-id', occurrence);
  }

  applyDraft(exception, draft, now);
  return vcalendar.toString();
}

/**
 * 반복 일정에서 한 회차를 뺀 iCalendar 텍스트.
 * 자원에 그 회차 하나만 들어 있어 남는 것이 없으면 null을 돌려준다(자원 자체를 지워야 한다).
 */
export function applyOccurrenceDelete(text: string, recurrenceId: string, now: Date): string | null {
  const { vcalendar, master, exceptions } = parseResource(text);
  const exception = findException(exceptions, recurrenceId);

  if (!master) {
    if (!exception) throw new OccurrenceNotFoundError(recurrenceId);
    if (exceptions.length === 1) return null;
    vcalendar.removeSubcomponent(exception);
    return vcalendar.toString();
  }

  const occurrence = findOccurrence(master, recurrenceId);
  if (!occurrence) throw new OccurrenceNotFoundError(recurrenceId);

  // 원본에 제외일을 추가하고, 이 회차를 따로 고쳐 둔 항목이 있으면 함께 없앤다.
  const exdate = new ICAL.Property('exdate');
  master.addProperty(exdate);
  exdate.setValue(occurrence);
  const tzid = occurrence.zone?.tzid;
  if (!occurrence.isDate && tzid && tzid !== 'UTC' && tzid !== 'floating') {
    exdate.setParameter('tzid', tzid);
  }
  if (exception) vcalendar.removeSubcomponent(exception);
  touch(master, now);

  return vcalendar.toString();
}
