import { readFileSync } from 'fs';
import { join } from 'path';

// Compiled output lives in dist/onboarding/generation, and nest-cli copies the
// templates folder next to it. In tests and ts-node, __dirname is src/....
const TEMPLATE_ROOT = join(__dirname, '..', 'templates');

const UNFILLED_TOKEN = /__[A-Z][A-Z0-9_]*__/g;

/**
 * Fills a template. `__KEY__` tokens are replaced with values. A token that
 * sits alone on its line is replaced with the whole line, and an empty value
 * drops the line. Any token left unfilled throws, so a generated file never
 * ships a placeholder.
 */
export function renderTemplate(
  relativePath: string,
  values: Record<string, string>,
): string {
  let text = readFileSync(join(TEMPLATE_ROOT, relativePath), 'utf8').replace(
    /\r\n/g,
    '\n',
  );
  for (const [key, value] of Object.entries(values)) {
    const token = `__${key}__`;
    const alone = new RegExp(`^${token}[ \\t]*$\\n?`, 'gm');
    // A replacer function keeps `$&`, `$'` and `$1` in a value from being expanded.
    text = text.replace(alone, () => (value === '' ? '' : `${value}\n`));
    text = text.split(token).join(value);
  }
  const leftover = text.match(UNFILLED_TOKEN);
  if (leftover) {
    throw new Error(
      `Unfilled template tokens in ${relativePath}: ${[...new Set(leftover)].join(', ')}`,
    );
  }
  return text.endsWith('\n') ? text : `${text}\n`;
}
