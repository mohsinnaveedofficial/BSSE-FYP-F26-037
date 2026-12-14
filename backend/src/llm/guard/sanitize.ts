/**
 * Characters that are invisible to a human reviewer but visible to a model, or
 * that change how text is displayed. They are the usual carriers for hidden
 * instructions ("ASCII smuggling" with Unicode tag characters, bidi overrides,
 * zero-width joiners) and are removed from everything sent and everything received.
 */
const INVISIBLE_AND_FORMAT =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]|[\u{1D173}-\u{1D17A}]/gu;

/** C0 and C1 control characters, except tab and newline. Carriage returns are dropped. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE_AND_FORMAT, '');
}

/**
 * Cleans untrusted text before it is redacted and sent. NFKC folds look-alike
 * forms (full-width letters, ligatures) to plain ones, so a pattern cannot be
 * dodged by writing a secret or an instruction in a different script form.
 */
export function sanitizeInput(text: string): string {
  return stripInvisible(text.normalize('NFKC'))
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, '');
}

/** Cleans model output the same way, without changing the meaning of ordinary text. */
export function sanitizeOutput(text: string): string {
  return sanitizeInput(text);
}

/**
 * Stops a data block from containing something that looks like its own closing
 * delimiter. The delimiter also carries a random nonce, so this is a second layer.
 */
export function defangDelimiters(text: string): string {
  return text.replace(/<{3,}/g, '< < <').replace(/>{3,}/g, '> > >').replace(/END_DATA/g, 'END-DATA');
}

export function truncateWithMarker(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  const marker = (removed: number) => `\n…[truncated ${removed} characters]`;
  // Reserve room for the marker, whose own length depends on the number removed.
  let keep = Math.max(0, maxChars - marker(text.length).length);
  keep = Math.min(keep, text.length);
  return { text: text.slice(0, keep) + marker(text.length - keep), truncated: true };
}
