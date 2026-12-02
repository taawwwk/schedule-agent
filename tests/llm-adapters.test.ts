import { describe, expect, it } from 'vitest';

import { DEFAULT_LLM_SETTINGS } from '@/core/llm/settings';
import { LlmError, type LlmMessage, type LlmRequest, type LlmToolDefinition } from '@/core/llm/types';
import { createAnthropicClient } from '@/providers/llm/anthropic-adapter';
import { createLlmClient } from '@/providers/llm/create-llm-client';
import { createOpenAiCompatibleClient } from '@/providers/llm/openai-compatible-adapter';

import { fakeFetch } from './helpers';

const jsonBody = (call: { init?: RequestInit }) => JSON.parse(String(call.init?.body));
const headers = (call: { init?: RequestInit }) => call.init?.headers as Record<string, string>;

const TOOL: LlmToolDefinition = {
  name: 'get_schedule',
  description: '기간의 일정을 조회한다',
  inputSchema: {
    type: 'object',
    properties: { from: { type: 'string' }, to: { type: 'string' } },
    required: ['from', 'to'],
    additionalProperties: false,
  },
  strict: true,
};

const request = (messages: LlmMessage[], extra: Partial<LlmRequest> = {}): LlmRequest => ({
  system: '너는 일정 비서다.',
  messages,
  ...extra,
});

const catchError = async (promise: Promise<unknown>): Promise<LlmError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LlmError) return error;
    throw error;
  }
  throw new Error('expected LlmError');
};

