import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuditService, SYSTEM_ACTOR } from '../audit/audit.service';
import { allocateBudget, buildPrompt } from './guard/prompt-builder';
import { scanForInjection } from './guard/injection-detector';
import { guardModelOutput } from './guard/output-guard';
import { defangDelimiters, sanitizeInput, sanitizeOutput, truncateWithMarker } from './guard/sanitize';
import { LlmUsageService } from './llm-usage.service';
import { isLlmConfigured } from './llm.config';
import type { LlmConfig } from './llm.config';
import { LLM_AUDIT_ACTION, LLM_CONFIG, LLM_ENV_SOURCE, LLM_PROVIDER } from './llm.constants';
import type {
  LlmCallMeta,
  LlmCallRequest,
  LlmCallResult,
  LlmFailureOutcome,
} from './llm.types';
import { LlmProviderError } from './providers/llm-provider.interface';
import type { LlmProvider } from './providers/llm-provider.interface';
import { collectEnvSecrets } from './redaction/env-secrets';
import { KnownSecret, Redactor } from './redaction/redactor';
import { validateAgainstSchema } from './validation/json-schema';

/** Upper bound on a reply we are willing to parse. The schema's own limits are far smaller. */
const MAX_REPLY_CHARS = 20_000;
/** A block smaller than this is not worth sending. Below it the call is refused as too large. */
const MIN_BLOCK_BUDGET = 120;
/** Hard ceiling for a per-request prompt budget, whatever the caller asks for. */
const MAX_REQUEST_INPUT_CHARS = 60_000;

interface Prepared {
  system: string;
  user: string;
  redactionCounts: ReturnType<Redactor['getCounts']>;
  injectionSignals: number;
  injectionSpans: string[];
  inputChars: number;
  truncatedBlocks: number;
}

/**
 * The only code in the platform that may send text to a model.
 *
 * Every call: sanitises and redacts all data, wraps it in delimited blocks,
 * sends no tools, validates the reply against a schema, rejects replies that
 * contain links, commands or instructions, and writes an audit entry that
 * holds counts and timings but no content. A failure of any kind is returned as
 * a result, never thrown, so callers can fall back to a rule-based answer.
 */
@Injectable()
export class LlmGateway implements OnModuleInit {
  private readonly logger = new Logger(LlmGateway.name);

  constructor(
    @Inject(LLM_CONFIG) private readonly config: LlmConfig,
    @Inject(LLM_PROVIDER) private readonly provider: LlmProvider | null,
    @Inject(LLM_ENV_SOURCE) private readonly envSource: () => Record<string, string | undefined>,
    private readonly usage: LlmUsageService,
    private readonly audit: AuditService,
  ) { }

  onModuleInit(): void {
    if (this.isConfigured()) {
      this.logger.log(
        `LLM gateway ready: provider ${this.provider?.name}, model ${this.config.model}, daily limit ${this.config.dailyCallLimitPerProject} calls per project`,
      );
    } else if (this.config.provider !== null) {
      this.logger.warn(`LLM gateway is off: ${this.config.problems.join(' ')}`);
    } else {
      this.logger.log('LLM gateway is off (LLM_PROVIDER is not set). Explanations use the rule-based fallback.');
    }
  }

  /**
   * A redactor primed with this platform's own secret values. For text that is
   * stored or shown rather than sent, such as a rule-based fallback that quotes logs.
   */
  createRedactor(extra: KnownSecret[] = []): Redactor {
    return new Redactor([...collectEnvSecrets(this.envSource()), ...extra]);
  }

  isConfigured(): boolean {
    return this.provider !== null && isLlmConfigured(this.config);
  }

