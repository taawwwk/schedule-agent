import type { LlmSettings } from '../../core/llm/settings';
import { LlmError, type FetchLike, type LlmClient } from '../../core/llm/types';
import { createAnthropicClient } from './anthropic-adapter';
import { createOpenAiCompatibleClient } from './openai-compatible-adapter';

/**
 * 설정에 맞는 LLM 클라이언트를 만든다. 제공사나 호출 경로를 더할 때는 여기에만 갈래를 추가한다.
 *
 * 호출 경로가 relay(중계 서버 경유)인 경우는 아직 구현하지 않았다. 배포 때 중계 서버를 두게 되면
 * 그 서버를 호출하는 클라이언트를 만들어 이 자리에 넣으면 되고, 나머지 코드는 바뀌지 않는다.
 */
export function createLlmClient(
  settings: LlmSettings,
  deps: { apiKey: string; fetch: FetchLike },
): LlmClient {
  if (settings.route === 'relay') {
    return {
      async complete() {
        throw new LlmError('unsupported', 'relay route is not implemented yet');
      },
    };
  }

  const config = {
    endpoint: settings.endpoint,
    model: settings.model,
    apiKey: deps.apiKey,
    fetch: deps.fetch,
  };
  switch (settings.provider) {
    case 'anthropic':
      return createAnthropicClient(config);
    case 'openai-compatible':
      return createOpenAiCompatibleClient(config);
  }
}
