import { AnthropicProvider } from './anthropic.provider';
import { LlmProviderError, LlmProviderRequest } from './llm-provider.interface';
import { OpenAiCompatibleProvider } from './openai-compatible.provider';

function request(overrides: Partial<LlmProviderRequest> = {}): LlmProviderRequest {
  return {
    model: 'test-model',
    system: 'SYSTEM TEXT',
    user: 'USER TEXT',
    maxOutputTokens: 300,
    signal: new AbortController().signal,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('AnthropicProvider', () => {
  const config = { apiKey: 'test-key', baseUrl: 'https://api.anthropic.test' };

  it('posts to /v1/messages with the key, the version header and no tools', async () => {
    const fetchFn = jest.fn().mockResolvedValue(
      jsonResponse({ content: [{ type: 'text', text: '{"ok":true}' }], usage: { input_tokens: 11, output_tokens: 5 } }),
    );
    const provider = new AnthropicProvider(config, fetchFn);
    const reply = await provider.complete(request());

    expect(reply).toEqual({ text: '{"ok":true}', usage: { inputTokens: 11, outputTokens: 5 } });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.anthropic.test/v1/messages');
    expect(init.method).toBe('POST');
    expect(init.headers['x-api-key']).toBe('test-key');
    expect(init.headers['anthropic-version']).toBeDefined();
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      model: 'test-model',
      max_tokens: 300,
      temperature: 0,
      system: 'SYSTEM TEXT',
      messages: [{ role: 'user', content: 'USER TEXT' }],
    });
    expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['tools']));
    expect(init.body).not.toMatch(/tool/i);
  });

  it('reads only text blocks, and joins them', async () => {
    const fetchFn = jest.fn().mockResolvedValue(
      jsonResponse({ content: [{ type: 'tool_use', name: 'x' }, { type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }),
    );
    expect((await new AnthropicProvider(config, fetchFn).complete(request())).text).toBe('ab');
  });

  it.each([
    ['an HTTP error', () => jsonResponse({ error: { message: 'secret detail in body' } }, 500), 'HTTP'],
    ['a body that is not JSON', () => new Response('<html>', { status: 200 }), 'BAD_RESPONSE'],
    ['a reply with no text', () => jsonResponse({ content: [] }), 'BAD_RESPONSE'],
  ])('throws a typed error for %s, without the response body in the message', async (_label, make, kind) => {
    const fetchFn = jest.fn().mockResolvedValue(make());
    const error = await new AnthropicProvider(config, fetchFn).complete(request()).catch((e) => e);
    expect(error).toBeInstanceOf(LlmProviderError);
    expect(error.kind).toBe(kind);
    expect(error.message).not.toContain('secret detail');
  });

  it('maps an abort to TIMEOUT and any other failure to NETWORK, hiding the cause', async () => {
    const abort = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    await expect(new AnthropicProvider(config, jest.fn().mockRejectedValue(abort)).complete(request())).rejects.toMatchObject({ kind: 'TIMEOUT' });
    const net = new Error('connect ECONNREFUSED with test-key in it');
    const error = await new AnthropicProvider(config, jest.fn().mockRejectedValue(net)).complete(request()).catch((e) => e);
    expect(error.kind).toBe('NETWORK');
    expect(error.message).not.toContain('test-key');
  });
});

describe('OpenAiCompatibleProvider', () => {
  it('posts to {baseUrl}/chat/completions with a bearer key and no tools', async () => {
    const fetchFn = jest.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{"ok":1}' } }], usage: { prompt_tokens: 20, completion_tokens: 7 } }),
    );
    const provider = new OpenAiCompatibleProvider({ apiKey: 'sk-test', baseUrl: 'https://llm.test/v1' }, fetchFn);
    const reply = await provider.complete(request());

    expect(reply).toEqual({ text: '{"ok":1}', usage: { inputTokens: 20, outputTokens: 7 } });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://llm.test/v1/chat/completions');
    expect(init.headers.authorization).toBe('Bearer sk-test');
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      model: 'test-model',
      max_tokens: 300,
      temperature: 0,
      stream: false,
      messages: [
        { role: 'system', content: 'SYSTEM TEXT' },
        { role: 'user', content: 'USER TEXT' },
      ],
    });
    expect(init.body).not.toMatch(/tool|function/i);
  });

  it('works against a self-hosted server with no key, such as Ollama', async () => {
    const fetchFn = jest.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'x' } }] }));
    const provider = new OpenAiCompatibleProvider({ apiKey: null, baseUrl: 'http://localhost:11434/v1' }, fetchFn);
    await provider.complete(request());
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect(init.headers.authorization).toBeUndefined();
  });

  it.each([
    ['an HTTP error', () => jsonResponse({ error: 'bad key sk-leak' }, 401), 'HTTP'],
    ['no choices', () => jsonResponse({ choices: [] }), 'BAD_RESPONSE'],
    ['array content', () => jsonResponse({ choices: [{ message: { content: [{ type: 'text' }] } }] }), 'BAD_RESPONSE'],
    ['empty content', () => jsonResponse({ choices: [{ message: { content: '' } }] }), 'BAD_RESPONSE'],
  ])('throws a typed error for %s', async (_label, make, kind) => {
    const provider = new OpenAiCompatibleProvider({ apiKey: 'k', baseUrl: 'https://llm.test/v1' }, jest.fn().mockResolvedValue(make()));
    const error = await provider.complete(request()).catch((e) => e);
    expect(error).toBeInstanceOf(LlmProviderError);
    expect(error.kind).toBe(kind);
    expect(error.message).not.toContain('sk-leak');
  });

  it('carries the HTTP status on the error', async () => {
    const provider = new OpenAiCompatibleProvider({ apiKey: 'k', baseUrl: 'https://llm.test/v1' }, jest.fn().mockResolvedValue(jsonResponse({}, 429)));
    await expect(provider.complete(request())).rejects.toMatchObject({ kind: 'HTTP', status: 429 });
  });
});
