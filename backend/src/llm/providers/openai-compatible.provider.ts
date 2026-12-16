import type { LlmConfig } from '../llm.config';
import {
  FetchFn,
  LlmProvider,
  LlmProviderError,
  LlmProviderRequest,
  LlmProviderResponse,
  isAbortError,
} from './llm-provider.interface';

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Any server that speaks the OpenAI chat-completions protocol: OpenAI, Ollama
 * (`http://host:11434/v1`), vLLM, LM Studio, and others. The request has no
 * `tools`, `functions` or `tool_choice`, so the model cannot call anything.
 * The API key is optional, because self-hosted servers usually have none.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name = 'openai-compatible' as const;

  constructor(
    private readonly config: Pick<LlmConfig, 'apiKey' | 'baseUrl'>,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) { }

  async complete(request: LlmProviderRequest): Promise<LlmProviderResponse> {
    const body = {
      model: request.model,
      max_tokens: request.maxOutputTokens,
      temperature: 0,
      stream: false,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user },
      ],
    };
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.config.apiKey) {
      headers.authorization = `Bearer ${this.config.apiKey}`;
    }
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: request.signal,
        headers,
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new LlmProviderError('TIMEOUT', 'LLM request timed out');
      }
      throw new LlmProviderError('NETWORK', 'LLM request failed');
    }
    if (!response.ok) {
      throw new LlmProviderError('HTTP', `LLM endpoint returned HTTP ${response.status}`, response.status);
    }
    let payload: ChatCompletionResponse;
    try {
      payload = (await response.json()) as ChatCompletionResponse;
    } catch {
      throw new LlmProviderError('BAD_RESPONSE', 'LLM endpoint returned a body that is not JSON');
    }
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content === '') {
      throw new LlmProviderError('BAD_RESPONSE', 'LLM endpoint returned no text content');
    }
    return {
      text: content,
      usage: {
        inputTokens: payload.usage?.prompt_tokens,
        outputTokens: payload.usage?.completion_tokens,
      },
    };
  }
}
