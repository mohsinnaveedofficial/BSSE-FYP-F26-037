import type { JsonSchema } from '../../llm/validation/json-schema';

/** Bump when the instructions, schema or evidence layout change. Part of the cache key. */
export const EXPLANATION_PROMPT_VERSION = 'incident-explanation.v1';

/** Always shown with an explanation. The text is never a statement of certain cause. */
export const EXPLANATION_LABEL = 'probable cause';

export const EXPLANATION_PURPOSE = 'incident_explanation';

export interface ExplanationEvidencePoint {
  /** A field of the incident evidence, for example "errorGroup.top.message". */
  field: string;
  observation: string;
}

export interface ExplanationContent {
  summary: string;
  likely_cause: string;
  evidence_points: ExplanationEvidencePoint[];
  confidence_wording: string;
  what_to_check: string[];
}

export type ExplanationSource = 'llm' | 'rule_based';

/** Why a rule-based explanation was stored instead of a model-written one. */
export type ExplanationFallbackReason =
  | 'unconfigured'
  | 'limit_reached'
  | 'timeout'
  | 'provider_error'
  | 'invalid_output'
  | 'rejected_output'
  | 'input_too_large'
  | 'internal_error';

/** Stored on `Incident.explanation` and returned by GET /incidents/:id. */
export interface IncidentExplanation {
  /** Always "probable cause". */
  label: typeof EXPLANATION_LABEL;
  /** "llm" for a model-written text, "rule_based" for the deterministic fallback. */
  source: ExplanationSource;
  content: ExplanationContent;
  /** Null for a rule-based explanation. */
  model: string | null;
  provider: string | null;
  promptVersion: string;
  /** Hash of the evidence the text was written from. Part of the cache key. */
  evidenceHash: string;
  generatedAt: string;
  /** Set only when `source` is "rule_based". */
  fallbackReason?: ExplanationFallbackReason;
}

export const EXPLANATION_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'likely_cause', 'evidence_points', 'confidence_wording', 'what_to_check'],
  properties: {
    summary: {
      type: 'string',
      minLength: 10,
      maxLength: 400,
      description: 'One or two plain sentences. Must say "probable cause".',
    },
    likely_cause: {
      type: 'string',
      minLength: 10,
      maxLength: 600,
      description: 'The probable cause, hedged, in one to three sentences.',
    },
    evidence_points: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['field', 'observation'],
        properties: {
          field: { type: 'string', minLength: 1, maxLength: 80, description: 'One of the field names listed above.' },
          observation: { type: 'string', minLength: 5, maxLength: 300, description: 'What that field shows.' },
        },
      },
    },
    confidence_wording: {
      type: 'string',
      minLength: 5,
      maxLength: 200,
      description: 'One short qualitative sentence. No percentages.',
    },
    what_to_check: {
      type: 'array',
      minItems: 1,
      maxItems: 5,
      items: { type: 'string', minLength: 5, maxLength: 250 },
    },
  },
};

/** Trusted task text. It never contains incident data. */
export const EXPLANATION_INSTRUCTIONS = [
  'Explain the probable cause of this production incident to an on-call engineer, in plain language.',
  'Use only the DATA blocks. Do not use outside knowledge about the application.',
  '- summary: one or two sentences. It must use the words "probable cause" and must never state the cause as certain.',
  '- likely_cause: the probable cause in one to three sentences, worded as a likelihood ("probably", "the evidence suggests").',
  '- evidence_points: one to six items. Each cites one field name from the list and says what that field shows.',
  '- confidence_wording: one short sentence on how strong the evidence is, in words only. No percentages and no numbers that read as a probability.',
  '- what_to_check: one to five short things for a person to look at. Say what to look at. Give no commands, no URLs, and no advice to deploy, roll back, merge or run anything.',
  'If the evidence does not support a cause, say that in likely_cause.',
].join('\n');
