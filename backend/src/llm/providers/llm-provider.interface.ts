import type { LlmProviderName } from '../llm.config';

export interface LlmUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface LlmProviderRequest {
  model: string;
  /** Trusted instructions. */
  system: string;
  /** The task and the delimited data blocks. */
  user: string;
  maxOutputTokens: number;
  /** Aborts the HTTP request when the gateway's timeout fires. */
  signal: AbortSignal;
}

export interface LlmProviderResponse {
  /** The model's text reply. Tool calls are never requested and never returned. */
  text: string;
  usage?: LlmUsage;
}

export type LlmProviderErrorKind = 'TIMEOUT' | 'NETWORK' | 'HTTP' | 'BAD_RESPONSE';

/** Carries no request or response content, so it is safe to log. */
export class LlmProviderError extends Error {
  constructor(
    readonly kind: LlmProviderErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmProviderError';
  }
}

/**
 * One chat-completion style endpoint. Implementations must not send tools or
 * functions, and must not put the request or response body in an error message.
 */
export interface LlmProvider {
  readonly name: LlmProviderName;
  complete(request: LlmProviderRequest): Promise<LlmProviderResponse>;
}

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}
