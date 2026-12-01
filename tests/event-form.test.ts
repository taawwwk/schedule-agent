import { describe, expect, it } from 'vitest';

import {
  eventDraftFromForm,
  eventFormFromItem,
  newEventForm,
  withAllDay,
  withEnd,
  withStart,
} from '@/core/event-form';
import { eventDraftSchema } from '@/core/models';

// 폼의 값은 기기 로컬 시각이다. 어느 시간대에서 돌려도 같은 결과가 나오도록 로컬 시각으로 만든다.
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('일정 폼', () => {
  it('새 일정은 다음 정시부터 1시간', () => {
    const form = newEventForm(local(2026, 11, 16, 14, 25));
    expect(form).toEqual({
      title: '',
      allDay: false,
      start: local(2026, 11, 16, 15),
      end: local(2026, 11, 16, 16),
    });
  });

  it('시각 있는 일정은 그대로 오간다', () => {
    const item = {
      title: '회의',
      allDay: false,
      startAt: local(2026, 11, 17, 10),
      endAt: local(2026, 11, 17, 11, 30),
    };
    const form = eventFormFromItem(item);
    expect(form).toEqual({ title: '회의', allDay: false, start: item.startAt, end: item.endAt });
    expect(eventDraftFromForm(form)).toEqual(item);
  });

  it('종일 일정: 폼에서는 마지막 날을 보여주고, 저장할 때는 다음 날 UTC 자정으로 바꾼다', () => {
    const item = { title: '출장', allDay: true, startAt: utc('2026-11-18'), endAt: utc('2026-11-20') };

    const form = eventFormFromItem(item);
    expect(form).toEqual({
      title: '출장',
      allDay: true,
      start: local(2026, 11, 18),
      end: local(2026, 11, 19),
    });

    expect(eventDraftFromForm(form)).toEqual(item);
  });

  it('하루짜리 종일 일정', () => {
    const item = { title: '휴일', allDay: true, startAt: utc('2026-11-18'), endAt: utc('2026-11-19') };
    const form = eventFormFromItem(item);
    expect(form.start).toEqual(local(2026, 11, 18));
    expect(form.end).toEqual(local(2026, 11, 18));
    expect(eventDraftFromForm(form)).toEqual(item);
  });

  it('월말을 넘는 종일 일정도 날짜가 맞다', () => {
    const draft = eventDraftFromForm({
      title: 'x',
      allDay: true,
      start: local(2026, 12, 31),
      end: local(2026, 12, 31),
    });
    expect(draft.startAt).toEqual(utc('2026-12-31'));
    expect(draft.endAt).toEqual(utc('2027-01-01'));
  });

  it('시작을 옮기면 길이가 유지된다', () => {
    const timed = withStart(
      { title: '', allDay: false, start: local(2026, 11, 17, 10), end: local(2026, 11, 17, 11, 30) },
      local(2026, 11, 18, 14),
    );
    expect(timed.end).toEqual(local(2026, 11, 18, 15, 30));

    const allDay = withStart(
      { title: '', allDay: true, start: local(2026, 11, 18), end: local(2026, 11, 20) },
      local(2026, 11, 25, 13),
    );
    expect(allDay.start).toEqual(local(2026, 11, 25));
    expect(allDay.end).toEqual(local(2026, 11, 27));
  });

  it('끝이 시작보다 앞서면 시작에 맞춘다', () => {
    const form = { title: '', allDay: false, start: local(2026, 11, 17, 10), end: local(2026, 11, 17, 11) };
    expect(withEnd(form, local(2026, 11, 17, 9)).end).toEqual(form.start);
    expect(withEnd(form, local(2026, 11, 17, 12)).end).toEqual(local(2026, 11, 17, 12));
  });

  it('종일로 바꾸면 날짜만 남고, 되돌리면 오전 9시부터 1시간이 된다', () => {
    const timed = { title: '', allDay: false, start: local(2026, 11, 17, 22), end: local(2026, 11, 18, 1) };

    const allDay = withAllDay(timed, true);
    expect(allDay).toMatchObject({
      allDay: true,
      start: local(2026, 11, 17),
      end: local(2026, 11, 18),
    });

    const back = withAllDay({ ...allDay, end: allDay.start }, false);
    expect(back).toMatchObject({
      allDay: false,
      start: local(2026, 11, 17, 9),
      end: local(2026, 11, 17, 10),
    });
  });

  it('폼에서 만든 값은 저장 규칙을 통과한다. 제목이 비면 통과하지 못한다', () => {
    const form = { ...newEventForm(local(2026, 11, 16, 14)), title: '치과' };
    expect(eventDraftSchema.safeParse(eventDraftFromForm(form)).success).toBe(true);
    expect(eventDraftSchema.safeParse(eventDraftFromForm(withAllDay(form, true))).success).toBe(true);
    expect(eventDraftSchema.safeParse(eventDraftFromForm({ ...form, title: '  ' })).success).toBe(false);
  });
});
