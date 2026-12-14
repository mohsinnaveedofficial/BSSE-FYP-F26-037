/** Injection token for the resolved LlmConfig. */
export const LLM_CONFIG = Symbol('LLM_CONFIG');
/** Injection token for the LlmProvider in use, or null when the gateway is unconfigured. */
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
/** Injection token for a function that returns the process environment. Replaced in tests. */
export const LLM_ENV_SOURCE = Symbol('LLM_ENV_SOURCE');

/** Audit action written once per gateway call that was attempted. */
export const LLM_AUDIT_ACTION = 'llm.call';

export const DEFAULT_LLM_TIMEOUT_MS = 20_000;
export const DEFAULT_LLM_MAX_INPUT_CHARS = 12_000;
export const DEFAULT_LLM_MAX_OUTPUT_TOKENS = 800;
export const DEFAULT_LLM_DAILY_CALL_LIMIT_PER_PROJECT = 50;

/** Lower bounds, so a typo such as LLM_MAX_INPUT_CHARS=5 cannot silently starve the prompt. */
export const MIN_LLM_TIMEOUT_MS = 1_000;
export const MIN_LLM_MAX_INPUT_CHARS = 4_000;
export const MIN_LLM_MAX_OUTPUT_TOKENS = 100;

export const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com';
export const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const ANTHROPIC_API_VERSION = '2023-06-01';
