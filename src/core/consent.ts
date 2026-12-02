/**
 * AI 처리 동의.
 * LLM 기능을 쓰면 일정과 할 일의 내용이 사용자가 설정한 LLM 제공사로 전송된다.
 * 사용자가 이를 알고 동의하기 전에는 LLM을 호출하지 않는다.
 */

/**
 * 고지 내용의 버전. 전송되는 데이터의 범위나 보내는 곳이 달라지도록 고지문을 바꾸면 올린다.
 * 그러면 이전 버전에 동의한 사용자에게 다시 묻는다.
 */
export const LLM_CONSENT_VERSION = 1;

export interface ConsentRecord {
  version: number;
  granted: boolean;
  /** 결정한 시각(ISO 8601). */
  decidedAt: string;
}

/**
 * - undecided: 아직 묻지 않았거나, 고지 내용이 바뀌어 다시 물어야 한다.
 * - granted / declined: 현재 고지 내용에 대해 사용자가 결정했다.
 */
export type ConsentStatus = 'undecided' | 'granted' | 'declined';

export function consentStatus(record: ConsentRecord | null): ConsentStatus {
  if (!record || record.version < LLM_CONSENT_VERSION) return 'undecided';
  return record.granted ? 'granted' : 'declined';
}

export function newConsentRecord(granted: boolean, now: Date): ConsentRecord {
  return { version: LLM_CONSENT_VERSION, granted, decidedAt: now.toISOString() };
}
