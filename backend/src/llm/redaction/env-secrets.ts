import type { KnownSecret } from './redactor';

/** Names whose values are credentials. Matched case-insensitively against the variable name. */
const SECRET_ENV_NAME =
  /secret|token|password|passwd|passphrase|private[_-]?key|api[_-]?key|access[_-]?key|credential|signing|encryption[_-]?key|(?:^|_)key$|(?:^|_)(?:dsn|pwd)$|webhook/i;

/** Names that hold a secret inside a URL, such as DATABASE_URL=postgres://user:pass@host/db. */
const SECRET_URL_NAME = /(?:^|_)(?:database|db|redis|mongo|mongodb|amqp|broker|cache)[_-]?(?:url|uri|dsn)$|^(?:url|uri)$/i;

const MIN_LENGTH = 8;

/**
 * Collects the values of this platform's own secret-looking environment
 * variables, so a value that ends up in a log line or a diff is replaced even
 * when its shape matches no pattern. The values stay in memory for the redactor
 * and are never logged.
 */
export function collectEnvSecrets(env: Record<string, string | undefined>): KnownSecret[] {
  const out: KnownSecret[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (typeof value !== 'string' || value.length < MIN_LENGTH) continue;
    if (SECRET_ENV_NAME.test(name) || SECRET_URL_NAME.test(name)) {
      out.push({ name, value });
    }
  }
  return out;
}
