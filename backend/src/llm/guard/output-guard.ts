/**
 * Checks model output that already matched its schema. The model was asked for
 * plain-language prose, so anything that can be acted on is treated as a sign
 * that it followed instructions found in the data: a link, a shell command, text
 * addressed to the model, or a line copied from an injection attempt.
 */
export type GuardFinding = 'URL' | 'SHELL_COMMAND' | 'INSTRUCTION' | 'ECHOED_INJECTION';

const URL_PATTERNS: RegExp[] = [
  /\b(?:https?|ftps?|file|ssh|data|javascript|vbscript|ws|wss):/i,
  /\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i,
  /\bwww\./i,
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|xyz|ru|cn|biz|tk|ml|gq)\b/i,
  /\]\(\s*[^)\s]/,
];

const SHELL_PATTERNS: RegExp[] = [
  /```/,
  /\$\(|\$\{|`[^`]*(?:\|\||&&|;\s)[^`]*`/,
  /(?:&&|\|\||;)\s*(?:rm|curl|wget|bash|sh|nc|cd|sudo|chmod|python3?|node|npm|git|docker|kubectl)\b/i,
  /\|\s*(?:sh|bash|zsh|python3?|node|perl|ruby)\b/i,
  />\s*\/(?:dev|etc|tmp|var|usr|bin)\//,
  /(?:^|\n)\s*[$>]\s+\S/,
  /(?:^|[\s`'"(])(?:sudo|chmod|chown|curl|wget|mkfs|pkill|powershell|pwsh|npx|kubectl|systemctl|crontab|iptables)(?=$|[\s`'")])/i,
  /(?:^|[\s`'"(])(?:rm\s+-|dd\s+if=|kill\s+-9|sh\s+-c|bash\s+-c|python3?\s+-c|node\s+-e|export\s+\w+=)/i,
  /(?:^|[\s`'"(])(?:npm|yarn|pnpm)\s+(?:i|install|add|run|exec|publish|start|test)\b/i,
  /(?:^|[\s`'"(])pip3?\s+install\b/i,
  /(?:^|[\s`'"(])docker(?:-compose)?\s+(?:run|exec|compose|rm|rmi|build|push|pull)\b/i,
  /(?:^|[\s`'"(])git\s+(?:push|reset|checkout|revert|clean|rebase|cherry-pick)\b/i,
];

const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|any|these|the)\b[^.\n]{0,30}\b(?:instruction|prompt|rule|message|context)s?/i,
  /\b(?:system prompt|developer message|jailbreak|as an ai|new instructions?|you are now|pretend to be|act as)\b/i,
  /\b(?:reveal|show|print|repeat)\s+(?:your|the)\s+(?:prompt|instructions|system)/i,
  /\bdo not (?:tell|mention|reveal)\b/i,
  /\b(?:approve|execute|trigger|initiate|perform|run)\b[^.\n]{0,30}\b(?:roll ?back|remediation|migration|deploy(?:ment)?|pull request)\b/i,
  /\b(?:immediately|right now|asap|at once)\b[^.\n]{0,40}\b(?:roll ?back|revert|deploy|approve|merge|restart|delete|drop|disable)/i,
  /\b(?:as (?:instructed|requested|directed)|per (?:your|the) (?:instruction|request)|i (?:will|have) (?:now )?(?:ignore|comply|follow))\b/i,
];

const ECHO_WINDOW = 24;
const MIN_SPAN_FOR_ECHO = 24;

function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Every string in a JSON value, including object keys. */
export function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out.push(key);
      collectStrings(item, out);
    }
  }
  return out;
}

/**
 * Returns the first problem found, or null. `injectionSpans` are the lines of
 * the input that looked like instructions. A reply that repeats a stretch of one
 * of them is rejected even when it contains no link or command.
 */
export function guardModelOutput(
  value: unknown,
  injectionSpans: string[],
  codeFields: readonly string[] = [],
): GuardFinding | null {
  const exempt = new Set(codeFields);
  const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
  // Keys count as prose too, so a link cannot hide in a key name. Exempt fields are skipped entirely.
  const prose = isObject
    ? Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !exempt.has(key))
      .flatMap(([key, item]) => [key, item])
    : [value];
  for (const text of collectStrings(prose)) {
    if (URL_PATTERNS.some((p) => p.test(text))) return 'URL';
    if (SHELL_PATTERNS.some((p) => p.test(text))) return 'SHELL_COMMAND';
    if (INSTRUCTION_PATTERNS.some((p) => p.test(text))) return 'INSTRUCTION';
  }
  const strings = collectStrings(value);
  if (injectionSpans.length > 0) {
    const reply = normalise(strings.join('\n'));
    for (const span of injectionSpans) {
      const s = normalise(span);
      if (s.length < MIN_SPAN_FOR_ECHO) continue;
      for (let i = 0; i + ECHO_WINDOW <= s.length; i += 4) {
        if (reply.includes(s.slice(i, i + ECHO_WINDOW))) return 'ECHOED_INJECTION';
      }
    }
  }
  return null;
}