describe('Anthropic 어댑터', () => {
  const client = (fetchFn: ReturnType<typeof fakeFetch>['fetchFn'], model = 'claude-haiku-5-5') =>
    createAnthropicClient({
      endpoint: 'https://api.anthropic.com/',
      model,
      apiKey: 'sk-test',
      fetch: fetchFn,
    });

  const textResponse = (text: string) => ({
    model: 'claude-haiku-5-5',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 12, output_tokens: 5 },
  });

  it('요청: 주소, 인증·버전 헤더, 본문을 Messages API 형식으로 보낸다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: textResponse('안녕하세요') }]);

    const response = await client(fetchFn).complete(
      request([{ role: 'user', content: '안녕' }], { tools: [TOOL], effort: 'low' }),
    );

    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(headers(calls[0])).toMatchObject({
      'x-api-key': 'sk-test',
      'anthropic-version': '2026-10-21',
      'Content-Type': 'application/json',
    });
    expect(jsonBody(calls[0])).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 16000,
      system: '너는 일정 비서다.',
      messages: [{ role: 'user', content: '안녕' }],
      tools: [
        {
          name: 'get_schedule',
          description: '기간의 일정을 조회한다',
          input_schema: TOOL.inputSchema,
          strict: true,
        },
      ],
      output_config: { effort: 'low' },
    });
    expect(response).toMatchObject({
      message: { role: 'assistant', content: '안녕하세요', toolCalls: [] },
      stopReason: 'end',
      usage: { inputTokens: 12, outputTokens: 5 },
      model: 'claude-haiku-5-5',
    });
  });

  it('쓰지 않는 선택 항목(도구, 수고 정도)은 본문에 넣지 않는다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: textResponse('ok') }]);
    await client(fetchFn).complete(request([{ role: 'user', content: 'hi' }], { maxOutputTokens: 500 }));

    const body = jsonBody(calls[0]);
    expect(body.max_tokens).toBe(500);
    expect(body).not.toHaveProperty('tools');
    expect(body).not.toHaveProperty('output_config');
    expect(body).not.toHaveProperty('thinking');
    expect(body).not.toHaveProperty('temperature');
  });

  it('도구 호출 응답을 읽고, 추론 블록 등 원문을 보관한다', async () => {
    const content = [
      { type: 'thinking', thinking: '', signature: 'sig-1' },
      { type: 'text', text: '일정을 확인해 볼게요.' },
      { type: 'tool_use', id: 'toolu_1', name: 'get_schedule', input: { from: '2026-11-16', to: '2026-11-22' } },
    ];
    const { fetchFn } = fakeFetch([
      { body: { model: 'm', content, stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 2 } } },
    ]);

    const response = await client(fetchFn).complete(request([{ role: 'user', content: '이번 주 일정?' }]));

    expect(response.stopReason).toBe('tool_use');
    expect(response.message.content).toBe('일정을 확인해 볼게요.');
    expect(response.message.toolCalls).toEqual([
      { id: 'toolu_1', name: 'get_schedule', input: { from: '2026-11-16', to: '2026-11-22' } },
    ]);
    expect(response.message.providerState).toEqual(content);
  });

  it('이어지는 요청: 받은 응답의 원문 블록을 그대로 되돌려 보내고, 도구 결과는 한 메시지에 담는다', async () => {
    const assistantContent = [
      { type: 'thinking', thinking: '', signature: 'sig-1' },
      { type: 'tool_use', id: 'toolu_1', name: 'get_schedule', input: { from: 'a', to: 'b' } },
      { type: 'tool_use', id: 'toolu_2', name: 'get_schedule', input: { from: 'c', to: 'd' } },
    ];
    const { fetchFn, calls } = fakeFetch([{ body: textResponse('정리했습니다') }]);

    await client(fetchFn).complete(
      request([
        { role: 'user', content: '이번 주 일정?' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'toolu_1', name: 'get_schedule', input: { from: 'a', to: 'b' } },
            { id: 'toolu_2', name: 'get_schedule', input: { from: 'c', to: 'd' } },
          ],
          providerState: assistantContent,
        },
        {
          role: 'tool',
          results: [
            { toolCallId: 'toolu_1', content: '[]' },
            { toolCallId: 'toolu_2', content: 'from이 to보다 늦습니다', isError: true },
          ],
        },
      ]),
    );

    expect(jsonBody(calls[0]).messages).toEqual([
      { role: 'user', content: '이번 주 일정?' },
      { role: 'assistant', content: assistantContent },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '[]' },
          { type: 'tool_result', tool_use_id: 'toolu_2', content: 'from이 to보다 늦습니다', is_error: true },
        ],
      },
    ]);
  });

  it('원문이 없는 assistant 메시지(저장해 둔 지난 대화)는 글과 도구 호출로 다시 만든다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: textResponse('ok') }]);

    await client(fetchFn).complete(
      request([
        { role: 'user', content: '내일 회의 잡아줘' },
        { role: 'assistant', content: '몇 시가 좋을까요?', toolCalls: [] },
        { role: 'assistant', content: '', toolCalls: [] },
        { role: 'user', content: '3시' },
      ]),
    );

    expect(jsonBody(calls[0]).messages).toEqual([
      { role: 'user', content: '내일 회의 잡아줘' },
      { role: 'assistant', content: [{ type: 'text', text: '몇 시가 좋을까요?' }] },
      // 내용이 빈 assistant 메시지는 보내지 않는다.
      { role: 'user', content: '3시' },
    ]);
  });

  it('거절된 응답은 내용이 비어 있어도 오류 없이 refusal로 알린다', async () => {
    const { fetchFn } = fakeFetch([
      {
        body: {
          model: 'm',
          content: [],
          stop_reason: 'refusal',
          stop_details: null,
          usage: { input_tokens: 3, output_tokens: 0 },
        },
      },
    ]);
    const response = await client(fetchFn).complete(request([{ role: 'user', content: 'x' }]));
    expect(response).toMatchObject({
      stopReason: 'refusal',
      message: { content: '', toolCalls: [] },
    });
  });

  it('종료 이유를 공통 값으로 바꾼다', async () => {
    const stopReasonFor = async (stop_reason: string) => {
      const { fetchFn } = fakeFetch([{ body: { ...textResponse('x'), stop_reason } }]);
      return (await client(fetchFn).complete(request([{ role: 'user', content: 'x' }]))).stopReason;
    };
    expect(await stopReasonFor('max_tokens')).toBe('max_tokens');
    expect(await stopReasonFor('stop_sequence')).toBe('end');
    expect(await stopReasonFor('pause_turn')).toBe('other');
  });

  it('HTTP 오류를 종류별로 구분하고, 서버가 준 설명을 담는다', async () => {
    const errorFor = (status: number) =>
      catchError(
        client(
          fakeFetch([
            { status, body: { type: 'error', error: { type: 'x', message: `설명 ${status}` } } },
          ]).fetchFn,
        ).complete(request([{ role: 'user', content: 'x' }])),
      );

    expect(await errorFor(401)).toMatchObject({ kind: 'auth', status: 401, message: '설명 401', retryable: false });
    expect(await errorFor(403)).toMatchObject({ kind: 'auth' });
    expect(await errorFor(404)).toMatchObject({ kind: 'not_found' });
    expect(await errorFor(400)).toMatchObject({ kind: 'invalid_request', retryable: false });
    expect(await errorFor(429)).toMatchObject({ kind: 'rate_limit', retryable: true });
    expect(await errorFor(529)).toMatchObject({ kind: 'server', retryable: true });
  });

  it('연결 실패는 network, JSON이 아닌 응답은 bad_response', async () => {
    const failing = createAnthropicClient({
      endpoint: 'https://api.anthropic.com',
      model: 'claude-haiku-5-5',
      apiKey: 'k',
      fetch: async () => {
        throw new TypeError('Network request failed');
      },
    });
    expect(await catchError(failing.complete(request([{ role: 'user', content: 'x' }])))).toMatchObject({
      kind: 'network',
      retryable: true,
    });

    const html = createAnthropicClient({
      endpoint: 'https://example.com',
      model: 'm',
      apiKey: 'k',
      fetch: async () => new Response('<html>hello</html>', { status: 200 }),
    });
    expect(await catchError(html.complete(request([{ role: 'user', content: 'x' }])))).toMatchObject({
      kind: 'bad_response',
    });

    const noContent = client(fakeFetch([{ body: { hello: 'world' } }]).fetchFn);
    expect(await catchError(noContent.complete(request([{ role: 'user', content: 'x' }])))).toMatchObject({
      kind: 'bad_response',
    });
  });

  describe('거절 시 대체 모델', () => {
    const userTurn = request([{ role: 'user', content: 'x' }]);

    it('지원하는 모델을 공식 주소로 부를 때만 켠다', async () => {
      const supported = fakeFetch([{ body: textResponse('ok') }]);
      await client(supported.fetchFn, 'claude-opus-5-5').complete(userTurn);
      expect(headers(supported.calls[0])['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
      expect(jsonBody(supported.calls[0]).fallbacks).toBe('default');

      const unsupportedModel = fakeFetch([{ body: textResponse('ok') }]);
      await client(unsupportedModel.fetchFn, 'claude-haiku-5-5').complete(userTurn);
      expect(headers(unsupportedModel.calls[0])).not.toHaveProperty('anthropic-beta');
      expect(jsonBody(unsupportedModel.calls[0])).not.toHaveProperty('fallbacks');

      const otherHost = fakeFetch([{ body: textResponse('ok') }]);
      await createAnthropicClient({
        endpoint: 'https://api.anthropic.com.proxy.example.com',
        model: 'claude-opus-5-5',
        apiKey: 'k',
        fetch: otherHost.fetchFn,
      }).complete(userTurn);
      expect(jsonBody(otherHost.calls[0])).not.toHaveProperty('fallbacks');
    });

    it('계정에서 이 기능을 쓸 수 없으면 끄고 다시 보내며, 이후에도 끈 채로 둔다', async () => {
      const { fetchFn, calls } = fakeFetch([
        {
          status: 400,
          body: {
            type: 'error',
            error: {
              type: 'invalid_request_error',
              message: 'Unexpected value(s) `server-side-fallback-2026-07-01` for the `anthropic-beta` header.',
            },
          },
        },
        { body: textResponse('첫 응답') },
        { body: textResponse('둘째 응답') },
      ]);
      const opus = client(fetchFn, 'claude-opus-5-5');

      expect((await opus.complete(userTurn)).message.content).toBe('첫 응답');
      expect((await opus.complete(userTurn)).message.content).toBe('둘째 응답');

      expect(calls).toHaveLength(3);
      expect(jsonBody(calls[0]).fallbacks).toBe('default');
      expect(jsonBody(calls[1])).not.toHaveProperty('fallbacks');
      expect(headers(calls[2])).not.toHaveProperty('anthropic-beta');
    });

    it('다른 이유의 400은 다시 보내지 않고 그대로 오류로 알린다', async () => {
      const { fetchFn, calls } = fakeFetch([
        { status: 400, body: { type: 'error', error: { type: 'x', message: 'max_tokens: too large' } } },
      ]);
      const error = await catchError(client(fetchFn, 'claude-opus-5-5').complete(userTurn));
      expect(error.kind).toBe('invalid_request');
      expect(calls).toHaveLength(1);
    });
  });
});

