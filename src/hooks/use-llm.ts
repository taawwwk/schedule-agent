import { consentStatus, type ConsentRecord, type ConsentStatus } from '@/core/consent';
import { DEFAULT_LLM_SETTINGS, llmSettingsSchema, type LlmSettings } from '@/core/llm/settings';
import { useSetting } from '@/db/hooks';
import { LLM_CONSENT_KEY, LLM_SETTINGS_KEY } from '@/llm/llm-service';

/** AI 처리 동의 상태. loaded가 false인 동안은 아직 읽지 못한 것이다. */
export function useLlmConsent(): { loaded: boolean; status: ConsentStatus } {
  const { loaded, value } = useSetting<ConsentRecord>(LLM_CONSENT_KEY);
  return { loaded, status: consentStatus(value) };
}

/** 저장된 LLM 연결 설정. 없거나 형식이 맞지 않으면 기본 설정. */
export function useLlmSettings(): { loaded: boolean; settings: LlmSettings } {
  const { loaded, value } = useSetting<unknown>(LLM_SETTINGS_KEY);
  const parsed = llmSettingsSchema.safeParse(value);
  return { loaded, settings: parsed.success ? parsed.data : DEFAULT_LLM_SETTINGS };
}
