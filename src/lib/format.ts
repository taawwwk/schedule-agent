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
