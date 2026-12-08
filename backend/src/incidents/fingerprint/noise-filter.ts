import { ParsedFrame } from '../stack-trace/stack-trace.types';

/**
 * One entry in the ignore list. A rule matches when every pattern it defines
 * matches (AND). Patterns are case-insensitive regular expression sources.
 *
 * `logPattern` is tested against the raw log line and, being a plain regex, is
 * also pushed down into LogQL as a `!~` filter so ignored lines are excluded
 * from the Loki counts and not only from fingerprint groups. Keep it RE2
 * compatible (no look-around or back-references).
 */
export interface IgnoreRule {
  id: string;
  description?: string;
  enabled?: boolean;
  logPattern?: string;
  messagePattern?: string;
  errorTypePattern?: string;
  /** Tested against "<file>#<function>" of every parsed frame. */
  framePattern?: string;
}

export interface NoiseConfig {
  /** Ids of built-in rules to turn off. */
  disableDefaults?: string[];
  /** Project-specific rules; an id equal to a built-in replaces it. */
  rules?: IgnoreRule[];
  /** Hosts whose timeouts are third-party noise. Replaces the default list. */
  thirdPartyHosts?: string[];
}

export const DEFAULT_THIRD_PARTY_HOSTS = [
  'api.stripe.com',
  'api.sendgrid.com',
  'api.twilio.com',
  'hooks.slack.com',
  'www.googleapis.com',
  'graph.facebook.com',
];

const HEALTH_PATHS = '(?:healthz?|readyz?|livez?|ping|_health|__health)';

export const DEFAULT_RULE_IDS = [
  'health-check',
  'client-disconnect',
  'third-party-timeout',
  'handled-client-error',
] as const;

function defaultRules(hosts: string[]): IgnoreRule[] {
  const rules: IgnoreRule[] = [
    {
      id: 'health-check',
      description:
        'Errors raised while serving liveness/readiness/ping endpoints',
      logPattern:
        `"(?:url|path|route|originalUrl|req_path)"\\s*:\\s*"/(?:api/)?${HEALTH_PATHS}\\b` +
        `|\\b(?:GET|HEAD)\\s+/(?:api/)?${HEALTH_PATHS}\\b`,
    },
    {
      id: 'client-disconnect',
      description: 'The caller went away before the response was written',
      logPattern:
        'request aborted|client (?:has )?(?:disconnected|closed (?:the )?(?:connection|request))' +
        '|ClientDisconnect|BrokenPipeError|ConnectionResetError|write EPIPE' +
        '|"message"\\s*:\\s*"aborted"',
    },
    {
      id: 'handled-client-error',
      description:
        'Handled 4xx responses logged as exceptions (for example 404 not found). The caller sent a request the server rejected on purpose; the server did not fail. 5xx exceptions still count.',
      logPattern: '"statusCode"\\s*:\\s*4[0-9]{2}\\s*,\\s*"message"',
    },
  ];
  const escaped = hosts
    .map((h) => h.trim())
    .filter(Boolean)
    .map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length) {
    rules.push({
      id: 'third-party-timeout',
      description: 'Timeouts calling well-known third-party APIs',
      logPattern:
        '(?:ETIMEDOUT|ESOCKETTIMEDOUT|ECONNABORTED|ReadTimeout|ConnectTimeout|TimeoutError|timeout of [0-9]+ms exceeded|timed out)' +
        `.{0,300}(?:${escaped.join('|')})` +
        `|(?:${escaped.join('|')}).{0,300}(?:ETIMEDOUT|ESOCKETTIMEDOUT|ECONNABORTED|ReadTimeout|ConnectTimeout|TimeoutError|timeout of [0-9]+ms exceeded|timed out)`,
    });
  }
  return rules;
}

export interface NoiseCandidate {
  rawLine?: string;
  message?: string;
  errorType?: string;
  frames?: Pick<ParsedFrame, 'file' | 'function'>[];
}

interface CompiledRule {
  rule: IgnoreRule;
  log?: RegExp;
  message?: RegExp;
  errorType?: RegExp;
  frame?: RegExp;
}

const MAX_TESTED_LENGTH = 8000;

export class NoiseFilter {
  private readonly compiled: CompiledRule[] = [];
  /** Rules that were dropped because a pattern did not compile. */
  readonly invalid: Array<{ id: string; error: string }> = [];

  constructor(config: NoiseConfig = {}) {
    const disabled = new Set(config.disableDefaults ?? []);
    const byId = new Map<string, IgnoreRule>();
    for (const rule of defaultRules(
      config.thirdPartyHosts ?? DEFAULT_THIRD_PARTY_HOSTS,
    )) {
      if (!disabled.has(rule.id)) byId.set(rule.id, rule);
    }
    for (const rule of config.rules ?? []) byId.set(rule.id, rule);

    for (const rule of byId.values()) {
      if (rule.enabled === false) continue;
      try {
        this.compiled.push({
          rule,
          log: rule.logPattern ? new RegExp(rule.logPattern, 'i') : undefined,
          message: rule.messagePattern
            ? new RegExp(rule.messagePattern, 'i')
            : undefined,
          errorType: rule.errorTypePattern
            ? new RegExp(rule.errorTypePattern, 'i')
            : undefined,
          frame: rule.framePattern
            ? new RegExp(rule.framePattern, 'i')
            : undefined,
        });
      } catch (error) {
        this.invalid.push({
          id: rule.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  get rules(): IgnoreRule[] {
    return this.compiled.map((c) => c.rule);
  }

  /** The first matching rule, or null if the error is not noise. */
  match(candidate: NoiseCandidate): IgnoreRule | null {
    for (const c of this.compiled) {
      if (!c.log && !c.message && !c.errorType && !c.frame) continue;
      if (c.log && !c.log.test(cap(candidate.rawLine))) continue;
      if (c.message && !c.message.test(cap(candidate.message))) continue;
      if (c.errorType && !c.errorType.test(cap(candidate.errorType))) continue;
      if (
        c.frame &&
        !(candidate.frames ?? []).some((f) =>
          c.frame!.test(`${f.file}#${f.function}`),
        )
      ) {
        continue;
      }
      return c.rule;
    }
    return null;
  }

  /**
   * Patterns that can be applied as LogQL `!~` filters. Only rules that are
   * defined purely by a log pattern qualify, since the other fields cannot be
   * evaluated by Loki.
   */
  logQlExclusions(): Array<{ id: string; pattern: string }> {
    return this.compiled
      .filter(
        (c) => c.rule.logPattern && !c.message && !c.errorType && !c.frame,
      )
      .map((c) => ({ id: c.rule.id, pattern: c.rule.logPattern! }))
      .filter(({ pattern }) => !pattern.includes('`'));
  }
}

function cap(value?: string): string {
  return (value ?? '').slice(0, MAX_TESTED_LENGTH);
}