describe('OpenAI 호환 어댑터', () => {
  const client = (fetchFn: ReturnType<typeof fakeFetch>['fetchFn'], apiKey = 'key-1') =>
    createOpenAiCompatibleClient({
      endpoint: 'http://192.168.0.10:8000/v1/',
      model: 'my-model',
      apiKey,
      fetch: fetchFn,
    });

  const completion = (message: Record<string, unknown>, finish_reason = 'stop') => ({
    model: 'my-model',
    choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason }],
    usage: { prompt_tokens: 20, completion_tokens: 7 },
  });

  it('요청: 시스템 지시를 첫 메시지로, 도구를 function 형식으로 보낸다', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: completion({ content: '안녕하세요' }) }]);

    const response = await client(fetchFn).complete(
      request([{ role: 'user', content: '안녕' }], { tools: [TOOL], effort: 'high' }),
    );

    expect(calls[0].url).toBe('http://192.168.0.10:8000/v1/chat/completions');
    expect(headers(calls[0]).Authorization).toBe('Bearer key-1');
    expect(jsonBody(calls[0])).toEqual({
      model: 'my-model',
      messages: [
        { role: 'system', content: '너는 일정 비서다.' },
        { role: 'user', content: '안녕' },
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: 'get_schedule',
            description: '기간의 일정을 조회한다',
            parameters: TOOL.inputSchema,
            strict: true,
          },
        },
      ],
    });
    expect(response).toMatchObject({
      message: { content: '안녕하세요', toolCalls: [] },
      stopReason: 'end',
      usage: { inputTokens: 20, outputTokens: 7 },
    });
  });

  it('키가 없으면 인증 헤더를 보내지 않는다(로컬 서버)', async () => {
    const { fetchFn, calls } = fakeFetch([{ body: completion({ content: 'ok' }) }]);
    await client(fetchFn, '').complete(request([{ role: 'user', content: 'x' }], { maxOutputTokens: 300 }));
    expect(headers(calls[0])).not.toHaveProperty('Authorization');
    expect(jsonBody(calls[0]).max_tokens).toBe(300);
  });

  it('도구 호출: 문자열로 온 인자를 읽고, 결과는 호출마다 메시지 하나로 돌려보낸다', async () => {
    const first = fakeFetch([
      {
        body: completion(
          {
            content: null,
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: { name: 'get_schedule', arguments: '{"from":"a","to":"b"}' },
              },
            ],
          },
          'tool_calls',
        ),
      },
    ]);
    const response = await client(first.fetchFn).complete(request([{ role: 'user', content: '일정?' }]));

    expect(response.stopReason).toBe('tool_use');
    expect(response.message).toMatchObject({
      content: '',
      toolCalls: [{ id: 'call_1', name: 'get_schedule', input: { from: 'a', to: 'b' } }],
    });

    const second = fakeFetch([{ body: completion({ content: '없습니다' }) }]);
    await client(second.fetchFn).complete(
      request([
        { role: 'user', content: '일정?' },
        response.message,
        { role: 'tool', results: [{ toolCallId: 'call_1', content: '[]' }] },
      ]),
    );

    expect(jsonBody(second.calls[0]).messages.slice(2)).toEqual([
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'get_schedule', arguments: '{"from":"a","to":"b"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '[]' },
    ]);
  });

  it('인자가 올바른 JSON이 아니면 호출에 그 사실을 적어 둔다(던지지 않는다)', async () => {
    const { fetchFn } = fakeFetch([
      {
        body: completion({
          content: null,
          tool_calls: [
            { id: 'call_1', type: 'function', function: { name: 'get_schedule', arguments: '{"from": ' } },
            { id: 'call_2', type: 'function', function: { name: 'get_schedule', arguments: '' } },
          ],
        }),
      },
    ]);

    const response = await client(fetchFn).complete(request([{ role: 'user', content: 'x' }]));

    expect(response.message.toolCalls[0].input).toBeUndefined();
    expect(response.message.toolCalls[0].inputError).toContain('not valid JSON');
    expect(response.message.toolCalls[1]).toEqual({ id: 'call_2', name: 'get_schedule', input: {} });
    // 종료 이유를 stop으로 적는 서버라도 도구 호출이 있으면 tool_use로 본다.
    expect(response.stopReason).toBe('tool_use');
  });

  it('종료 이유와 오류를 공통 값으로 바꾼다', async () => {
    const stopReasonFor = async (finish_reason: string) => {
      const { fetchFn } = fakeFetch([{ body: completion({ content: 'x' }, finish_reason) }]);
      return (await client(fetchFn).complete(request([{ role: 'user', content: 'x' }]))).stopReason;
    };
    expect(await stopReasonFor('length')).toBe('max_tokens');
    expect(await stopReasonFor('content_filter')).toBe('refusal');

    const unauthorized = client(
      fakeFetch([{ status: 401, body: { error: { message: 'Incorrect API key' } } }]).fetchFn,
    );
    expect(await catchError(unauthorized.complete(request([{ role: 'user', content: 'x' }])))).toMatchObject({
      kind: 'auth',
      message: 'Incorrect API key',
    });

    const wrongShape = client(fakeFetch([{ body: { content: [] } }]).fetchFn);
    expect(await catchError(wrongShape.complete(request([{ role: 'user', content: 'x' }])))).toMatchObject({
      kind: 'bad_response',
    });
  });
});

