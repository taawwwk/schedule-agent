import {
  consentStatus,
  newConsentRecord,
  type ConsentRecord,
  type ConsentStatus,
} from '../core/consent';
import {
  DEFAULT_LLM_SETTINGS,
  llmSettingsSchema,
  type LlmProvider,
  type LlmSettings,
} from '../core/llm/settings';
import { LlmError, type FetchLike, type LlmClient, type LlmErrorKind } from '../core/llm/types';
import type { SettingsRepository } from '../core/repositories';
import type { SecureStorage } from '../platform/secure-storage';
import { createLlmClient } from '../providers/llm/create-llm-client';

/**
 * LLM 사용의 관문. 설정과 동의, API 키를 한곳에서 다루고,
 * 동의하지 않았거나 설정이 끝나지 않았으면 클라이언트를 내주지 않는다.
 * 앱의 다른 코드는 LLM을 부를 때 반드시 getClient()를 거친다.
 * 순수 TypeScript라 Node 테스트에서도 그대로 돌아간다.
 */

/** 설정 저장소의 키. src/db/hooks.ts의 화면용 훅도 이 값을 쓴다. */
export const LLM_SETTINGS_KEY = 'llm.settings';
export const LLM_CONSENT_KEY = 'llm.consent';

/** 제공사마다 키를 따로 보관해서, 제공사를 바꿨다가 돌아와도 다시 입력하지 않게 한다. */
export function llmApiKeyStorageKey(provider: LlmProvider): string {
  return `llm.api-key.${provider}`;
}

/** 자체 호스팅 서버는 키 없이 쓰는 경우가 많다. */
export function requiresApiKey(provider: LlmProvider): boolean {
  return provider === 'anthropic';
}

/**
 * LLM을 쓸 수 없는 이유.
 * - consent: 사용자가 AI 처리에 동의하지 않았다.
 * - not-configured: API 키가 없다.
 */
export class LlmUnavailableError extends Error {
  constructor(readonly reason: 'consent' | 'not-configured') {
    super(`LLM is unavailable: ${reason}`);
    this.name = 'LlmUnavailableError';
  }
}

export interface LlmAvailability {
  consent: ConsentStatus;
  /** 지금 설정으로 요청을 보낼 수 있다(필요한 API 키가 있다). */
  configured: boolean;
  settings: LlmSettings;
}

export type LlmConnectionTestResult =
  | { ok: true; model: string; reply: string }
  | { ok: false; reason: 'consent' | 'not-configured' | LlmErrorKind; message: string };

export function createLlmService(deps: {
  settings: SettingsRepository;
  storage: SecureStorage;
  fetch: FetchLike;
  now: () => Date;
}) {
  const getSettings = async (): Promise<LlmSettings> => {
    const stored = llmSettingsSchema.safeParse(await deps.settings.get(LLM_SETTINGS_KEY));
    return stored.success ? stored.data : DEFAULT_LLM_SETTINGS;
  };

  const getApiKey = async (provider: LlmProvider): Promise<string> =>
    (await deps.storage.get(llmApiKeyStorageKey(provider))) ?? '';

  const getConsent = async (): Promise<ConsentStatus> =>
    consentStatus(await deps.settings.get<ConsentRecord>(LLM_CONSENT_KEY));

  const getClient = async (): Promise<LlmClient> => {
    if ((await getConsent()) !== 'granted') throw new LlmUnavailableError('consent');
    const settings = await getSettings();
    const apiKey = await getApiKey(settings.provider);
    if (!apiKey && requiresApiKey(settings.provider)) throw new LlmUnavailableError('not-configured');
    return createLlmClient(settings, { apiKey, fetch: deps.fetch });
  };

  return {
    getSettings,
    getClient,

    /** 형식이 맞지 않으면 zod 오류를 던진다. */
    async saveSettings(settings: LlmSettings): Promise<void> {
      await deps.settings.set(LLM_SETTINGS_KEY, llmSettingsSchema.parse(settings));
    },

    async hasApiKey(provider: LlmProvider): Promise<boolean> {
      return (await getApiKey(provider)) !== '';
    },

    /** 빈 값을 넣으면 저장된 키를 지운다. */
    async setApiKey(provider: LlmProvider, apiKey: string): Promise<void> {
      const key = llmApiKeyStorageKey(provider);
      const value = apiKey.trim();
      if (value) await deps.storage.set(key, value);
      else await deps.storage.delete(key);
    },

    async setConsent(granted: boolean): Promise<void> {
      await deps.settings.set(LLM_CONSENT_KEY, newConsentRecord(granted, deps.now()));
    },

    async getAvailability(): Promise<LlmAvailability> {
      const settings = await getSettings();
      const hasKey = (await getApiKey(settings.provider)) !== '';
      return {
        consent: await getConsent(),
        configured: hasKey || !requiresApiKey(settings.provider),
        settings,
      };
    },

    /**
     * 지금 설정으로 짧은 요청을 한 번 보내 본다. 일정 데이터는 보내지 않는다.
     * 오류는 던지지 않고 결과로 돌려준다.
     */
    async testConnection(): Promise<LlmConnectionTestResult> {
      try {
        const client = await getClient();
        const response = await client.complete({
          system: 'This is a connection test from a scheduling app. Reply with one short word.',
          messages: [{ role: 'user', content: 'ping' }],
          maxOutputTokens: 2048,
        });
        return { ok: true, model: response.model, reply: response.message.content.trim() };
      } catch (error) {
        if (error instanceof LlmUnavailableError) {
          return { ok: false, reason: error.reason, message: error.message };
        }
        if (error instanceof LlmError) {
          return { ok: false, reason: error.kind, message: error.message };
        }
        return {
          ok: false,
          reason: 'network',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}

export type LlmService = ReturnType<typeof createLlmService>;
