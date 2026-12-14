import { AuditService } from '../../audit/audit.service';
import { LlmGateway } from '../llm-gateway.service';
import { LlmUsageService } from '../llm-usage.service';
import { LlmConfig, loadLlmConfig } from '../llm.config';
import { AnthropicProvider } from '../providers/anthropic.provider';
import type { FetchFn, LlmProvider, LlmProviderRequest, LlmProviderResponse } from '../providers/llm-provider.interface';

export type EnvMap = Record<string, string | undefined>;

export const CONFIGURED_ENV = {
  LLM_PROVIDER: 'anthropic',
  LLM_API_KEY: 'test-llm-key-not-real',
  LLM_MODEL: 'test-model-1',
};

export function testConfig(overrides: Partial<LlmConfig> = {}, env: Record<string, unknown> = CONFIGURED_ENV): LlmConfig {
  return { ...loadLlmConfig((key) => env[key]), ...overrides };
}

/** A provider that never touches the network. Records every request it receives. */
export class FakeProvider implements LlmProvider {
  readonly name = 'anthropic' as const;
  readonly requests: LlmProviderRequest[] = [];
  reply: (request: LlmProviderRequest) => Promise<LlmProviderResponse> | LlmProviderResponse = () => ({ text: '{}' });

  async complete(request: LlmProviderRequest): Promise<LlmProviderResponse> {
    this.requests.push(request);
    return this.reply(request);
  }

  /** Everything the model would have received, as one string. */
  get sentText(): string {
    return this.requests.map((r) => `${r.system}\n${r.user}`).join('\n');
  }
}

export interface GatewayHarness {
  gateway: LlmGateway;
  audit: { record: jest.Mock };
  usage: { tryReserve: jest.Mock };
}

export function buildGateway(options: {
  config?: LlmConfig;
  provider?: LlmProvider | null;
  env?: EnvMap;
  allow?: boolean;
} = {}): GatewayHarness {
  const config = options.config ?? testConfig();
  const provider = options.provider === undefined ? new FakeProvider() : options.provider;
  const audit = { record: jest.fn().mockResolvedValue({}) };
  const usage = { tryReserve: jest.fn().mockResolvedValue(options.allow ?? true) };
  const gateway = new LlmGateway(
    config,
    provider,
    () => options.env ?? {},
    usage as unknown as LlmUsageService,
    audit as unknown as AuditService,
  );
  return { gateway, audit, usage };
}

/**
 * A real provider class wired to a fake `fetch`. What the fake receives is the
 * exact HTTP body the platform would send to the model vendor.
 */
export function providerWithCapturedBody(reply: string = '{}'): {
  provider: AnthropicProvider;
  bodies: string[];
  headers: Array<Record<string, string>>;
} {
  const bodies: string[] = [];
  const headers: Array<Record<string, string>> = [];
  const fetchFn: FetchFn = async (_url, init) => {
    bodies.push(String(init.body));
    headers.push(init.headers as Record<string, string>);
    return new Response(JSON.stringify({ content: [{ type: 'text', text: reply }], usage: { input_tokens: 1, output_tokens: 1 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { provider: new AnthropicProvider({ apiKey: CONFIGURED_ENV.LLM_API_KEY, baseUrl: 'https://api.anthropic.test' }, fetchFn), bodies, headers };
}
