/**
 * 기능 사용 가능 여부를 확인하는 단일 지점.
 * 지금은 모든 기능을 허용한다. 나중에 구독(인앱 결제)을 붙일 때 이 함수만 바꾸면 되도록,
 * 화면과 로직은 기능을 쓰기 전에 반드시 여기를 거친다.
 */
export type Feature = 'items.create' | 'calendar.connect' | 'events.write' | 'llm.use';

export function canUse(_feature: Feature): boolean {
  return true;
}
