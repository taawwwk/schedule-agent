import { nextFullHour } from './dates';
import type { EventDraft, Item } from './models';

/**
 * 일정 입력 폼의 상태와, 저장 형식(EventDraft)과의 변환.
 *
 * 폼에서는 날짜 선택기가 다루기 쉽도록 모든 값을 기기 로컬 시각으로 둔다.
 * 종일 일정이면 start와 end는 각각 첫날과 마지막 날의 로컬 자정이다(마지막 날 포함).
 * 저장 형식에서는 종일 일정이 UTC 자정이고 끝이 마지막 날의 다음 날이다(Item 설명 참고).
 */
export interface EventFormState {
  title: string;
  allDay: boolean;
  start: Date;
  end: Date;
}

const HOUR_MS = 60 * 60 * 1000;

function localMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** UTC 자정으로 저장된 종일 날짜를 같은 날짜의 로컬 자정으로. */
function allDayToLocal(utcMidnight: Date): Date {
  return new Date(utcMidnight.getUTCFullYear(), utcMidnight.getUTCMonth(), utcMidnight.getUTCDate());
}

/** 로컬 날짜를 같은 날짜의 UTC 자정으로. dayOffset으로 날짜를 옮길 수 있다. */
function localToAllDay(local: Date, dayOffset = 0): Date {
  return new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate() + dayOffset));
}

/** 새 일정의 기본값: 다음 정시부터 1시간. */
export function newEventForm(now: Date): EventFormState {
  const start = nextFullHour(now);
  return { title: '', allDay: false, start, end: new Date(start.getTime() + HOUR_MS) };
}

export function eventFormFromItem(item: Pick<Item, 'title' | 'startAt' | 'endAt' | 'allDay'>): EventFormState {
  const startAt = item.startAt ?? new Date();
  const endAt = item.endAt ?? startAt;
  if (!item.allDay) return { title: item.title, allDay: false, start: startAt, end: endAt };

  const start = allDayToLocal(startAt);
  // 저장된 끝은 마지막 날의 다음 날이다. 폼에서는 마지막 날을 보여준다.
  const lastDay = allDayToLocal(new Date(endAt.getTime() - 24 * HOUR_MS));
  return {
    title: item.title,
    allDay: true,
    start,
    end: lastDay.getTime() < start.getTime() ? start : lastDay,
  };
}

export function eventDraftFromForm(form: EventFormState): EventDraft {
  if (!form.allDay) {
    return { title: form.title, allDay: false, startAt: form.start, endAt: form.end };
  }
  return {
    title: form.title,
    allDay: true,
    startAt: localToAllDay(form.start),
    endAt: localToAllDay(form.end, 1),
  };
}

/** 시작을 바꾸면 길이가 유지되도록 끝도 함께 옮긴다. */
export function withStart(form: EventFormState, start: Date): EventFormState {
  if (form.allDay) {
    const from = localMidnight(form.start);
    const to = localMidnight(start);
    const spanDays = Math.round((localMidnight(form.end).getTime() - from.getTime()) / (24 * HOUR_MS));
    return {
      ...form,
      start: to,
      end: new Date(to.getFullYear(), to.getMonth(), to.getDate() + Math.max(0, spanDays)),
    };
  }
  const duration = Math.max(0, form.end.getTime() - form.start.getTime());
  return { ...form, start, end: new Date(start.getTime() + duration) };
}

/** 끝을 바꾼다. 시작보다 앞서면 시작에 맞춘다. */
export function withEnd(form: EventFormState, end: Date): EventFormState {
  const value = form.allDay ? localMidnight(end) : end;
  return { ...form, end: value.getTime() < form.start.getTime() ? form.start : value };
}

/** 종일 여부를 바꾼다. 날짜는 유지하고, 시각 있는 일정으로 돌아갈 때는 오전 9시부터 1시간으로 둔다. */
export function withAllDay(form: EventFormState, allDay: boolean): EventFormState {
  if (allDay === form.allDay) return form;
  if (allDay) {
    return { ...form, allDay: true, start: localMidnight(form.start), end: localMidnight(form.end) };
  }
  const start = new Date(form.start.getFullYear(), form.start.getMonth(), form.start.getDate(), 9);
  const endDay = new Date(form.end.getFullYear(), form.end.getMonth(), form.end.getDate(), 10);
  return {
    ...form,
    allDay: false,
    start,
    end: endDay.getTime() > start.getTime() ? endDay : new Date(start.getTime() + HOUR_MS),
  };
}
