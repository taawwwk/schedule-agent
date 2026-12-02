import { beforeEach, describe, expect, it } from 'vitest';

import { consentStatus, LLM_CONSENT_VERSION } from '@/core/consent';
import { DEFAULT_LLM_SETTINGS, llmSettingsSchema, trimEndpoint } from '@/core/llm/settings';
import {
  createLlmService,
  LLM_CONSENT_KEY,
  llmApiKeyStorageKey,
  LlmUnavailableError,
  type LlmService,
} from '@/llm/llm-service';
import { createMemorySecureStorage, type SecureStorage } from '@/platform/secure-storage';

import { createTestDatabase, fakeFetch } from './helpers';

const NOW = new Date('2026-11-16T09:00:00Z');

describe('AI 처리 동의', () => {
  it('기록이 없으면 아직 묻지 않은 것이다', () => {
    expect(consentStatus(null)).toBe('undecided');
  });

  it('현재 고지 내용에 대한 결정만 유효하다', () => {
    const record = { version: LLM_CONSENT_VERSION, decidedAt: NOW.toISOString() };
    expect(consentStatus({ ...record, granted: true })).toBe('granted');
    expect(consentStatus({ ...record, granted: false })).toBe('declined');
    // 고지 내용이 바뀌면(버전이 오르면) 이전 동의는 효력이 없고 다시 물어야 한다.
    expect(consentStatus({ ...record, version: LLM_CONSENT_VERSION - 1, granted: true })).toBe(
      'undecided',
    );
  });
});

describe('LLM 설정 형식', () => {
  it('주소는 http(s)여야 하고 모델 이름이 있어야 한다', () => {
    expect(llmSettingsSchema.safeParse(DEFAULT_LLM_SETTINGS).success).toBe(true);
    expect(llmSettingsSchema.safeParse({ ...DEFAULT_LLM_SETTINGS, endpoint: 'api.anthropic.com' }).success).toBe(false);
    expect(llmSettingsSchema.safeParse({ ...DEFAULT_LLM_SETTINGS, endpoint: '' }).success).toBe(false);
    expect(llmSettingsSchema.safeParse({ ...DEFAULT_LLM_SETTINGS, model: '  ' }).success).toBe(false);
    expect(
      llmSettingsSchema.parse({ ...DEFAULT_LLM_SETTINGS, endpoint: ' http://192.168.0.10:8000/v1 ', model: ' m ' }),
    ).toMatchObject({ endpoint: 'http://192.168.0.10:8000/v1', model: 'm' });
  });

  it('주소 끝의 슬래시를 뗀다', () => {
    expect(trimEndpoint('https://api.anthropic.com//')).toBe('https://api.anthropic.com');
  });
});

