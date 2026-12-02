import { z } from 'zod';

/**
 * LLM 연결 설정. 사용자가 설정 화면에서 바꾼다.
 * API 키는 여기 없다. 키는 기기 보안 저장소에만 둔다.
 */

export const LLM_PROVIDERS = ['anthropic', 'openai-compatible'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

/**
 * 호출 경로.
 * - direct: 기기에서 제공사로 직접 호출한다(사용자의 키).
 * - relay: 중계 서버를 거친다. 배포 때를 위해 자리만 마련해 두었고 아직 구현하지 않았다.
 */
export const LLM_ROUTES = ['direct', 'relay'] as const;
export type LlmRoute = (typeof LLM_ROUTES)[number];

const httpUrl = z
  .string()
  .trim()
  .refine((value) => /^https?:\/\/[^\s/]+/i.test(value));

export const llmSettingsSchema = z.object({
  route: z.enum(LLM_ROUTES),
  provider: z.enum(LLM_PROVIDERS),
  /** 제공사 API의 기준 주소. */
  endpoint: httpUrl,
  model: z.string().trim().min(1),
});

export type LlmSettings = z.infer<typeof llmSettingsSchema>;

/**
 * 제공사를 고르면 채워 넣는 기본값.
 * OpenAI 호환은 자체 호스팅 서버 등 어디든 가리킬 수 있어서 기본 주소와 모델이 없다.
 */
export const LLM_PROVIDER_DEFAULTS: Record<LlmProvider, { endpoint: string; model: string }> = {
  anthropic: { endpoint: 'https://api.anthropic.com', model: 'claude-opus-5-5' },
  'openai-compatible': { endpoint: '', model: '' },
};

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  route: 'direct',
  provider: 'anthropic',
  ...LLM_PROVIDER_DEFAULTS.anthropic,
};

/** 주소 끝의 슬래시를 떼어 경로를 붙이기 좋게 만든다. */
export function trimEndpoint(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, '');
}
