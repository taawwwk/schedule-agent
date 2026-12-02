import { LlmError, type FetchLike, type LlmErrorKind } from '../../core/llm/types';

/** HTTP 상태 코드를 공통 오류 종류로 바꾼다. */
export function errorKindForStatus(status: number): LlmErrorKind {
  if (status === 401 || status === 402 || status === 403) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  return 'invalid_request';
}

/**
 * JSON을 POST로 보내고 응답 본문을 JSON으로 읽는다.
 * 연결 실패와 해석할 수 없는 응답은 LlmError로 바꾼다. HTTP 오류 상태는 호출한 쪽이 판단한다.
 */
export async function postJson(
  fetchFn: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
): Promise<{ status: number; ok: boolean; json: unknown }> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    // 사용자가 취소한 요청은 오류로 바꾸지 않고 그대로 알린다.
    if (signal?.aborted) throw error;
    throw new LlmError('network', error instanceof Error ? error.message : String(error));
  }

  const text = await response.text();
  try {
    return { status: response.status, ok: response.ok, json: text ? JSON.parse(text) : null };
  } catch {
    if (!response.ok) {
      throw new LlmError(errorKindForStatus(response.status), text.slice(0, 300), response.status);
    }
    throw new LlmError('bad_response', `response is not JSON: ${text.slice(0, 200)}`, response.status);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
