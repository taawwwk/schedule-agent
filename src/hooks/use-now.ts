import { useEffect, useState } from 'react';

/** 현재 시각. 일정 간격으로 갱신되어 "기한 지남" 같은 표시가 시간이 지나면 바뀐다. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}
