import { isIPv4, isIPv6 } from 'node:net';

/**
 * Secret and personal-data categories. Only these names and their counts are
 * ever recorded. The matched values are never stored, logged or audited.
 */
export const REDACTION_CATEGORIES = [
  'private_key',
  'env_value',
  'jwt',
  'github_token',
  'cloud_key',
  'bearer_token',
  'connection_string',
  'password',
  'key_value_secret',
  'email',
  'ip_address',
  'high_entropy',
] as const;

export type RedactionCategory = (typeof REDACTION_CATEGORIES)[number];
export type RedactionCounts = Partial<Record<RedactionCategory, number>>;

/** A value that must never leave the platform, such as an environment variable value. */
export interface KnownSecret {
  /** Variable name, used only to decide how to treat the value. Optional. */
  name?: string;
  value: string;
}

const PLACEHOLDER_LABELS: Record<RedactionCategory, string> = {
  private_key: 'PRIVATE_KEY',
  env_value: 'ENV_VALUE',
  jwt: 'JWT',
  github_token: 'GITHUB_TOKEN',
  cloud_key: 'CLOUD_KEY',
  bearer_token: 'BEARER_TOKEN',
  connection_string: 'CONNECTION_STRING',
  password: 'PASSWORD',
  key_value_secret: 'SECRET',
  email: 'EMAIL',
  ip_address: 'IP_ADDRESS',
  high_entropy: 'HIGH_ENTROPY',
};

const PLACEHOLDER_PREFIX = '[REDACTED_';

/** Values too common to be worth hiding. Hiding them would only damage the evidence. */
const TRIVIAL_ENV_VALUES = new Set([
  'true', 'false', 'null', 'none', 'undefined', 'production', 'development', 'staging',
  'test', 'localhost', 'default', 'enabled', 'disabled', 'info', 'debug', 'warn', 'error',
]);
const MIN_KNOWN_SECRET_LENGTH = 6;

/** Words that follow a secret-looking name but are code or prose, not a value. */
const NON_SECRET_VALUES = new Set([
  'await', 'async', 'new', 'this', 'self', 'true', 'false', 'null', 'none', 'undefined',
  'nil', 'function', 'return', 'require', 'import', 'string', 'number', 'boolean', 'any',
  'object', 'error', 'ok', 'yes', 'no', 'invalid', 'missing', 'expired', 'required',
  'empty', 'present', 'provided', 'set', 'unset', 'hidden', 'masked', 'redacted',
  'bearer', 'basic', 'digest', 'token', 'secret', 'password',
  'failed', 'failure', 'denied', 'forbidden', 'unauthorized', 'rejected', 'timeout',
]);

const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;

const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;

const GITHUB_TOKEN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{22,255})\b/g;

/** AWS, Google, Slack, Stripe and other vendor credentials with a recognisable shape. */
const CLOUD_KEY_PATTERNS: RegExp[] = [
  /\b(?:AKIA|ASIA|ABIA|ACCA|AGPA|AIDA|AIPA|ANPA|ANVA|APKA|AROA|ASCA)[A-Z0-9]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bya29\.[0-9A-Za-z_-]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{32,}/g,
  /\bdop_v1_[a-f0-9]{64}/g,
];

const AUTHORIZATION_HEADER =
  /\b((?:proxy-)?authorization)(["']?\s*[:=]\s*["']?)((?:Bearer|Basic|Digest|Token)\s+)?([^\s"',;]{6,})/gi;
const BEARER_TOKEN = /\b(Bearer\s+)([A-Za-z0-9._~+/=-]{16,})/g;

const CONNECTION_STRING =
  /\b([a-zA-Z][a-zA-Z0-9+.-]{1,30}:\/\/)[^\s/:@'"<>]*:[^\s/'"<>]+@[^\s'"<>]+/g;

const KEY_VALUE =
  /(?<![\w.-])([A-Za-z_][\w.-]{1,60})(["']?\s*[:=]\s*)(?:"([^"\n]{1,500})"|'([^'\n]{1,500})'|([^\s"'&;,<>)\]}]{4,500}))/g;

const CLI_SECRET_FLAG =
  /(--(?:password|passwd|pass|token|secret|api-?key|access-?key|auth-?token|private-?key)(?:=|\s+))("[^"\n]+"|'[^'\n]+'|\S+)/gi;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

const IPV4_CANDIDATE = /(?<![\w.])(\d{1,3}(?:\.\d{1,3}){3})(?![\w]|\.\d)/g;
const IPV6_CANDIDATE = /(?<![\w:.])(?:[A-Fa-f0-9]{0,4}:){2,7}[A-Fa-f0-9]{0,4}(?![\w:.])/g;

