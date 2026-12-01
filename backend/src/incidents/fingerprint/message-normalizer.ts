/**
 * Replace the parts of an error message that vary between occurrences of the
 * same bug (ids, numbers, hashes, paths, timestamps, addresses) with fixed
 * placeholders, so "User 17 not found" and "User 903 not found" collapse.
 *
 * Replacement order matters: structured tokens (timestamps, UUIDs, URLs) go
 * before the generic number/id rules, otherwise those would be split apart.
 */
export function normalizeMessage(message: string, maxLength = 240): string {
  const normalized = message
    .toLowerCase()
    // timestamps: ISO 8601, then dates, then clock times
    .replace(
      /\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:z|[+-]\d{2}:?\d{2})?/g,
      ':ts',
    )
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ':ts')
    .replace(/\b\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, ':ts')
    // UUIDs
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g,
      ':uuid',
    )
    // URLs keep scheme and host (which dependency failed) but lose path/query
    .replace(
      /\b(https?:\/\/[^/\s'")\]]+)(?:\/[^\s'")\]]*)?/g,
      (_m, origin: string) => `${origin.replace(/:\d+$/, '')}/:path`,
    )
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, ':email')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, ':ip')
    .replace(/\b0x[0-9a-f]+\b/g, ':hex')
    // long hex strings (git sha, md5, sha256, mongo ObjectId)
    .replace(/\b[0-9a-f]{16,}\b/g, ':hash')
    // short hashes need a digit and a letter, otherwise "deadbeef" words survive
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,15}\b/g, ':hash')
    // file system and url paths with at least two segments
    .replace(/(?:[a-z]:)?(?:[\\/][\w.@~+-]+){2,}[\\/]?/g, ':path')
    // numbers with an optional unit: 5000ms, 12.5mb, 80%
    .replace(
      /\b\d+(?:[.,]\d+)*(?:\s?(?:ms|s|sec|secs|seconds|min|minutes|kb|mb|gb|b|%))?(?![a-z0-9_-])/g,
      ':num',
    )
    // mixed letter/digit tokens: o4, req-9f3a, user_17, abc123
    .replace(/\b(?=[a-z0-9_-]*\d)[a-z0-9]+(?:[_-][a-z0-9]+)*\b/g, ':id')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized.length > maxLength
    ? normalized.slice(0, maxLength)
    : normalized;
}

/** First non-empty line of a possibly multi-line message. */
export function firstMessageLine(message: string): string {
  for (const line of message.split('\n')) {
    if (line.trim()) return line.trim();
  }
  return '';
}
