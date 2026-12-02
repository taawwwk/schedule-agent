import { trimEndpoint } from '../../core/llm/settings';
import {
  LlmError,
  type FetchLike,
  type LlmClient,
  type LlmMessage,
  type LlmRequest,
  type LlmResponse,
  type LlmStopReason,
  type LlmToolCall,
} from '../../core/llm/types';
import { errorKindForStatus, isRecord, postJson } from './http';

/**
 * Anthropic Messages API 어댑터. 기기에서 HTTP로 직접 호출한다.
 * (공식 TypeScript SDK는 React Native를 지원하지 않는다.)
 * 순수 TypeScript라 Node의 테스트와 평가 스크립트에서도 그대로 쓴다.
 */

const API_VERSION = '2026-10-21';

/** 스트리밍 없이 받는 요청의 기본 응답 길이 상한. 너무 작으면 응답이 중간에 잘린다. */
const DEFAULT_MAX_OUTPUT_TOKENS = 16000;

/**
 * 서버 쪽 대체 모델 기능. 안전장치가 요청을 거절하면 Anthropic이 권장하는 다른 모델로
 * 같은 요청을 다시 실행해 준다. 이 기능을 받는 모델에만, 공식 주소로 보낼 때만 켠다.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const FALLBACK_MODELS: ReadonlySet<string> = new Set([
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
]);
const OFFICIAL_HOST = 'api.anthropic.com';

type ContentBlock = Record<string, unknown> & { type: string };

function isOfficialEndpoint(endpoint: string): boolean {
  try {
    return new URL(endpoint).hostname === OFFICIAL_HOST;
  } catch {
    return false;
  }
}

/** 공통 형식의 대화를 Messages API의 messages 배열로 바꾼다. */
export function toAnthropicMessages(messages: readonly LlmMessage[]): unknown[] {
  const converted: unknown[] = [];

  for (const message of messages) {
    if (message.role === 'user') {
      converted.push({ role: 'user', content: message.content });
      continue;
    }

    if (message.role === 'tool') {
      // 한 응답의 도구 결과는 모두 하나의 user 메시지에 담아야 한다.
      converted.push({
        role: 'user',
        content: message.results.map((result) => ({
          type: 'tool_result',
          tool_use_id: result.toolCallId,
          content: result.content,
          ...(result.isError ? { is_error: true } : {}),
        })),
      });
      continue;
    }

    // 이 어댑터가 받은 응답이면 원문 블록을 그대로 되돌려 보낸다.
    // 추론 블록은 그것이 만들어진 대화에 묶여 있어서, 고치거나 빼면 서버가 요청을 거부할 수 있다.
    if (Array.isArray(message.providerState)) {
      converted.push({ role: 'assistant', content: message.providerState });
      continue;
    }

    const blocks: ContentBlock[] = [];
    if (message.content) blocks.push({ type: 'text', text: message.content });
    for (const call of message.toolCalls) {
      blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.input ?? {} });
    }
    // 내용이 없는 assistant 메시지는 보낼 수 없다.
    if (blocks.length > 0) converted.push({ role: 'assistant', content: blocks });
  }

  return converted;
}

function toStopReason(value: unknown): LlmStopReason {
  switch (value) {
    case 'end_turn':
    case 'stop_sequence':
      return 'end';
    case 'tool_use':
      return 'tool_use';
    case 'max_tokens':
      return 'max_tokens';
    case 'refusal':
      return 'refusal';
    default:
      return 'other';
  }
}

/** Messages API 응답을 공통 형식으로 바꾼다. */
export function fromAnthropicResponse(json: unknown): LlmResponse {
  if (!isRecord(json) || !Array.isArray(json.content)) {
    throw new LlmError('bad_response', 'response has no content array');
  }

  // 거절된 응답은 content가 비어 있을 수 있다. 블록 종류를 가정하지 않고 아는 것만 읽는다.
  const blocks = json.content.filter(
    (block): block is ContentBlock => isRecord(block) && typeof block.type === 'string',
  );
  const text = blocks
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('');
  const toolCalls: LlmToolCall[] = blocks
    .filter((block) => block.type === 'tool_use')
    .map((block) => ({ id: String(block.id), name: String(block.name), input: block.input }));

  const usage = isRecord(json.usage) ? json.usage : {};
  return {
    message: { role: 'assistant', content: text, toolCalls, providerState: json.content },
    stopReason: toStopReason(json.stop_reason),
    usage: {
      inputTokens: Number(usage.input_tokens ?? 0),
      outputTokens: Number(usage.output_tokens ?? 0),
    },
    model: typeof json.model === 'string' ? json.model : '',
  };
}

export function createAnthropicClient(config: {
  endpoint: string;
  model: string;
  apiKey: string;
  fetch: FetchLike;
}): LlmClient {
  const url = `${trimEndpoint(config.endpoint)}/v1/messages`;
  // 이 계정에서 대체 모델 기능을 쓸 수 없다고 확인되면 이후 요청에서는 끈다.
  let fallbackEnabled = FALLBACK_MODELS.has(config.model) && isOfficialEndpoint(config.endpoint);

  const send = (request: LlmRequest, withFallback: boolean, signal?: AbortSignal) =>
    postJson(
      config.fetch,
      url,
      {
        'x-api-key': config.apiKey,
        'anthropic-version': API_VERSION,
        ...(withFallback ? { 'anthropic-beta': FALLBACK_BETA } : {}),
      },
      {
        model: config.model,
        max_tokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        system: request.system,
        messages: toAnthropicMessages(request.messages),
        ...(request.tools?.length
          ? {
              tools: request.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                input_schema: tool.inputSchema,
                ...(tool.strict ? { strict: true } : {}),
              })),
            }
          : {}),
        ...(request.effort ? { output_config: { effort: request.effort } } : {}),
        ...(withFallback ? { fallbacks: 'default' } : {}),
      },
      signal,
    );

  return {
    async complete(request, options) {
      let result = await send(request, fallbackEnabled, options?.signal);

      // 베타 기능이 이 계정에 열려 있지 않으면 서버가 헤더 값을 거부한다. 기능 없이 한 번 다시 보낸다.
      if (
        fallbackEnabled &&
        result.status === 400 &&
        JSON.stringify(result.json).includes('anthropic-beta')
      ) {
        fallbackEnabled = false;
        result = await send(request, false, options?.signal);
      }

      if (!result.ok) {
        const error = isRecord(result.json) && isRecord(result.json.error) ? result.json.error : {};
        throw new LlmError(
          errorKindForStatus(result.status),
          typeof error.message === 'string' ? error.message : `HTTP ${result.status}`,
          result.status,
        );
      }
      return fromAnthropicResponse(result.json);
    },
  };
}
