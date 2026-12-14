import type { RedactionCounts, KnownSecret } from './redaction/redactor';
import type { LlmUsage } from './providers/llm-provider.interface';
import type { JsonSchema } from './validation/json-schema';

/** One piece of untrusted data. The name is also the field a reply may cite as evidence. */
export interface LlmDataBlock {
  /** Chosen by the caller, never by data. Letters, digits and `_ . [ ] -` only. */
  name: string;
  /** Raw text from logs, commit messages, diffs or files. Redacted and sanitised before sending. */
  content: string;
}

export interface LlmCallRequest {
  /** Short stable name of the use case, for example "incident_explanation". Goes to the audit log. */
  purpose: string;
  /** Bump when the instructions or schema change. Goes to the audit log and the stored result. */
  promptVersion: string;
  /** Required: the daily call limit is per project. */
  projectId: string;
  /** What the call is about, for the audit log. */
  entity: { type: string; id: string };
  /** Trusted task text written by us. Must never contain data copied from logs, commits or files. */
  instructions: string;
  /** The reply must match this schema. */
  schema: JsonSchema;
  blocks: LlmDataBlock[];
  /** Exact values to hide, for example the monitored app's environment variable values where known. */
  knownSecrets?: KnownSecret[];
  /**
   * Top-level reply fields that hold code (for example a unified diff). The prose
   * checks for links, shell commands and instructions skip them, because code
   * contains those shapes legitimately. The caller must validate these fields
   * itself. The echoed-injection check still runs on them.
   */
  codeFields?: string[];
  /** Per-call prompt budget. Defaults to LLM_MAX_INPUT_CHARS. Capped at 60000. */
  maxInputChars?: number;
  /** Per-call reply cap in tokens. Defaults to LLM_MAX_OUTPUT_TOKENS. */
  maxOutputTokens?: number;
  /**
   * Checks the parsed reply beyond the schema. Returns problems, or an empty list.
   * `allowedFields` are the block names, which `evidence_points[].field` must come from.
   */
  validate?: (value: unknown, context: { allowedFields: ReadonlySet<string> }) => string[];
}

export type LlmFailureOutcome =
  | 'unconfigured'
  | 'limit_reached'
  | 'timeout'
  | 'provider_error'
  | 'invalid_output'
  | 'rejected_output'
  | 'input_too_large'
  | 'internal_error';

export type LlmOutcome = 'ok' | LlmFailureOutcome;

/** What the gateway records about a call. It never holds prompt or reply text. */
export interface LlmCallMeta {
  provider: string | null;
  model: string | null;
  promptVersion: string;
  latencyMs: number;
  usage?: LlmUsage;
  redactionCounts: RedactionCounts;
  injectionSignals: number;
}

export type LlmCallResult<T> =
  | ({ ok: true; data: T } & LlmCallMeta)
  | ({ ok: false; outcome: LlmFailureOutcome; detail: string } & LlmCallMeta);

export type { RedactionCounts, KnownSecret };
