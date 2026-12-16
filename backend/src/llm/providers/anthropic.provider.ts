import { ANTHROPIC_API_VERSION } from '../llm.constants';
import type { LlmConfig } from '../llm.config';
import {
  FetchFn,
  LlmProvider,
  LlmProviderError,
  LlmProviderRequest,
  LlmProviderResponse,
  isAbortError,
} from './llm-provider.interface';

interface AnthropicMessageResponse {
  content?: Array<{ type?: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

/**
 * Anthropic Messages API. The request has no `tools` field, so the model cannot
 * call anything. Only `text` content blocks are read from the reply.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic' as const;

  constructor(
    private readonly config: Pick<LlmConfig, 'apiKey' | 'baseUrl'>,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) { }

  async complete(request: LlmProviderRequest): Promise<LlmProviderResponse> {
    const body = {
      model: request.model,
      max_tokens: request.maxOutputTokens,
      temperature: 0,
      system: request.system,
      messages: [{ role: 'user', content: request.user }],
    };
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.baseUrl}/v1/messages`, {
        method: 'POST',
        signal: request.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.config.apiKey ?? '',
          'anthropic-version': ANTHROPIC_API_VERSION,
        },
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new LlmProviderError('TIMEOUT', 'Anthropic request timed out');
      }
      throw new LlmProviderError('NETWORK', 'Anthropic request failed');
    }
    if (!response.ok) {
      throw new LlmProviderError('HTTP', `Anthropic returned HTTP ${response.status}`, response.status);
    }
    let payload: AnthropicMessageResponse;
    try {
      payload = (await response.json()) as AnthropicMessageResponse;
    } catch {
      throw new LlmProviderError('BAD_RESPONSE', 'Anthropic returned a body that is not JSON');
    }
    const text = (payload.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('');
    if (!text) {
      throw new LlmProviderError('BAD_RESPONSE', 'Anthropic returned no text content');
    }
    return {
      text,
      usage: {
        inputTokens: payload.usage?.input_tokens,
        outputTokens: payload.usage?.output_tokens,
      },
    };
  }
}