const HIGH_ENTROPY_CANDIDATE = /[A-Za-z0-9+/_=-]{20,}/g;
const HEX_ONLY = /^[0-9a-fA-F]+$/;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const PASSWORD_NAME = /password|passwd|passphrase|(?:^|[._-])(?:pass|pwd)(?:$|[._-])|^pwd/i;
const SECRET_NAME_PARTS =
  /secret|token|apikey|accesskey|accountkey|privatekey|secretkey|credential|signature|cookie|sessionid|clientsecret|authorization/;
const BENIGN_KEY_NAME =
  /(?:primary|foreign|sort|partition|cache|route|routing|object|hash|index|unique|dedup|idempotency|group|shard|lookup|map|translation|i18n|public)[._-]?key/i;
const TOKEN_COUNT_NAME =
  /(?:max|min|input|output|prompt|completion|total|num|count|used|remaining|limit|usage)[._-]?tokens?$|tokens$/i;

function shannonEntropy(text: string): number {
  const counts = new Map<string, number>();
  for (const ch of text) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / text.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Classifies a `name` seen before `=` or `:`. Returns null when the name is not secret-like. */
function secretCategoryForName(rawName: string): 'password' | 'key_value_secret' | null {
  const name = rawName.toLowerCase();
  if (PASSWORD_NAME.test(name)) return 'password';
  const compact = name.replace(/[._-]/g, '');
  if (SECRET_NAME_PARTS.test(compact)) {
    if (compact.includes('token') && TOKEN_COUNT_NAME.test(name)) return null;
    return 'key_value_secret';
  }
  if (name === 'auth' || /[._-]auth$/.test(name) || /[._-]sig$/.test(name) || name === 'sig') {
    return 'key_value_secret';
  }
  if (/(?:^|[._-])key$/.test(name) || compact === 'apikey') {
    return BENIGN_KEY_NAME.test(name) ? null : 'key_value_secret';
  }
  return null;
}

function looksLikeCodeNotSecret(value: string): boolean {
  if (NON_SECRET_VALUES.has(value.toLowerCase())) return true;
  if (value.startsWith(PLACEHOLDER_PREFIX)) return true;
  if (/^(?:process\.env|os\.environ|\$|%|<|\{\{|\*+$|x+$)/i.test(value)) return true;
  if (value.includes('(')) return true;
  // Property access such as this.token or config.apiKey.
  return /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value);
}

/**
 * Replaces secrets and personal data with stable placeholders.
 *
 * One instance is meant for one gateway call. The same value gets the same
 * placeholder everywhere in that call (`[REDACTED_EMAIL_1]`), so the model can
 * still see that two fields mention the same thing. Placeholders are numbered by
 * first appearance and carry nothing derived from the secret.
 */
export class Redactor {
  private readonly placeholders = new Map<string, string>();
  private readonly distinct = new Map<RedactionCategory, number>();
  private readonly counts = new Map<RedactionCategory, number>();
  private readonly knownPatterns: RegExp[];

  constructor(known: KnownSecret[] = []) {
    this.knownPatterns = buildKnownPatterns(known);
  }

  /** Occurrences replaced so far, by category. Never contains values. */
  getCounts(): RedactionCounts {
    const out: RedactionCounts = {};
    for (const category of REDACTION_CATEGORIES) {
      const n = this.counts.get(category);
      if (n) out[category] = n;
    }
    return out;
  }

  total(): number {
    let sum = 0;
    for (const n of this.counts.values()) sum += n;
    return sum;
  }

  redact(input: string): string {
    if (!input) return input;
    let text = input;

    text = text.replace(PRIVATE_KEY_BLOCK, (m) => this.mark('private_key', m));

    for (const pattern of this.knownPatterns) {
      text = text.replace(pattern, (m) => this.mark('env_value', m));
    }

    text = text.replace(JWT, (m) => this.mark('jwt', m));
    text = text.replace(GITHUB_TOKEN, (m) => this.mark('github_token', m));
    for (const pattern of CLOUD_KEY_PATTERNS) {
      text = text.replace(pattern, (m) => this.mark('cloud_key', m));
    }

    text = text.replace(AUTHORIZATION_HEADER, (match, name, sep, scheme, value: string) => {
      if (value.startsWith(PLACEHOLDER_PREFIX) || looksLikeCodeNotSecret(value)) return match;
      return `${name}${sep}${scheme ?? ''}${this.mark('bearer_token', value)}`;
    });
    text = text.replace(BEARER_TOKEN, (match, prefix: string, token: string) => {
      // Prose such as "Bearer authentication" has neither a digit nor enough length.
      if (!/\d/.test(token) && token.length < 24) return match;
      return `${prefix}${this.mark('bearer_token', token)}`;
    });

    text = text.replace(CONNECTION_STRING, (match, scheme: string) =>
      `${scheme}${this.mark('connection_string', match)}`,
    );

    text = text.replace(
      KEY_VALUE,
      (match, name: string, sep: string, dq?: string, sq?: string, bare?: string) => {
        const category = secretCategoryForName(name);
        if (!category) return match;
        const value = dq ?? sq ?? bare ?? '';
        if (value === '' || looksLikeCodeNotSecret(value)) return match;
        const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '';
        return `${name}${sep}${quote}${this.mark(category, value)}${quote}`;
      },
    );
    text = text.replace(CLI_SECRET_FLAG, (match, flag: string, value: string) => {
      const bare = value.replace(/^["']|["']$/g, '');
      if (looksLikeCodeNotSecret(bare)) return match;
      const category = /pass/i.test(flag) ? 'password' : 'key_value_secret';
      return `${flag}${this.mark(category, bare)}`;
    });

    text = text.replace(EMAIL, (match) => {
      // git@github.com is an SSH remote, not a person.
      if (/^git@/i.test(match)) return match;
      return this.mark('email', match);
    });

    text = text.replace(IPV4_CANDIDATE, (match) => {
      if (!isIPv4(match) || match === '127.0.0.1' || match === '0.0.0.0') return match;
      return this.mark('ip_address', match);
    });
    text = text.replace(IPV6_CANDIDATE, (match) => {
      if (!isIPv6(match) || match === '::1' || match === '::') return match;
      return this.mark('ip_address', match);
    });

    text = text.replace(HIGH_ENTROPY_CANDIDATE, (match) =>
      this.isHighEntropySecret(match) ? this.mark('high_entropy', match) : match,
    );

    return text;
  }

  private isHighEntropySecret(token: string): boolean {
    if (token.includes('REDACTED_')) return false;
    const trimmed = token.replace(/^[-_=/]+|[-_=/]+$/g, '');
    if (trimmed.length < 20) return false;
    if (HEX_ONLY.test(trimmed) || UUID.test(trimmed) || /^\d+$/.test(trimmed)) return false;
    const slashes = (trimmed.match(/\//g) ?? []).length;
    if (slashes >= 2 && !/[+=]/.test(trimmed)) return false;

    const lower = /[a-z]/.test(trimmed);
    const upper = /[A-Z]/.test(trimmed);
    const digit = /\d/.test(trimmed);
    const classes = Number(lower) + Number(upper) + Number(digit);
    const separators = (trimmed.match(/[-_]/g) ?? []).length;
    const entropy = shannonEntropy(trimmed) - (separators >= 2 ? 0.3 : 0);

    if (classes === 3 && entropy >= 4.0) return true;
    return trimmed.length >= 32 && classes >= 2 && entropy >= 4.3;
  }

  private mark(category: RedactionCategory, value: string): string {
    this.counts.set(category, (this.counts.get(category) ?? 0) + 1);
    const key = `${category}\u0000${value}`;
    let placeholder = this.placeholders.get(key);
    if (!placeholder) {
      const index = (this.distinct.get(category) ?? 0) + 1;
      this.distinct.set(category, index);
      placeholder = `${PLACEHOLDER_PREFIX}${PLACEHOLDER_LABELS[category]}_${index}]`;
      this.placeholders.set(key, placeholder);
    }
    return placeholder;
  }
}

function buildKnownPatterns(known: KnownSecret[]): RegExp[] {
  const variants = new Set<string>();
  for (const secret of known) {
    const value = secret.value;
    if (typeof value !== 'string' || value.length < MIN_KNOWN_SECRET_LENGTH) continue;
    if (TRIVIAL_ENV_VALUES.has(value.toLowerCase()) || /^\d+$/.test(value)) continue;
    variants.add(value);
    // The same value as it appears inside a JSON string, for example a PEM with \n.
    const jsonEscaped = JSON.stringify(value).slice(1, -1);
    if (jsonEscaped !== value) variants.add(jsonEscaped);
  }
  // Longest first, so a value that contains a shorter one is replaced whole.
  return [...variants]
    .sort((a, b) => b.length - a.length)
    .map((value) => new RegExp(escapeRegExp(value), 'g'));
}
