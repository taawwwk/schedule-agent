/** 다음 정시. 날짜 입력을 켤 때의 기본값으로 쓴다. (기기 로컬 시간대 기준) */
export function nextFullHour(now: Date): Date {
  const d = new Date(now);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

/** 그날의 23:59. 마감 기한 입력을 켤 때의 기본값으로 쓴다. (기기 로컬 시간대 기준) */
export function endOfDay(now: Date): Date {
  const d = new Date(now);
  d.setHours(23, 59, 0, 0);
  return d;
}
