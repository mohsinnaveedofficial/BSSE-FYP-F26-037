import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { LlmUsage } from './entities/llm-usage.entity';
import { LlmGateway } from './llm-gateway.service';
import { LlmUsageService } from './llm-usage.service';
import { isLlmConfigured, loadLlmConfig, LlmConfig } from './llm.config';
import { LLM_CONFIG, LLM_ENV_SOURCE, LLM_PROVIDER } from './llm.constants';
import { AnthropicProvider } from './providers/anthropic.provider';
import type { LlmProvider } from './providers/llm-provider.interface';
import { OpenAiCompatibleProvider } from './providers/openai-compatible.provider';

/** Picks the provider the configuration names. Returns null when the gateway cannot make calls. */
export function createLlmProvider(config: LlmConfig): LlmProvider | null {
  if (!isLlmConfigured(config)) return null;
  return config.provider === 'anthropic'
    ? new AnthropicProvider(config)
    : new OpenAiCompatibleProvider(config);
}

/**
 * The only module that knows how to reach a model. Other modules import
 * LlmModule and inject LlmGateway, and nothing else from this folder.
 */
@Module({
  imports: [AuditModule, TypeOrmModule.forFeature([LlmUsage])],
  providers: [
    {
      provide: LLM_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => loadLlmConfig((key) => config.get(key)),
    },
    {
      provide: LLM_PROVIDER,
      inject: [LLM_CONFIG],
      useFactory: (config: LlmConfig) => createLlmProvider(config),
    },
    { provide: LLM_ENV_SOURCE, useValue: () => process.env },
    LlmUsageService,
    LlmGateway,
  ],
  exports: [LlmGateway],
})
export class LlmModule { }
