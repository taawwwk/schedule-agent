/**
 * LLM과 주고받는 내용의 앱 내부 공통 형식.
 * 앱의 나머지 코드는 이 형식만 쓰고, 제공사별 요청·응답 형식으로의 변환은
 * src/providers/llm/의 어댑터가 맡는다. 특정 제공사의 SDK나 형식에 묶이지 않기 위해서다.
 */

export interface LlmUserMessage {
  role: 'user';
  content: string;
}

export interface LlmToolCall {
  /** 제공사가 붙인 호출 ID. 결과를 돌려줄 때 짝을 맞추는 데 쓴다. */
  id: string;
  name: string;
  /** 도구에 넘길 인자(JSON 값). 스키마 검증은 호출하는 쪽이 한다. */
  input: unknown;
  /** 모델이 낸 인자가 올바른 JSON이 아니어서 읽지 못한 경우의 설명. 이때 input은 undefined다. */
  inputError?: string;
}

export interface LlmAssistantMessage {
  role: 'assistant';
  /** 사용자에게 보여줄 글. 도구만 호출했으면 빈 문자열일 수 있다. */
  content: string;
  toolCalls: LlmToolCall[];
  /**
   * 어댑터가 응답 원문에서 보관해 둔 값. 같은 대화를 이어서 요청할 때 어댑터가 그대로 되돌려 보낸다
   * (모델의 추론 블록처럼 공통 형식으로 옮길 수 없는 내용). 다른 코드는 들여다보지 않는다.
   * 한 번의 응답 생성(도구 호출을 주고받는 동안)에만 쓰고, DB에는 저장하지 않는다.
   */
  providerState?: unknown;
}

export interface LlmToolResult {
  toolCallId: string;
  content: string;
  /** 도구 실행이 실패했거나 인자가 잘못되었다. 모델이 보고 고쳐서 다시 시도할 수 있다. */
  isError?: boolean;
}

/** 바로 앞 assistant 메시지의 도구 호출들에 대한 결과. 호출 하나에 결과 하나씩 모두 담는다. */
export interface LlmToolResultsMessage {
  role: 'tool';
  results: LlmToolResult[];
}

export type LlmMessage = LlmUserMessage | LlmAssistantMessage | LlmToolResultsMessage;

export interface LlmToolDefinition {
  name: string;
  /** 모델이 언제 어떻게 쓸지 판단하는 근거가 된다. */
  description: string;
  /** 인자의 JSON Schema. 최상위는 object여야 한다. */
  inputSchema: Record<string, unknown>;
  /**
   * 제공사가 지원하면 모델이 스키마에 맞는 인자만 내도록 강제한다.
   * 스키마의 모든 object에 additionalProperties: false와 required가 있어야 한다.
   */
  strict?: boolean;
}

/** 모델이 응답에 들이는 수고의 정도. 지원하지 않는 제공사에서는 무시된다. */
export type LlmEffort = 'low' | 'medium' | 'high';

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  /** 응답의 최대 길이(토큰). 생략하면 어댑터의 기본값. */
  maxOutputTokens?: number;
  effort?: LlmEffort;
}

/**
 * 응답이 끝난 이유.
 * - end: 할 말을 마쳤다. tool_use: 도구 결과를 기다린다.
 * - max_tokens: 길이 제한에 걸려 잘렸다. 도구 호출이 함께 있어도 인자가 잘렸을 수 있으니 실행하지 않는다.
 * - refusal: 제공사의 안전장치나 모델이 요청을 거절했다. content가 비었거나 일부만 있을 수 있다.
 */
export type LlmStopReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface LlmResponse {
  message: LlmAssistantMessage;
  stopReason: LlmStopReason;
  usage: { inputTokens: number; outputTokens: number };
  /** 실제로 응답한 모델. 요청한 모델과 다를 수 있다. */
  model: string;
}

export interface LlmClient {
  complete(request: LlmRequest, options?: { signal?: AbortSignal }): Promise<LlmResponse>;
}

/**
 * - auth: 키가 없거나 틀렸거나 권한·결제 문제. not_found: 주소나 모델 이름이 틀렸다.
 * - invalid_request: 요청 형식 문제(앱의 버그이거나 그 모델이 지원하지 않는 기능).
 * - rate_limit, server, network: 잠시 뒤 다시 시도할 수 있다.
 * - bad_response: 응답을 해석하지 못했다(다른 종류의 서버를 가리키고 있을 수 있다).
 * - unsupported: 아직 구현하지 않은 연결 방식.
 */
export type LlmErrorKind =
  | 'auth'
  | 'not_found'
  | 'invalid_request'
  | 'rate_limit'
  | 'server'
  | 'network'
  | 'bad_response'
  | 'unsupported';

const RETRYABLE: ReadonlySet<LlmErrorKind> = new Set(['rate_limit', 'server', 'network']);

export class LlmError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
    this.retryable = RETRYABLE.has(kind);
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