  async generate<T>(request: LlmCallRequest): Promise<LlmCallResult<T>> {
    const startedAt = Date.now();
    const meta: LlmCallMeta = {
      provider: this.provider?.name ?? null,
      model: this.config.model,
      promptVersion: request.promptVersion,
      latencyMs: 0,
      redactionCounts: {},
      injectionSignals: 0,
    };
    const finish = (outcome: LlmFailureOutcome, detail: string, audit = true) =>
      this.fail<T>(request, meta, startedAt, outcome, detail, audit);

    if (!this.provider || !isLlmConfigured(this.config)) {
      // No call is made, so there is nothing to audit.
      return finish('unconfigured', this.config.problems.join(' ') || 'LLM is not configured.', false);
    }

    let prepared: Prepared;
    try {
      prepared = this.prepare(request);
    } catch (error) {
      this.logger.warn(`Could not prepare an LLM request for ${request.purpose}: ${errorName(error)}`);
      return finish('internal_error', 'The request could not be prepared.');
    }
    meta.redactionCounts = prepared.redactionCounts;
    meta.injectionSignals = prepared.injectionSignals;
    if (prepared.inputChars < 0) {
      return finish('input_too_large', 'The data does not fit in LLM_MAX_INPUT_CHARS.');
    }

    try {
      const allowed = await this.usage.tryReserve(request.projectId, this.config.dailyCallLimitPerProject);
      if (!allowed) {
        return finish('limit_reached', 'The daily LLM call limit for this project is used up.');
      }
    } catch (error) {
      // Fail closed: if the budget cannot be checked, no call is made.
      this.logger.warn(`LLM usage check failed: ${errorName(error)}`);
      return finish('internal_error', 'The daily call limit could not be checked.');
    }

    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new LlmProviderError('TIMEOUT', 'LLM request timed out'));
      }, this.config.timeoutMs);
    });
    let replyText: string;
    try {
      const reply = await Promise.race([
        this.provider.complete({
          model: this.config.model as string,
          system: prepared.system,
          user: prepared.user,
          maxOutputTokens: request.maxOutputTokens ?? this.config.maxOutputTokens,
          signal: controller.signal,
        }),
        timedOut,
      ]);
      meta.usage = reply.usage;
      replyText = reply.text;
    } catch (error) {
      if (error instanceof LlmProviderError && error.kind === 'TIMEOUT') {
        return finish('timeout', `The model did not answer within ${this.config.timeoutMs} ms.`);
      }
      const detail = error instanceof LlmProviderError ? error.message : 'The LLM request failed.';
      return finish('provider_error', detail);
    } finally {
      clearTimeout(timer);
      // Releases the socket if the race ended on the timer.
      if (!controller.signal.aborted) controller.abort();
    }

    const checked = this.checkReply<T>(replyText, request, prepared);
    if (!checked.ok) {
      return finish(checked.outcome, checked.detail);
    }

    meta.latencyMs = Date.now() - startedAt;
    await this.recordAudit(request, meta, 'ok', prepared, null);
    return { ok: true, data: checked.data, ...meta };
  }

  /**
   * Sanitise, redact, defang and cap every block, then lay out the prompt.
   * Redaction runs on the whole text before the cap, so a cut can never leave a
   * half-secret that no pattern would match.
   */
  private prepare(request: LlmCallRequest): Prepared {
    const redactor = this.createRedactor(request.knownSecrets);
    const cleaned = request.blocks.map((block) => ({
      name: block.name,
      text: defangDelimiters(redactor.redact(sanitizeInput(block.content))),
    }));
    const instructions = redactor.redact(sanitizeInput(request.instructions));
    const nonce = randomBytes(8).toString('hex');

    // Measure the fixed part, then split what is left across the blocks.
    const empty = buildPrompt({
      instructions,
      schema: request.schema,
      blocks: cleaned.map((b) => ({ name: b.name, text: '' })),
      nonce,
    });
    const overhead = empty.system.length + empty.user.length;
    const ceiling = Math.min(request.maxInputChars ?? this.config.maxInputChars, MAX_REQUEST_INPUT_CHARS);
    const budget = ceiling - overhead;
    const base = {
      redactionCounts: redactor.getCounts(),
      injectionSignals: 0,
      injectionSpans: [] as string[],
      truncatedBlocks: 0,
    };
    if (cleaned.length > 0 && budget < MIN_BLOCK_BUDGET * cleaned.length) {
      return { system: '', user: '', inputChars: -1, ...base };
    }

    const alloc = allocateBudget(cleaned.map((b) => b.text.length), budget);
    let truncatedBlocks = 0;
    const capped = cleaned.map((block, i) => {
      const result = truncateWithMarker(block.text, alloc[i]);
      if (result.truncated) truncatedBlocks += 1;
      return { name: block.name, text: result.text };
    });

    const scan = scanForInjection(capped.map((b) => b.text).join('\n'));
    const built = buildPrompt({ instructions, schema: request.schema, blocks: capped, nonce });
    return {
      system: built.system,
      user: built.user,
      redactionCounts: redactor.getCounts(),
      injectionSignals: scan.signals,
      injectionSpans: scan.spans,
      inputChars: built.system.length + built.user.length,
      truncatedBlocks,
    };
  }

  private checkReply<T>(
    text: string,
    request: LlmCallRequest,
    prepared: Prepared,
  ): { ok: true; data: T } | { ok: false; outcome: LlmFailureOutcome; detail: string } {
    if (text.length > MAX_REPLY_CHARS) {
      return { ok: false, outcome: 'invalid_output', detail: 'The reply is too long.' };
    }
    const parsed = parseJsonObject(sanitizeOutput(text));
    if (parsed === undefined) {
      return { ok: false, outcome: 'invalid_output', detail: 'The reply is not a single JSON object.' };
    }
    const value = sanitizeStrings(parsed);

    const errors = validateAgainstSchema(value, request.schema);
    if (errors.length > 0) {
      return { ok: false, outcome: 'invalid_output', detail: `The reply does not match the schema: ${errors.join('; ')}` };
    }
    const allowedFields = new Set(request.blocks.map((b) => b.name));
    const extra = request.validate?.(value, { allowedFields }) ?? [];
    if (extra.length > 0) {
      return { ok: false, outcome: 'invalid_output', detail: `The reply failed validation: ${extra.slice(0, 5).join('; ')}` };
    }
    const finding = guardModelOutput(value, prepared.injectionSpans, request.codeFields ?? []);
    if (finding) {
      return { ok: false, outcome: 'rejected_output', detail: `The reply was rejected (${finding}).` };
    }
    return { ok: true, data: value as T };
  }

  private async fail<T>(
    request: LlmCallRequest,
    meta: LlmCallMeta,
    startedAt: number,
    outcome: LlmFailureOutcome,
    detail: string,
    audit: boolean,
  ): Promise<LlmCallResult<T>> {
    meta.latencyMs = Date.now() - startedAt;
    if (audit) {
      await this.recordAudit(request, meta, outcome, null, detail);
    }
    return { ok: false, outcome, detail, ...meta };
  }

  /** Counts, names and timings only. Never the prompt, the reply, or a matched value. */
  private async recordAudit(
    request: LlmCallRequest,
    meta: LlmCallMeta,
    outcome: string,
    prepared: Prepared | null,
    detail: string | null,
  ): Promise<void> {
    try {
      await this.audit.record({
        projectId: request.projectId,
        actor: SYSTEM_ACTOR,
        action: LLM_AUDIT_ACTION,
        entityType: request.entity.type,
        entityId: request.entity.id,
        after: {
          purpose: request.purpose,
          provider: meta.provider,
          model: meta.model,
          promptVersion: request.promptVersion,
          outcome,
          latencyMs: meta.latencyMs,
          redaction: meta.redactionCounts,
          injectionSignals: meta.injectionSignals,
          inputChars: prepared?.inputChars ?? null,
          truncatedBlocks: prepared?.truncatedBlocks ?? null,
          usage: meta.usage ?? null,
          note: detail,
        },
      });
    } catch (error) {
      this.logger.warn(`Could not write the LLM audit entry: ${errorName(error)}`);
    }
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}

/**
 * Accepts one JSON object, optionally inside a single code fence. Anything else,
 * such as prose around the object, is refused.
 */
export function parseJsonObject(text: string): unknown | undefined {
  let body = text.trim();
  const fenced = /^```(?:json)?[ \t]*\n([\s\S]*?)\n?```$/i.exec(body);
  if (fenced) body = fenced[1].trim();
  if (!body.startsWith('{') || !body.endsWith('}')) return undefined;
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeStrings(value: unknown): unknown {
  if (typeof value === 'string') return sanitizeOutput(value).trim();
  if (Array.isArray(value)) return value.map(sanitizeStrings);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      // defineProperty keeps a "__proto__" key as an own key, so the closed-object check still sees it.
      Object.defineProperty(out, key, {
        value: sanitizeStrings(item),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}
