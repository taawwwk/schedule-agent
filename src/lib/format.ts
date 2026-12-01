/** 날짜와 시각을 사용자 언어에 맞춰 짧게 표시한다. 올해가 아니면 연도를 붙인다. */
export function formatDateTime(date: Date, locale: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat(locale, {
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/**
 * 날짜만 표시한다.
 * @param timeZone 종일 일정처럼 UTC 날짜로 저장된 값은 'UTC'를 넘긴다.
 */
export function formatDate(
  date: Date,
  locale: string,
  now: Date = new Date(),
  timeZone?: 'UTC',
): string {
  const year = timeZone === 'UTC' ? date.getUTCFullYear() : date.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    year: year === now.getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    timeZone,
  }).format(date);
}

export function formatTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
}

/** 예: "2026년 11월" */
export function formatMonth(year: number, month: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(
    new Date(year, month - 1, 1),
  );
}

/** 요일 이름 7개. weekStartsOn부터 시작한다(0=일요일). */
export function weekdayLabels(locale: string, weekStartsOn: 0 | 1 = 0): string[] {
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  // 2023-01-01은 일요일이다.
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(2023, 0, 1 + weekStartsOn + i)));
}
