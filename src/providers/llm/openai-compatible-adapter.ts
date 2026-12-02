import { trimEndpoint } from '../../core/llm/settings';
import {
  LlmError,
  type FetchLike,
  type LlmClient,
  type LlmMessage,
  type LlmResponse,
  type LlmStopReason,
  type LlmToolCall,
} from '../../core/llm/types';
import { errorKindForStatus, isRecord, postJson } from './http';

/**
 * OpenAI의 Chat Completions 형식을 따르는 서버용 어댑터.
 * 자체 호스팅 모델 서버(vLLM, Ollama, llama.cpp 등)와 이 형식을 제공하는 서비스에 쓴다.
 * 순수 TypeScript라 Node의 테스트와 평가 스크립트에서도 그대로 쓴다.
 *
 * 주소는 `/chat/completions` 바로 앞까지를 받는다. 예: http://192.168.0.10:8000/v1
 */

/** 공통 형식의 대화를 Chat Completions의 messages 배열로 바꾼다. */
export function toOpenAiMessages(system: string, messages: readonly LlmMessage[]): unknown[] {
  const converted: unknown[] = system ? [{ role: 'system', content: system }] : [];

  for (const message of messages) {
    if (message.role === 'user') {
      converted.push({ role: 'user', content: message.content });
    } else if (message.role === 'tool') {
      // 이 형식은 도구 결과마다 메시지를 하나씩 쓴다. 실패 여부를 나타내는 필드가 없어 내용으로만 전한다.
      for (const result of message.results) {
        converted.push({ role: 'tool', tool_call_id: result.toolCallId, content: result.content });
      }
    } else {
      converted.push({
        role: 'assistant',
        content: message.content || null,
        ...(message.toolCalls.length > 0
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
              })),
            }
          : {}),
      });
    }
  }

  return converted;
}

function toStopReason(value: unknown): LlmStopReason {
  switch (value) {
    case 'stop':
      return 'end';
    case 'tool_calls':
    case 'function_call':
      return 'tool_use';
    case 'length':
      return 'max_tokens';
    case 'content_filter':
      return 'refusal';
    default:
      return 'other';
  }
}

/** 이 형식은 도구 인자를 JSON 문자열로 준다. 읽지 못하면 그 사실을 호출에 적어 둔다. */
function toToolCall(raw: unknown, index: number): LlmToolCall | null {
  if (!isRecord(raw) || !isRecord(raw.function)) return null;
  const call = { id: String(raw.id ?? `call_${index}`), name: String(raw.function.name ?? '') };
  const rawArguments = raw.function.arguments;

  if (typeof rawArguments !== 'string' || rawArguments.trim() === '') {
    return { ...call, input: {} };
  }
  try {
    return { ...call, input: JSON.parse(rawArguments) };
  } catch (error) {
    return {
      ...call,
      input: undefined,
      inputError: `arguments is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Chat Completions 응답을 공통 형식으로 바꾼다. */
export function fromOpenAiResponse(json: unknown): LlmResponse {
  const choice = isRecord(json) && Array.isArray(json.choices) ? json.choices[0] : undefined;
  if (!isRecord(json) || !isRecord(choice) || !isRecord(choice.message)) {
    throw new LlmError('bad_response', 'response has no choices[0].message');
  }

  const { message } = choice;
  const toolCalls = (Array.isArray(message.tool_calls) ? message.tool_calls : [])
    .map(toToolCall)
    .filter((call): call is LlmToolCall => call !== null);

  const stopReason = toStopReason(choice.finish_reason);
  const usage = isRecord(json.usage) ? json.usage : {};
  return {
    message: {
      role: 'assistant',
      content: typeof message.content === 'string' ? message.content : '',
      toolCalls,
    },
    // 도구 호출이 있는데 종료 이유를 다르게 적는 서버가 있다.
    stopReason: toolCalls.length > 0 && stopReason === 'end' ? 'tool_use' : stopReason,
    usage: {
      inputTokens: Number(usage.prompt_tokens ?? 0),
      outputTokens: Number(usage.completion_tokens ?? 0),
    },
    model: typeof json.model === 'string' ? json.model : '',
  };
}

export function createOpenAiCompatibleClient(config: {
  endpoint: string;
  model: string;
  /** 키가 필요 없는 로컬 서버면 빈 문자열. */
  apiKey: string;
  fetch: FetchLike;
}): LlmClient {
  const url = `${trimEndpoint(config.endpoint)}/chat/completions`;

  return {
    async complete(request, options) {
      const result = await postJson(
        config.fetch,
        url,
        config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
        {
          model: config.model,
          messages: toOpenAiMessages(request.system, request.messages),
          ...(request.tools?.length
            ? {
                tools: request.tools.map((tool) => ({
                  type: 'function',
                  function: {
                    name: tool.name,
                    description: tool.description,
                    parameters: tool.inputSchema,
                    ...(tool.strict ? { strict: true } : {}),
                  },
                })),
              }
            : {}),
          // 길이 제한은 서버마다 매개변수 이름이 달라서, 호출하는 쪽이 정했을 때만 보낸다.
          ...(request.maxOutputTokens ? { max_tokens: request.maxOutputTokens } : {}),
        },
        options?.signal,
      );

      if (!result.ok) {
        const error = isRecord(result.json) && isRecord(result.json.error) ? result.json.error : {};
        throw new LlmError(
          errorKindForStatus(result.status),
          typeof error.message === 'string' ? error.message : `HTTP ${result.status}`,
          result.status,
        );
      }
      return fromOpenAiResponse(result.json);
    },
  };
}