describe('LLM 서비스', () => {
  let ctx: ReturnType<typeof createTestDatabase>;
  let storage: SecureStorage;
  let fetch: ReturnType<typeof fakeFetch>;
  let service: LlmService;

  const okResponse = {
    model: 'claude-opus-5-5',
    content: [{ type: 'text', text: ' pong ' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 10, output_tokens: 2 },
  };

  const setup = (responses: Parameters<typeof fakeFetch>[0] = []) => {
    fetch = fakeFetch(responses);
    service = createLlmService({
      settings: ctx.settings,
      storage,
      fetch: fetch.fetchFn,
      now: () => NOW,
    });
  };

  beforeEach(() => {
    ctx = createTestDatabase();
    storage = createMemorySecureStorage();
    setup();
  });

  it('처음에는 기본 설정이고, 동의도 키도 없다', async () => {
    expect(await service.getAvailability()).toEqual({
      consent: 'undecided',
      configured: false,
      settings: DEFAULT_LLM_SETTINGS,
    });
  });

  it('동의하기 전에는 키가 있어도 클라이언트를 내주지 않는다', async () => {
    await service.setApiKey('anthropic', 'sk-test');

    await expect(service.getClient()).rejects.toMatchObject({
      name: LlmUnavailableError.name,
      reason: 'consent',
    });

    await service.setConsent(false);
    await expect(service.getClient()).rejects.toMatchObject({ reason: 'consent' });
    expect(fetch.calls).toHaveLength(0);
  });

  it('동의했어도 키가 없으면 내주지 않는다', async () => {
    await service.setConsent(true);
    await expect(service.getClient()).rejects.toMatchObject({ reason: 'not-configured' });
  });

  it('동의하고 키를 넣으면 설정대로 요청을 보낸다', async () => {
    setup([{ body: okResponse }]);
    await service.setConsent(true);
    await service.setApiKey('anthropic', '  sk-test  ');

    const client = await service.getClient();
    await client.complete({ system: 's', messages: [{ role: 'user', content: 'hi' }] });

    expect(fetch.calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect((fetch.calls[0].init?.headers as Record<string, string>)['x-api-key']).toBe('sk-test');
    expect(JSON.parse(String(fetch.calls[0].init?.body)).model).toBe('claude-opus-5-5');
  });

  it('동의를 철회하면 다시 막힌다', async () => {
    await service.setConsent(true);
    await service.setApiKey('anthropic', 'sk-test');
    await service.getClient();

    await service.setConsent(false);

    await expect(service.getClient()).rejects.toMatchObject({ reason: 'consent' });
    expect((await service.getAvailability()).consent).toBe('declined');
  });

  it('동의 기록에는 고지 버전과 결정 시각이 남는다', async () => {
    await service.setConsent(true);
    expect(await ctx.settings.get(LLM_CONSENT_KEY)).toEqual({
      version: LLM_CONSENT_VERSION,
      granted: true,
      decidedAt: '2026-11-16T09:00:00.000Z',
    });
  });

  it('API 키는 보안 저장소에만 있고 DB에는 없다. 빈 값을 넣으면 지운다', async () => {
    await service.setApiKey('anthropic', 'sk-secret-value');

    expect(await storage.get(llmApiKeyStorageKey('anthropic'))).toBe('sk-secret-value');
    const everything = JSON.stringify(ctx.sqlite.prepare('SELECT * FROM settings').all());
    expect(everything).not.toContain('sk-secret-value');
    expect(await service.hasApiKey('anthropic')).toBe(true);

    await service.setApiKey('anthropic', '   ');
    expect(await storage.get(llmApiKeyStorageKey('anthropic'))).toBeNull();
    expect(await service.hasApiKey('anthropic')).toBe(false);
  });

  it('설정을 저장하면 다음부터 그 제공사와 주소를 쓴다. 키는 제공사마다 따로다', async () => {
    setup([{ body: { model: 'local', choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] } }]);
    await service.setConsent(true);
    await service.setApiKey('anthropic', 'sk-anthropic');
    await service.saveSettings({
      route: 'direct',
      provider: 'openai-compatible',
      endpoint: 'http://192.168.0.10:8000/v1/',
      model: 'local-model',
    });

    // 자체 호스팅 서버는 키 없이도 쓸 수 있다.
    expect((await service.getAvailability()).configured).toBe(true);
    const client = await service.getClient();
    await client.complete({ system: '', messages: [{ role: 'user', content: 'hi' }] });

    expect(fetch.calls[0].url).toBe('http://192.168.0.10:8000/v1/chat/completions');
    expect(fetch.calls[0].init?.headers).not.toHaveProperty('Authorization');
    expect(JSON.stringify(fetch.calls[0])).not.toContain('sk-anthropic');
  });

  it('형식이 틀린 설정은 저장하지 않는다', async () => {
    await expect(
      service.saveSettings({ ...DEFAULT_LLM_SETTINGS, endpoint: 'not a url' }),
    ).rejects.toThrow();
    expect(await service.getSettings()).toEqual(DEFAULT_LLM_SETTINGS);
  });

  it('저장된 설정이 손상되어 있으면 기본 설정으로 동작한다', async () => {
    await ctx.settings.set('llm.settings', { provider: 'unknown' });
    expect(await service.getSettings()).toEqual(DEFAULT_LLM_SETTINGS);
  });

  describe('연결 테스트', () => {
    it('성공하면 응답한 모델과 답을 돌려준다. 일정 데이터는 보내지 않는다', async () => {
      setup([{ body: okResponse }]);
      await service.setConsent(true);
      await service.setApiKey('anthropic', 'sk-test');
      await ctx.items.createTask({ title: '비밀 일정', startAt: null, dueAt: null, priority: 'mid' });

      expect(await service.testConnection()).toEqual({
        ok: true,
        model: 'claude-opus-5-5',
        reply: 'pong',
      });
      expect(String(fetch.calls[0].init?.body)).not.toContain('비밀 일정');
    });

    it('동의나 키가 없으면 요청을 보내지 않고 이유를 알린다', async () => {
      expect(await service.testConnection()).toMatchObject({ ok: false, reason: 'consent' });

      await service.setConsent(true);
      expect(await service.testConnection()).toMatchObject({ ok: false, reason: 'not-configured' });
      expect(fetch.calls).toHaveLength(0);
    });

    it('서버 오류를 종류와 설명으로 알린다', async () => {
      setup([{ status: 401, body: { type: 'error', error: { type: 'x', message: 'invalid x-api-key' } } }]);
      await service.setConsent(true);
      await service.setApiKey('anthropic', 'wrong');

      expect(await service.testConnection()).toEqual({
        ok: false,
        reason: 'auth',
        message: 'invalid x-api-key',
      });
    });
  });
});
