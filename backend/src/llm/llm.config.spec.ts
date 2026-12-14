import { isLlmConfigured, loadLlmConfig } from './llm.config';

const load = (env: Record<string, unknown>) => loadLlmConfig((key) => env[key]);

describe('loadLlmConfig', () => {
  it('is off, with defaults, when nothing is set', () => {
    const config = load({});
    expect(config.provider).toBeNull();
    expect(isLlmConfigured(config)).toBe(false);
    expect(config).toMatchObject({
      timeoutMs: 20000,
      maxInputChars: 12000,
      maxOutputTokens: 800,
      dailyCallLimitPerProject: 50,
    });
  });

  it('configures Anthropic with its default endpoint', () => {
    const config = load({ LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'k', LLM_MODEL: 'claude-x' });
    expect(isLlmConfigured(config)).toBe(true);
    expect(config).toMatchObject({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-x' });
  });

  it('configures an OpenAI-compatible server with no key when LLM_BASE_URL is set (Ollama)', () => {
    const config = load({
      LLM_PROVIDER: 'openai-compatible',
      LLM_MODEL: 'llama3.1',
      LLM_BASE_URL: 'http://localhost:11434/v1/',
    });
    expect(isLlmConfigured(config)).toBe(true);
    expect(config.baseUrl).toBe('http://localhost:11434/v1');
    expect(config.apiKey).toBeNull();
  });

  it('accepts "openai" and underscores as aliases', () => {
    expect(load({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'k', LLM_MODEL: 'm' }).provider).toBe('openai-compatible');
    expect(load({ LLM_PROVIDER: 'openai_compatible', LLM_API_KEY: 'k', LLM_MODEL: 'm' }).provider).toBe('openai-compatible');
  });

  it.each([
    [{ LLM_PROVIDER: 'anthropic', LLM_MODEL: 'm' }, /LLM_API_KEY is required for the anthropic/],
    [{ LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'k' }, /LLM_MODEL is not set/],
    [{ LLM_PROVIDER: 'openai-compatible', LLM_MODEL: 'm' }, /LLM_API_KEY is required unless/],
    [{ LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'k', LLM_MODEL: 'm', LLM_BASE_URL: 'ftp://x' }, /must be an http or https URL/],
    [{ LLM_PROVIDER: 'gemini', LLM_API_KEY: 'k', LLM_MODEL: 'm' }, /not supported/],
  ])('reports a problem and stays off: %j', (env, problem) => {
    const config = load(env);
    expect(isLlmConfigured(config)).toBe(false);
    expect(config.problems.join(' ')).toMatch(problem);
  });

  it('reads numbers, and ignores values that are invalid or below the safe minimum', () => {
    const ok = load({ LLM_TIMEOUT_MS: '5000', LLM_MAX_INPUT_CHARS: '8000', LLM_DAILY_CALL_LIMIT_PER_PROJECT: '3' });
    expect(ok).toMatchObject({ timeoutMs: 5000, maxInputChars: 8000, dailyCallLimitPerProject: 3 });
    const bad = load({ LLM_TIMEOUT_MS: '5', LLM_MAX_INPUT_CHARS: 'lots', LLM_DAILY_CALL_LIMIT_PER_PROJECT: '-1' });
    expect(bad).toMatchObject({ timeoutMs: 20000, maxInputChars: 12000, dailyCallLimitPerProject: 50 });
  });

  it('allows a daily limit of 0, which blocks every call', () => {
    expect(load({ LLM_DAILY_CALL_LIMIT_PER_PROJECT: '0' }).dailyCallLimitPerProject).toBe(0);
  });
});