describe('createLlmClient', () => {
  it('설정의 제공사에 맞는 어댑터를 고른다', async () => {
    const anthropic = fakeFetch([
      { body: { model: 'm', content: [], stop_reason: 'end_turn', usage: {} } },
    ]);
    await createLlmClient(
      { ...DEFAULT_LLM_SETTINGS, model: 'claude-haiku-5-5' },
      { apiKey: 'k', fetch: anthropic.fetchFn },
    ).complete(request([{ role: 'user', content: 'x' }]));
    expect(anthropic.calls[0].url).toBe('https://api.anthropic.com/v1/messages');

    const openai = fakeFetch([{ body: { choices: [{ message: { content: 'x' }, finish_reason: 'stop' }] } }]);
    await createLlmClient(
      { route: 'direct', provider: 'openai-compatible', endpoint: 'http://localhost:11434/v1', model: 'm' },
      { apiKey: '', fetch: openai.fetchFn },
    ).complete(request([{ role: 'user', content: 'x' }]));
    expect(openai.calls[0].url).toBe('http://localhost:11434/v1/chat/completions');
  });

  it('중계 서버 경유는 아직 지원하지 않는다고 알린다(요청을 보내지 않는다)', async () => {
    const { fetchFn, calls } = fakeFetch([]);
    const client = createLlmClient(
      { ...DEFAULT_LLM_SETTINGS, route: 'relay' },
      { apiKey: 'k', fetch: fetchFn },
    );
    expect(await catchError(client.complete(request([{ role: 'user', content: 'x' }])))).toMatchObject({
      kind: 'unsupported',
    });
    expect(calls).toHaveLength(0);
  });
});
