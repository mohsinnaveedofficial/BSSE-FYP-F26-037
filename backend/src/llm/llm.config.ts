import {
  ANTHROPIC_DEFAULT_BASE_URL,
  DEFAULT_LLM_DAILY_CALL_LIMIT_PER_PROJECT,
  DEFAULT_LLM_MAX_INPUT_CHARS,
  DEFAULT_LLM_MAX_OUTPUT_TOKENS,
  DEFAULT_LLM_TIMEOUT_MS,
  MIN_LLM_MAX_INPUT_CHARS,
  MIN_LLM_MAX_OUTPUT_TOKENS,
  MIN_LLM_TIMEOUT_MS,
  OPENAI_DEFAULT_BASE_URL,
} from './llm.constants';

export type LlmProviderName = 'anthropic' | 'openai-compatible';

/**
 * Runtime settings for the LLM gateway. Every value has a documented default and
 * an environment variable (see docs/LLM.md and backend/.env.example).
 */
export interface LlmConfig {
  /** Null when the gateway is switched off or the provider name is not recognised. */
  provider: LlmProviderName | null;
  /** Never logged, never audited, never sent anywhere but the provider's own endpoint. */
  apiKey: string | null;
  model: string | null;
  /** Endpoint root. Anthropic: no /v1 suffix. OpenAI-compatible: include /v1. */
  baseUrl: string;
  timeoutMs: number;
  /** Cap on the characters of one prompt (task, schema, delimiters and data). */
  maxInputChars: number;
  maxOutputTokens: number;
  /** Calls the gateway may make per project per UTC day. 0 blocks every call. */
  dailyCallLimitPerProject: number;
  /** Why the gateway cannot make calls. Empty when it can. */
  problems: string[];
}

type ConfigGetter = (key: string) => unknown;

function str(get: ConfigGetter, key: string): string {
  const raw = get(key);
  return typeof raw === 'string' ? raw.trim() : '';
}

/** A number at or above `min`, or the fallback when the value is missing or invalid. */
function num(get: ConfigGetter, key: string, fallback: number, min: number): number {
  const raw = get(key);
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= min ? Math.floor(parsed) : fallback;
}

function parseProvider(raw: string): { provider: LlmProviderName | null; problem: string | null } {
  const name = raw.toLowerCase().replace(/_/g, '-');
  if (name === '' || name === 'none' || name === 'off' || name === 'disabled') {
    return { provider: null, problem: 'LLM_PROVIDER is not set.' };
  }
  if (name === 'anthropic') return { provider: 'anthropic', problem: null };
  if (name === 'openai-compatible' || name === 'openai') {
    return { provider: 'openai-compatible', problem: null };
  }
  return {
    provider: null,
    problem: `LLM_PROVIDER "${raw}" is not supported. Use "anthropic" or "openai-compatible".`,
  };
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function loadLlmConfig(get: ConfigGetter): LlmConfig {
  const { provider, problem } = parseProvider(str(get, 'LLM_PROVIDER'));
  const apiKey = str(get, 'LLM_API_KEY') || null;
  const model = str(get, 'LLM_MODEL') || null;
  const explicitBaseUrl = str(get, 'LLM_BASE_URL');
  const defaultBaseUrl =
    provider === 'anthropic' ? ANTHROPIC_DEFAULT_BASE_URL : OPENAI_DEFAULT_BASE_URL;
  const baseUrl = (explicitBaseUrl || defaultBaseUrl).replace(/\/+$/, '');

  const problems: string[] = [];
  if (problem) problems.push(problem);
  if (provider) {
    if (!model) problems.push('LLM_MODEL is not set.');
    if (explicitBaseUrl && !isHttpUrl(explicitBaseUrl)) {
      problems.push('LLM_BASE_URL must be an http or https URL.');
    }
    if (provider === 'anthropic' && !apiKey) {
      problems.push('LLM_API_KEY is required for the anthropic provider.');
    }
    // A self-hosted endpoint such as Ollama needs no key. The hosted OpenAI default does.
    if (provider === 'openai-compatible' && !explicitBaseUrl && !apiKey) {
      problems.push('LLM_API_KEY is required unless LLM_BASE_URL points at a self-hosted endpoint.');
    }
  }

  return {
    provider,
    apiKey,
    model,
    baseUrl,
    timeoutMs: num(get, 'LLM_TIMEOUT_MS', DEFAULT_LLM_TIMEOUT_MS, MIN_LLM_TIMEOUT_MS),
    maxInputChars: num(get, 'LLM_MAX_INPUT_CHARS', DEFAULT_LLM_MAX_INPUT_CHARS, MIN_LLM_MAX_INPUT_CHARS),
    maxOutputTokens: num(
      get,
      'LLM_MAX_OUTPUT_TOKENS',
      DEFAULT_LLM_MAX_OUTPUT_TOKENS,
      MIN_LLM_MAX_OUTPUT_TOKENS,
    ),
    dailyCallLimitPerProject: num(
      get,
      'LLM_DAILY_CALL_LIMIT_PER_PROJECT',
      DEFAULT_LLM_DAILY_CALL_LIMIT_PER_PROJECT,
      0,
    ),
    problems,
  };
}

export function isLlmConfigured(config: LlmConfig): boolean {
  return config.provider !== null && config.problems.length === 0;
}
