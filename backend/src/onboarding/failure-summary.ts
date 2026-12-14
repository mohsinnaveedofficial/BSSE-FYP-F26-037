const LEADING_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/;
const ANSI_ESCAPE = /\u001b\[[0-9;]*[A-Za-z]/g;
const ERROR_LINE = /\b(error|failed|failure|exception|exit code)\b|\berr!|##\[error\]/i;
/** GitHub's runner opens each step's output with a group marker. */
const GROUP_START = /##\[group\]/;

/**
 * Secrets that can show up in a CI log. Order matters: the specific patterns
 * run before the generic key=value rule.
 */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]'],
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]{16,}/g, '[REDACTED TOKEN]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '[REDACTED TOKEN]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED TOKEN]'],
  [/x-access-token:[^@\s]+@/g, 'x-access-token:[REDACTED]@'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]'],
  // user:password@host inside a URL
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/gi, '$1[REDACTED]@'],
  // key=value, key: value and "key": "value" where the key names a secret
  [
    /(\b[\w.-]*(?:token|secret|passw(?:or)?d|pwd|api[_-]?key|access[_-]?key|private[_-]?key|authorization|credentials?)[\w.-]*["']?)(\s*[:=]\s*)(["']?)([^\s"',;]+)\3/gi,
    '$1$2$3[REDACTED]$3',
  ],
];

/** Removes token-like strings and secret values. Safe to apply more than once. */
export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
}

interface ParsedLine {
  text: string;
  isError: boolean;
  isGroup: boolean;
}

function parseLog(logText: string): ParsedLine[] {
  return logText.split(/\r?\n/).map((raw) => {
    const stripped = raw.replace(LEADING_TIMESTAMP, '').replace(ANSI_ESCAPE, '');
    return {
      text: stripped.replace(/^##\[error\]/, '').replace(/^##\[group\]/, '').trimEnd(),
      isError: ERROR_LINE.test(raw) || ERROR_LINE.test(stripped),
      isGroup: GROUP_START.test(stripped),
    };
  });
}

/**
 * The error lines of the failing step, from a job log, with timestamps, colour
 * codes and secrets removed.
 *
 * A job log is split into steps at GitHub's group markers. The failing step is
 * the last one that contains an error line. Only its error lines are kept, so
 * output from passing steps and cleanup is left out. Without group markers the
 * whole log is one step. When no line looks like an error, the last lines of
 * the log are used, with secrets removed.
 */
export function summarizeJobLog(logText: string, maxLines = 15, maxChars = 2000): string {
  const sections: ParsedLine[][] = [[]];
  for (const line of parseLog(logText)) {
    if (line.isGroup) {
      sections.push([]);
      continue;
    }
    if (line.text.trim() !== '') {
      sections[sections.length - 1].push(line);
    }
  }

  let failing = -1;
  sections.forEach((section, index) => {
    if (section.some((line) => line.isError)) failing = index;
  });

  if (failing === -1) {
    const lastLines = sections.flat().map((line) => line.text).slice(-maxLines);
    return redactSecrets(lastLines.join('\n')).slice(0, maxChars);
  }

  const errorLines = sections[failing].filter((line) => line.isError).map((line) => line.text);
  return redactSecrets(errorLines.slice(-maxLines).join('\n')).slice(0, maxChars);
}
